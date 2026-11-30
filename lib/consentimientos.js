// Consentimiento informado firmado digitalmente (clientes con `consentimientoFirmado`,
// p. ej. PUCE, por requisito de su comité de ética). Dos caminos:
//   1. El encuestador, en la pregunta de consentimiento, envía un enlace /c/<token>:
//      el encuestado lee el texto, escribe nombre y cédula y elige Autorizo / No autorizo.
//   2. En la encuesta por enlace (/e/<token>) el mismo paso es lo primero que se llena.
// Evidencia guardada: fecha, decisión, nombre, cédula (cifrada), IP, navegador,
// ubicación del navegador si la permite, datos de red de Cloudflare y la huella
// SHA-256 del texto exacto que leyó.
const crypto = require("crypto");
const { tenant } = require("./tenant");
const { cifrar, descifrar, huella, nuevoToken } = require("./enlaces");

const TOKEN = /^[A-Za-z0-9_-]{24,64}$/;

function configConsentimiento() {
  const c = tenant().consentimientoFirmado;
  return c ? { diasVigencia: 15, version: "1", ...c } : null;
}

// Cédula ecuatoriana: 10 dígitos, provincia 01–24 (o 30), tercer dígito < 6 y dígito
// verificador módulo 10.
function cedulaValida(valor) {
  const c = String(valor || "").replace(/\D/g, "");
  if (!/^\d{10}$/.test(c)) return false;
  const provincia = Number(c.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false;
  if (Number(c[2]) >= 6) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(c[i]) * (i % 2 === 0 ? 2 : 1);
    if (d > 9) d -= 9;
    suma += d;
  }
  return (10 - (suma % 10)) % 10 === Number(c[9]);
}

function documentoValido(tipo, numero) {
  const n = String(numero || "").trim();
  if (tipo === "PASAPORTE") return /^[A-Za-z0-9]{5,20}$/.test(n);
  return cedulaValida(n);
}

const mascara = (final, tipo) => (final ? `${tipo === "PASAPORTE" ? "Pasaporte" : "CI"} ****${final}` : "");
const textoHuella = (cfg) => crypto.createHash("sha256").update(`${cfg.titulo}\n${cfg.texto}`).digest("hex");

function resumen(c) {
  return {
    ruta: c.token_cifrado ? `/c/${descifrar(c.token_cifrado)}` : null,
    creado_en: c.creado_en,
    vence_en: c.vence_en,
    abierto_en: c.abierto_en,
    firmado_en: c.firmado_en,
    decision: c.decision,
    nombre: c.nombre,
    documento: mascara(c.cedula_final, c.tipo_documento),
    codigo: c.id.slice(0, 8).toUpperCase(),
  };
}

async function ultimoFirmado(db, clienteId) {
  const { rows } = await db.query(
    `select * from consentimientos where cliente_twenty_id = $1 and firmado_en is not null order by firmado_en desc limit 1`,
    [clienteId]
  );
  return rows[0] || null;
}

async function pendiente(db, clienteId) {
  const { rows } = await db.query(
    `select * from consentimientos
     where cliente_twenty_id = $1 and firmado_en is null and revocado_en is null and vence_en > now() and origen = 'enlace_consentimiento'
     order by creado_en desc limit 1`,
    [clienteId]
  );
  return rows[0] || null;
}

// --- Encuestador -------------------------------------------------------------

async function estadoParaEncuestador(pool, clienteId) {
  if (!configConsentimiento()) return { status: 404, body: { error: "Este cliente no usa consentimiento firmado" } };
  const [f, p] = await Promise.all([ultimoFirmado(pool, clienteId), pendiente(pool, clienteId)]);
  return { status: 200, body: { firmado: f ? resumen(f) : null, pendiente: p ? resumen(p) : null } };
}

async function crearParaEncuestador(pool, { cliente_twenty_id: clienteId, encuestador_id: encuestadorId } = {}) {
  const cfg = configConsentimiento();
  if (!cfg) return { status: 404, body: { error: "Este cliente no usa consentimiento firmado" } };
  const { rows: cli } = await pool.query(`select 1 from clientes_cache where id_twenty = $1`, [clienteId]);
  if (!cli[0]) return { status: 404, body: { error: "La empresa no existe" } };
  const existente = await pendiente(pool, clienteId);
  if (existente) return { status: 200, body: { pendiente: resumen(existente), existente: true } };
  const token = nuevoToken();
  const { rows } = await pool.query(
    `insert into consentimientos (token_hash, token_cifrado, cliente_twenty_id, encuestador_id, vence_en)
     values ($1, $2, $3, $4, now() + make_interval(days => $5::int)) returning *`,
    [huella(token), cifrar(token), clienteId, encuestadorId || null, cfg.diasVigencia]
  );
  return { status: 201, body: { pendiente: resumen(rows[0]), existente: false } };
}

