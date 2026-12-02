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
// Huella del texto exacto que se muestra (título + texto, como se guarda en texto_firmado).
const textoHuella = (cfg) => crypto.createHash("sha256").update(`${cfg.titulo}\n\n${cfg.texto}`).digest("hex");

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
  revocado: "Este enlace ya no está disponible. Si ya registró su consentimiento en otro enlace, no necesita hacer nada más.",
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
  const leido = body?.leido === true;
  if (decision === "AUTORIZA" && !leido) return { error: "Marque que leyó el documento para autorizar." };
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
    leido,
    ubicacion,
    ip: String(meta?.ip || "").slice(0, 64),
    userAgent: String(meta?.userAgent || "").slice(0, 400),
    red: meta?.red || {},
  };
}

// --- Sello de integridad encadenado ----------------------------------------
// Cada firma se sella con SHA-256 sobre sus datos (con la huella de la cédula, no la
// cédula en claro) + el sello de la firma anterior. Cambiar cualquier dato de
// cualquier firma rompe la cadena desde ahí: verificarCadena() lo detecta.
const fechaISO = (f) => (f ? new Date(f).toISOString() : null);

function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

function contenidoSellado(c, cedula) {
  return {
    id: c.id,
    cliente_twenty_id: c.cliente_twenty_id,
    encuestador_id: c.encuestador_id || null,
    enlace_id: c.enlace_id || null,
    origen: c.origen,
    creado_en: fechaISO(c.creado_en),
    abierto_en: fechaISO(c.abierto_en),
    firmado_en: fechaISO(c.firmado_en),
    decision: c.decision,
    leido: c.leido === true,
    nombre: c.nombre,
    tipo_documento: c.tipo_documento,
    documento_huella: crypto.createHash("sha256").update(String(cedula)).digest("hex"),
    ip: c.ip,
    user_agent: c.user_agent,
    ubicacion: c.ubicacion || null,
    red: c.red || {},
    texto_version: c.texto_version,
    texto_huella: c.texto_huella,
    sello_n: Number(c.sello_n),
  };
}

function calcularSello(c, cedula, anterior) {
  return crypto.createHash("sha256").update(`${anterior || "INICIO"}\n${canonico(contenidoSellado(c, cedula))}`).digest("hex");
}

async function guardarFirma(pool, id, d, cfg) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    // Una firma a la vez: la cadena de sellos no puede bifurcarse.
    await client.query(`select pg_advisory_xact_lock(hashtext('consentimientos:sello'))`);
    const { rows: ult } = await client.query(`select sello, sello_n from consentimientos where sello_n is not null order by sello_n desc limit 1`);
    const anterior = ult[0]?.sello || null;
    const n = Number(ult[0]?.sello_n || 0) + 1;
    const texto = `${cfg.titulo}\n\n${cfg.texto}`;
    const { rows } = await client.query(
      `update consentimientos set firmado_en = clock_timestamp(), decision = $2, nombre = $3, cedula_cifrada = $4, cedula_final = $5,
         tipo_documento = $6, ip = $7, user_agent = $8, ubicacion = $9, red = $10, texto_version = $11, texto_huella = $12,
         leido = $13, texto_firmado = $14, sello_n = $15, sello_anterior = $16
       where id = $1 and firmado_en is null returning *`,
      [id, d.decision, d.nombre, cifrar(d.numero), d.numero.slice(-4), d.tipo, d.ip, d.userAgent, JSON.stringify(d.ubicacion), JSON.stringify(d.red), cfg.version, textoHuella(cfg), d.leido === true, texto, n, anterior]
    );
    if (!rows[0]) {
      await client.query("rollback");
      return null;
    }
    const sello = calcularSello(rows[0], d.numero, anterior);
    await client.query(`update consentimientos set sello = $2 where id = $1`, [id, sello]);
    // Los otros enlaces de consentimiento pendientes de la empresa ya no hacen falta.
    await client.query(
      `update consentimientos set revocado_en = now() where cliente_twenty_id = $1 and id <> $2 and firmado_en is null and revocado_en is null`,
      [rows[0].cliente_twenty_id, id]
    );
    await client.query("commit");
    return { ...rows[0], sello };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Recalcula toda la cadena. Devuelve { ok, total, rotas, porId: { id: {ok, motivo} } }.
