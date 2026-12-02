// Enlace para que el encuestado llene la encuesta por su cuenta (cliente con
// `enlaceAutoadministrado`, p. ej. PUCE): el encuestador lo genera desde la empresa
// abierta y lo comparte por WhatsApp, correo o SMS; el encuestado avanza a su ritmo
// (el borrador se guarda en el servidor) y al enviarla queda registrada como una
// encuesta más, a nombre del encuestador que compartió el enlace.
//
// Seguridad: el token (24 bytes aleatorios) es la única llave de la página pública.
// En la base solo queda su huella SHA-256 (para encontrarlo) y una copia cifrada con
// AES-256-GCM (para volver a mostrarle el mismo enlace al encuestador). La página
// pública solo ve el cuestionario, su borrador y el nombre de la empresa.
const crypto = require("crypto");
const { tenant } = require("./tenant");
const { registrarEncuesta, cargarCuestionarioActivo } = require("./registrar-encuesta");
const { RESULTADOS_CIERRE, NA, prellenarRespuestas } = require("./encuesta-logica");

const TOKEN = /^[A-Za-z0-9_-]{24,64}$/;
const MAX_BORRADOR = 400_000; // bytes de JSON

function configEnlace() {
  const c = tenant().enlaceAutoadministrado;
  return c ? { diasVigencia: 30, ...(typeof c === "object" ? c : {}) } : null;
}

function clave() {
  const secreto = process.env.ADMIN_SESSION_SECRET;
  if (!secreto) throw new Error("Falta ADMIN_SESSION_SECRET");
  return crypto.createHash("sha256").update(`antroforms-enlaces:${secreto}`).digest();
}

function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", clave(), iv);
  const datos = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), datos]).toString("base64url");
}