// --- Firma (pública) ---------------------------------------------------------

function estadoDe(c) {
  if (!c) return "no_existe";
  if (c.firmado_en) return "firmado";
  if (c.revocado_en) return "revocado";
  if (new Date(c.vence_en) <= new Date()) return "vencido";
  return "activo";
}

const NO_DISPONIBLE = {
  no_existe: "Este enlace no existe. Revise que lo haya copiado completo.",
  firmado: "Este consentimiento ya fue registrado. ¡Gracias!",
  revocado: "Este enlace ya no está disponible.",
  vencido: "Este enlace venció. Comuníquese con quien se lo envió.",
};

async function buscarPorToken(db, token) {
  if (!configConsentimiento() || typeof token !== "string" || !TOKEN.test(token)) return null;
  const { rows } = await db.query(
    `select c.*, cc.nombre as empresa from consentimientos c join clientes_cache cc on cc.id_twenty = c.cliente_twenty_id where c.token_hash = $1`,
    [huella(token)]
  );
  return rows[0] || null;
}

function textoPublico(cfg) {
  return { titulo: cfg.titulo, texto: cfg.texto, version: cfg.version };
}

async function leerPublico(pool, token) {
  const c = await buscarPorToken(pool, token);
  const estado = estadoDe(c);
  if (estado !== "activo") return { status: 200, body: { estado, mensaje: NO_DISPONIBLE[estado] } };
  if (!c.abierto_en) await pool.query(`update consentimientos set abierto_en = now() where id = $1`, [c.id]);
  return { status: 200, body: { estado, empresa: c.empresa, ...textoPublico(configConsentimiento()) } };
}

// Valida y normaliza lo que envía el encuestado. meta = { ip, userAgent, red }.
function datosFirma(body, meta) {
  const nombre = String(body?.nombre || "").trim().replace(/\s+/g, " ");
  const tipo = body?.tipo_documento === "PASAPORTE" ? "PASAPORTE" : "CEDULA";
  const numero = String(body?.documento || "").trim().toUpperCase().replace(/[\s.-]/g, "");
  const decision = body?.decision === "AUTORIZA" ? "AUTORIZA" : body?.decision === "NO_AUTORIZA" ? "NO_AUTORIZA" : null;
  if (nombre.length < 5 || nombre.length > 150) return { error: "Escriba su nombre completo." };
  if (!documentoValido(tipo, numero)) return { error: tipo === "PASAPORTE" ? "Revise el número de pasaporte." : "La cédula no es válida. Revise los 10 dígitos." };
  if (!decision) return { error: "Elija si autoriza o no autoriza." };
  const u = body?.ubicacion;
  const ubicacion =
    u && Number.isFinite(Number(u.lat)) && Number.isFinite(Number(u.lon))
      ? { lat: Number(u.lat), lon: Number(u.lon), precision_m: Number(u.precision) || null }
      : { permitida: false, motivo: String(u?.motivo || "no compartida").slice(0, 80) };
  return {
    nombre,
    tipo,
    numero,
    decision,
    ubicacion,
    ip: String(meta?.ip || "").slice(0, 64),
    userAgent: String(meta?.userAgent || "").slice(0, 400),
    red: meta?.red || {},
  };
}

async function guardarFirma(pool, id, d, cfg) {
  const { rows } = await pool.query(
    `update consentimientos set firmado_en = now(), decision = $2, nombre = $3, cedula_cifrada = $4, cedula_final = $5,
       tipo_documento = $6, ip = $7, user_agent = $8, ubicacion = $9, red = $10, texto_version = $11, texto_huella = $12
     where id = $1 and firmado_en is null returning *`,
    [id, d.decision, d.nombre, cifrar(d.numero), d.numero.slice(-4), d.tipo, d.ip, d.userAgent, JSON.stringify(d.ubicacion), JSON.stringify(d.red), cfg.version, textoHuella(cfg)]
  );
  return rows[0] || null;
}