async function verificarCadena(db) {
  const { rows } = await db.query(`select * from consentimientos where firmado_en is not null order by sello_n nulls first, firmado_en`);
  const porId = {};
  let anterior = null;
  let rotas = 0;
  for (const c of rows) {
    if (c.sello_n == null) {
      porId[c.id] = { ok: null, motivo: "Firma anterior al sello de integridad" };
      continue;
    }
    let motivo = null;
    let cedula = "";
    try {
      cedula = descifrar(c.cedula_cifrada);
    } catch {
      motivo = "La cédula cifrada fue alterada";
    }
    if (!motivo && (c.sello_anterior || null) !== anterior) motivo = "La cadena no coincide con la firma anterior";
    if (!motivo && calcularSello(c, cedula, anterior) !== c.sello) motivo = "Los datos de la firma no coinciden con su sello";
    if (!motivo && c.texto_firmado && crypto.createHash("sha256").update(c.texto_firmado).digest("hex") !== c.texto_huella) motivo = "El texto guardado no coincide con su huella";
    porId[c.id] = { ok: !motivo, motivo };
    if (motivo) rotas++;
    anterior = c.sello;
  }
  return { ok: rotas === 0, total: rows.length, rotas, porId };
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

// Firma que vale para una encuesta por enlace: la hecha dentro del enlace o, si no,
// la última firma de la empresa cuando es «Autorizo» (p. ej. firmó primero el enlace
// de consentimiento y después le mandaron la encuesta: no se le pide firmar otra vez).
// Si su última firma fue «No autorizo», se le vuelve a preguntar.
async function firmaDelEnlace(db, enlace) {
  const { rows } = await db.query(
    `select * from consentimientos where enlace_id = $1 and firmado_en is not null order by firmado_en desc limit 1`,
    [enlace.id]
  );
  if (rows[0]) return { ...resumen({ ...rows[0], token_cifrado: null }) };
  const previa = enlace.cliente_twenty_id ? await ultimoFirmado(db, enlace.cliente_twenty_id) : null;
  if (previa?.decision === "AUTORIZA") return { ...resumen({ ...previa, token_cifrado: null }), previa: true };
  return null;
}

// Para el comité de ética (solo administradores): todas las firmas, con la cédula.
async function filasExportacion(pool) {
  const cadena = await verificarCadena(pool);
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
    leido: c.leido == null ? "" : c.leido ? "SI" : "NO",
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
    sello: c.sello || "",
    verificacion: (() => {
      const v = cadena.porId[c.id];
      if (!v || v.ok == null) return "Sin sello (firma anterior)";
      return v.ok ? "Íntegra" : `ALTERADA: ${v.motivo}`;
    })(),
  }));
}

// --- Registro de evidencia (solo administradores) ---------------------------
const ORIGEN = { encuesta_enlace: "Encuesta por enlace", enlace_consentimiento: "Enlace de consentimiento" };

function estadoRegistro(c) {
  if (c.firmado_en) return c.decision === "AUTORIZA" ? "Autorizó" : "No autorizó";
  if (c.revocado_en) return "Anulado";
  if (new Date(c.vence_en) <= new Date()) return "Venció sin firmar";
  return c.abierto_en ? "Abierto, sin firmar" : "Enviado, sin abrir";
}

const SELECT_REGISTRO = `select c.*, cc.codigo_cliente, cc.nombre as empresa, enc.nombre as encuestador
  from consentimientos c
  join clientes_cache cc on cc.id_twenty = c.cliente_twenty_id
  left join encuestadores enc on enc.id = c.encuestador_id`;

async function listarRegistro(pool) {
  const [{ rows }, cadena] = await Promise.all([
    pool.query(`${SELECT_REGISTRO} order by coalesce(c.firmado_en, c.creado_en) desc limit 2000`),
    verificarCadena(pool),
  ]);
  return {
    integridad: { ok: cadena.ok, total: cadena.total, rotas: cadena.rotas },
    filas: rows.map((c) => ({
      id: c.id,
      codigo: c.id.slice(0, 8).toUpperCase(),
      codigo_empresa: c.codigo_cliente,
      empresa: c.empresa,
      encuestador: c.encuestador || "",
      origen: ORIGEN[c.origen] || c.origen,
      estado: estadoRegistro(c),
      creado_en: c.creado_en,
      firmado_en: c.firmado_en,
      nombre: c.nombre,
      documento: mascara(c.cedula_final, c.tipo_documento),
      verificacion: c.firmado_en ? cadena.porId[c.id] || null : null,
    })),
  };
}

// Constancia completa de una firma, con toda la evidencia y su verificación.
async function constancia(pool, id) {
  const { rows } = await pool.query(`${SELECT_REGISTRO} where c.id = $1`, [id]);
  const c = rows[0];
  if (!c) return null;
  const cadena = c.firmado_en ? await verificarCadena(pool) : null;
  let documento = "";
  try {
    documento = c.cedula_cifrada ? descifrar(c.cedula_cifrada) : "";
  } catch {
    documento = "(no se pudo descifrar)";
  }
  return {
    id: c.id,
    codigo: c.id.slice(0, 8).toUpperCase(),
    codigo_empresa: c.codigo_cliente,
    empresa: c.empresa,
    encuestador: c.encuestador || "",
    origen: ORIGEN[c.origen] || c.origen,
    estado: estadoRegistro(c),
    creado_en: c.creado_en,
    abierto_en: c.abierto_en,
    firmado_en: c.firmado_en,
    vence_en: c.vence_en,
    decision: c.decision,
    leido: c.leido,
    nombre: c.nombre,
    tipo_documento: c.tipo_documento,
    documento,
    ip: c.ip,
    user_agent: c.user_agent,
    ubicacion: c.ubicacion,
    red: c.red || {},
    texto_version: c.texto_version,
    texto_huella: c.texto_huella,
    texto_firmado: c.texto_firmado,
    sello: c.sello,
    sello_anterior: c.sello_anterior,
    sello_n: c.sello_n,
    verificacion: cadena ? cadena.porId[c.id] || null : null,
    cadena: cadena ? { ok: cadena.ok, total: cadena.total, rotas: cadena.rotas } : null,
  };
}

// ¿Puede seguir la encuesta de esta empresa? Sí, si su última firma es «Autorizo».
async function autorizacionVigente(db, clienteId) {
  const f = await ultimoFirmado(db, clienteId);
  return f ? { decision: f.decision, nombre: f.nombre, firmado_en: f.firmado_en } : null;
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
  pendienteDeEmpresa: pendiente,
  filasExportacion,
  textoPublico,
  textoHuella,
  verificarCadena,
  listarRegistro,
  constancia,
  autorizacionVigente,
};