function descifrar(cifrado) {
  const buf = Buffer.from(cifrado, "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", clave(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

const huella = (token) => crypto.createHash("sha256").update(token).digest("hex");
const nuevoToken = () => crypto.randomBytes(24).toString("base64url");
const ruta = (token) => `/e/${token}`;

// Respuestas { pregunta_id: valor } ↔ { codigo: valor } con el cuestionario dado.
function porCodigo(preguntas, porId) {
  const cod = new Map(preguntas.map((p) => [p.id, p.codigo]));
  const out = {};
  for (const [id, v] of Object.entries(porId || {})) {
    const c = cod.get(id);
    if (c && v !== undefined && v !== null && v !== NA) out[c] = v;
  }
  return out;
}

function porId(preguntas, codigos) {
  const id = new Map(preguntas.filter((p) => p.codigo).map((p) => [p.codigo, p.id]));
  const out = {};
  for (const [c, v] of Object.entries(codigos || {})) if (id.has(c)) out[id.get(c)] = v;
  return out;
}

async function enlaceActivo(db, clienteId) {
  const { rows } = await db.query(
    `select l.*, enc.nombre as encuestador
     from enlaces l left join encuestadores enc on enc.id = l.encuestador_id
     where l.cliente_twenty_id = $1 and l.revocado_en is null and l.enviado_en is null and l.vence_en > now()
     order by l.creado_en desc limit 1`,
    [clienteId]
  );
  return rows[0] || null;
}

function resumen(l) {
  return {
    ruta: ruta(descifrar(l.token_cifrado)),
    creado_en: l.creado_en,
    vence_en: l.vence_en,
    abierto_en: l.abierto_en,
    actualizado_en: l.actualizado_en,
    avance: l.avance,
    encuestador: l.encuestador || null,
  };
}

// Respuestas de la última gestión sin terminar del cliente (para que el encuestado
// siga donde quedó la llamada), por código de pregunta.
async function ultimaGestionAbierta(db, clienteId) {
  const { rows } = await db.query(
    `select e.id, e.resultado from encuestas e where e.cliente_twenty_id = $1 order by e.created_at desc limit 1`,
    [clienteId]
  );
  if (!rows[0] || !RESULTADOS_CIERRE.includes(rows[0].resultado)) return {};
  const { rows: r } = await db.query(
    `select p.codigo, r.valor from respuestas r join preguntas p on p.id = r.pregunta_id
     where r.encuesta_id = $1 and p.codigo is not null`,
    [rows[0].id]
  );
  return Object.fromEntries(r.filter((x) => x.valor !== NA).map((x) => [x.codigo, x.valor]));
}

// --- Encuestador -------------------------------------------------------------

async function estadoParaEncuestador(pool, clienteId) {
  if (!configEnlace()) return { status: 404, body: { error: "Este cliente no usa enlaces" } };
  const l = await enlaceActivo(pool, clienteId);
  return { status: 200, body: { enlace: l ? resumen(l) : null } };
}

// Crea el enlace de la empresa (o devuelve el que ya tiene activo). Al crearlo,
// registra la gestión como «enlace enviado» con lo respondido hasta ahora.
// body = { cuestionario_id, cliente_twenty_id, encuestador_id, respuestas: [{pregunta_id, valor}] }
async function crearEnlace(pool, body, { esAdmin = false } = {}) {
  const cfg = configEnlace();
  if (!cfg) return { status: 404, body: { error: "Este cliente no usa enlaces" } };
  const { cliente_twenty_id: clienteId, encuestador_id: encuestadorId } = body || {};
  const existente = await enlaceActivo(pool, clienteId || "00000000-0000-0000-0000-000000000000").catch(() => null);
  if (existente) return { status: 200, body: { enlace: resumen(existente), existente: true } };

  const registro = await registrarEncuesta(
    pool,
    { ...body, cierre: "enlace_enviado", idempotency_key: `enlace-crear:${clienteId}:${crypto.randomUUID()}` },
    { esAdmin }
  );
  if (registro.status >= 300) return registro;

  const cuestionario = await cargarCuestionarioActivo(pool);
  const previas = await ultimaGestionAbierta(pool, clienteId);
  const token = nuevoToken();
  const { rows } = await pool.query(
    `insert into enlaces (token_hash, token_cifrado, cliente_twenty_id, encuestador_id, cuestionario_id, borrador, vence_en)
     values ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7::int))
     returning *`,
    [huella(token), cifrar(token), clienteId, encuestadorId, cuestionario.id, JSON.stringify(previas), cfg.diasVigencia]
  );
  const { rows: enc } = await pool.query(`select nombre from encuestadores where id = $1`, [encuestadorId]);
  return {
    status: 201,
    body: { enlace: resumen({ ...rows[0], encuestador: enc[0]?.nombre }), existente: false, gestion: registro.body },
    despues: registro.despues,
  };
}

async function revocarEnlace(pool, clienteId) {
  const { rowCount } = await pool.query(
    `update enlaces set revocado_en = now() where cliente_twenty_id = $1 and revocado_en is null and enviado_en is null`,
    [clienteId]
  );
  return { status: 200, body: { revocados: rowCount } };
}

// --- Página pública ----------------------------------------------------------

async function buscarPorToken(db, token) {
  if (!configEnlace() || typeof token !== "string" || !TOKEN.test(token)) return null;
  const { rows } = await db.query(
    `select l.*, c.nombre as empresa, c.datos as datos_cliente from enlaces l join clientes_cache c on c.id_twenty = l.cliente_twenty_id
     where l.token_hash = $1`,
    [huella(token)]
  );
  return rows[0] || null;
}

function estadoDe(l) {
  if (!l) return "no_existe";
  if (l.enviado_en) return "enviado";
  if (l.revocado_en) return "revocado";
  if (new Date(l.vence_en) <= new Date()) return "vencido";
  return "activo";
}

const NO_DISPONIBLE = {
  no_existe: "Este enlace no existe. Revise que lo haya copiado completo.",
  enviado: "Esta encuesta ya fue enviada. ¡Muchas gracias por su participación!",
  revocado: "Este enlace ya no está disponible. Si desea participar, comuníquese con quien se lo envió.",
  vencido: "Este enlace venció. Si desea participar, comuníquese con quien se lo envió.",
};

async function leerPublico(pool, token) {
  const l = await buscarPorToken(pool, token);
  const estado = estadoDe(l);
  if (estado !== "activo") return { status: 200, body: { estado, mensaje: NO_DISPONIBLE[estado] } };
  const cuestionario = await cargarCuestionarioActivo(pool);
  if (!cuestionario) return { status: 409, body: { estado: "no_disponible", mensaje: "La encuesta no está disponible en este momento." } };
  if (!l.abierto_en) await pool.query(`update enlaces set abierto_en = now() where id = $1`, [l.id]);
  const { rows: cu } = await pool.query(`select nombre, guion_cierre from cuestionarios where id = $1`, [cuestionario.id]);
  const consentimiento = await consentimientoDelEnlace(pool, l);
  // Ya firmó (aquí o antes, en el enlace de consentimiento): la pregunta de consentimiento
  // queda respondida y su nombre propuesto, sin volver a pedir la firma.
  const borrador = { ...(l.borrador || {}) };
  const cfgCi = tenant().consentimientoFirmado;
  if (consentimiento?.firmado && cfgCi) {
    borrador[cfgCi.pregunta] = consentimiento.firmado.decision === "AUTORIZA" ? "SI" : "NO";
    if (cfgCi.preguntaNombre && !borrador[cfgCi.preguntaNombre] && consentimiento.firmado.nombre) borrador[cfgCi.preguntaNombre] = consentimiento.firmado.nombre;
  }
  return {
    status: 200,
    body: {
      estado,
      empresa: l.empresa,
      vence_en: l.vence_en,
      cuestionario: { id: cuestionario.id, nombre: cu[0]?.nombre, cierre: cu[0]?.guion_cierre, preguntas: cuestionario.preguntas },
      respuestas: prellenarRespuestas(cuestionario.preguntas, { datos: l.datos_cliente || {} }, porId(cuestionario.preguntas, borrador)),
      // Respuestas que pone el sistema (canal, gestión): no se le muestran al encuestado.
      fijas: porId(cuestionario.preguntas, tenant().enlaceAutoadministrado?.respuestasFijas || {}),
      consentimiento,
    },
  };
}

async function guardarPublico(pool, token, body) {
  const l = await buscarPorToken(pool, token);
  const estado = estadoDe(l);
  if (estado !== "activo") return { status: 409, body: { estado, mensaje: NO_DISPONIBLE[estado] } };
  const cuestionario = await cargarCuestionarioActivo(pool);
  const borrador = porCodigo(cuestionario.preguntas, body?.respuestas);
  const json = JSON.stringify(borrador);
  if (json.length > MAX_BORRADOR) return { status: 413, body: { error: "Respuestas demasiado grandes" } };
  const avance = Math.max(0, Math.min(100, Math.round(Number(body?.avance) || 0)));
  await pool.query(`update enlaces set borrador = $2, avance = $3, actualizado_en = now() where id = $1`, [l.id, json, avance]);
  return { status: 200, body: { ok: true } };
}

// Consentimiento firmado (clientes con consentimientoFirmado): es el primer paso de la
// encuesta por enlace. Se carga aquí para no crear un ciclo entre módulos.
async function consentimientoDelEnlace(pool, l) {
  const c = require("./consentimientos");
  const cfg = c.configConsentimiento();
  if (!cfg) return null;
  return { requerido: true, ...c.textoPublico(cfg), firmado: await c.firmaDelEnlace(pool, l) };
}

async function firmarConsentimientoPublico(pool, token, body, meta) {
  const l = await buscarPorToken(pool, token);
  const estado = estadoDe(l);
  if (estado !== "activo") return { status: 409, body: { estado, mensaje: NO_DISPONIBLE[estado] } };
  const { firmarDesdeEnlace, firmaDelEnlace } = require("./consentimientos");
  if (await firmaDelEnlace(pool, l)) return { status: 409, body: { error: "El consentimiento ya fue registrado." } };
  const r = await firmarDesdeEnlace(pool, l, body, meta);
  if (r.status < 300) {
    // La pregunta de consentimiento queda respondida con lo que eligió.
    const ci = tenant().consentimientoFirmado?.pregunta;
    if (ci) {
      const valor = r.body.comprobante.decision === "AUTORIZA" ? "SI" : "NO";
      await pool.query(`update enlaces set borrador = borrador || jsonb_build_object($2::text, $3::text), actualizado_en = now() where id = $1`, [l.id, ci, valor]);
    }
  }
  return r;
}

// Envío final: canal «enlace», a nombre del encuestador que lo compartió.
async function enviarPublico(pool, token, body) {
  const l = await buscarPorToken(pool, token);
  const estado = estadoDe(l);
  if (estado !== "activo") return { status: 409, body: { estado, mensaje: NO_DISPONIBLE[estado] } };
  const firma = await consentimientoDelEnlace(pool, l);
  if (firma && !firma.firmado) return { status: 409, body: { error: "Primero registre el consentimiento informado." } };
  const cuestionario = await cargarCuestionarioActivo(pool);
  const mapa = porCodigo(cuestionario.preguntas, body?.respuestas);
  // La respuesta de consentimiento es la que quedó firmada, no la que mande el navegador.
  const ciCodigo = tenant().consentimientoFirmado?.pregunta;
  if (firma && ciCodigo) mapa[ciCodigo] = firma.firmado.decision === "AUTORIZA" ? "SI" : "NO";
  const fijas = tenant().enlaceAutoadministrado?.respuestasFijas || {};
  const respuestas = Object.entries(porId(cuestionario.preguntas, { ...mapa, ...fijas })).map(([pregunta_id, valor]) => ({ pregunta_id, valor }));
  const registro = await registrarEncuesta(pool, {
    cuestionario_id: cuestionario.id,
    cliente_twenty_id: l.cliente_twenty_id,
    encuestador_id: l.encuestador_id,
    respuestas,
    idempotency_key: `enlace-envio:${l.id}`,
  });
  if (registro.status < 300 && registro.body?.id) {
    await pool.query(
      `update enlaces set enviado_en = now(), encuesta_id = $2, borrador = $3, avance = 100, actualizado_en = now() where id = $1`,
      [l.id, registro.body.id, JSON.stringify(mapa)]
    );
  }
  return registro;
}

module.exports = {
  configEnlace,
  estadoParaEncuestador,
  crearEnlace,
  revocarEnlace,
  leerPublico,
  guardarPublico,
  enviarPublico,
  firmarConsentimientoPublico,
  buscarPorToken,
  // compartidos con lib/consentimientos.js y pruebas
  cifrar,
  descifrar,
  huella,
  nuevoToken,
  enlaceActivo,
  porCodigo,
  porId,
  estadoDe,
  TOKEN,
};