// Copia el resultado al CRM (si el cliente tiene el campo), sin frenar la firma.
async function avisarTwenty(c) {
  const campo = configConsentimiento()?.campoTwenty;
  if (!campo) return;
  try {
    const { patchPerson, twentyConfigurado } = require("./twenty");
    if (!twentyConfigurado()) return;
    const fecha = new Date(c.firmado_en).toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
    const texto = `${c.decision === "AUTORIZA" ? "Autorizó" : "No autorizó"} · ${fecha} · ${c.nombre} · ${mascara(c.cedula_final, c.tipo_documento)}`;
    await patchPerson(c.cliente_twenty_id, { [campo]: texto }, { timeoutMs: 8000, reintentos: 1 });
  } catch (err) {
    console.warn("No se pudo copiar el consentimiento a Twenty:", err.message);
  }
}

async function firmarPublico(pool, token, body, meta) {
  const cfg = configConsentimiento();
  const c = await buscarPorToken(pool, token);
  const estado = estadoDe(c);
  if (estado !== "activo") return { status: 409, body: { estado, mensaje: NO_DISPONIBLE[estado] } };
  const d = datosFirma(body, meta);
  if (d.error) return { status: 422, body: { error: d.error } };
  const firmado = await guardarFirma(pool, c.id, d, cfg);
  if (!firmado) return { status: 409, body: { estado: "firmado", mensaje: NO_DISPONIBLE.firmado } };
  return { status: 201, body: { comprobante: { ...resumen({ ...firmado, token_cifrado: null }), empresa: c.empresa } }, despues: () => avisarTwenty(firmado) };
}

// Firma dentro de la encuesta por enlace (/e/<token>): se crea ya firmada.
async function firmarDesdeEnlace(pool, enlace, body, meta) {
  const cfg = configConsentimiento();
  if (!cfg) return { status: 404, body: { error: "Este cliente no usa consentimiento firmado" } };
  const d = datosFirma(body, meta);
  if (d.error) return { status: 422, body: { error: d.error } };
  const token = nuevoToken();
  const { rows } = await pool.query(
    `insert into consentimientos (token_hash, token_cifrado, cliente_twenty_id, encuestador_id, enlace_id, origen, vence_en)
     values ($1, $2, $3, $4, $5, 'encuesta_enlace', now()) returning id`,
    [huella(token), cifrar(token), enlace.cliente_twenty_id, enlace.encuestador_id, enlace.id]
  );
  const firmado = await guardarFirma(pool, rows[0].id, d, cfg);
  return { status: 201, body: { comprobante: { ...resumen({ ...firmado, token_cifrado: null }), empresa: enlace.empresa } }, despues: () => avisarTwenty(firmado) };
}

async function firmaDelEnlace(db, enlaceId) {
  const { rows } = await db.query(
    `select * from consentimientos where enlace_id = $1 and firmado_en is not null order by firmado_en desc limit 1`,
    [enlaceId]
  );
  return rows[0] ? { ...resumen({ ...rows[0], token_cifrado: null }) } : null;
}

// Para el comité de ética (solo administradores): todas las firmas, con la cédula.
async function filasExportacion(pool) {
  const { rows } = await pool.query(
    `select c.*, cc.codigo_cliente, cc.nombre as empresa, enc.nombre as encuestador
     from consentimientos c
     join clientes_cache cc on cc.id_twenty = c.cliente_twenty_id
     left join encuestadores enc on enc.id = c.encuestador_id
     where c.firmado_en is not null order by c.firmado_en`
  );
  return rows.map((c) => ({
    codigo_verificacion: c.id.slice(0, 8).toUpperCase(),
    id: c.id,
    firmado_en: new Date(c.firmado_en).toLocaleString("es-EC", { timeZone: "America/Guayaquil" }),
    codigo_empresa: c.codigo_cliente,
    empresa: c.empresa,
    decision: c.decision,
    nombre: c.nombre,
    tipo_documento: c.tipo_documento,
    documento: c.cedula_cifrada ? descifrar(c.cedula_cifrada) : "",
    origen: c.origen === "encuesta_enlace" ? "Encuesta por enlace" : "Enlace de consentimiento",
    encuestador: c.encuestador || "",
    ip: c.ip,
    ubicacion: c.ubicacion?.lat != null ? `${c.ubicacion.lat}, ${c.ubicacion.lon} (±${c.ubicacion.precision_m ?? "?"} m)` : "No compartida",
    red: Object.entries(c.red || {}).map(([k, v]) => `${k}=${v}`).join("; "),
    navegador: c.user_agent,
    texto_version: c.texto_version,
    texto_huella: c.texto_huella,
  }));
}

module.exports = {
  configConsentimiento,
  cedulaValida,
  documentoValido,
  datosFirma,
  estadoParaEncuestador,
  crearParaEncuestador,
  leerPublico,
  firmarPublico,
  firmarDesdeEnlace,
  firmaDelEnlace,
  filasExportacion,
  textoPublico,
  textoHuella,
};
