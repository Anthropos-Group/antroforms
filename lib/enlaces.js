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
  // Ya empezó a responder: sale de la lista de llamadas (ver marcarEnCurso). Solo
  // cuenta lo que la persona cambió: abrir la página guarda sola las respuestas
  // automáticas (canal, gestión, nombre precargado) y lo que venía de una llamada,
  // y los antivirus de correo abren los enlaces apenas llega el mensaje.
  const despues = respuestasNuevas(cuestionario.preguntas, l.borrador, borrador).length
    ? await marcarEnCurso(pool, l.cliente_twenty_id)
    : null;
  return { status: 200, body: { ok: true }, despues };
}

// Códigos de pregunta que la persona respondió o cambió en este guardado (sin las
// respuestas fijas del enlace ni las precargadas con datos de la empresa).
function respuestasNuevas(preguntas, antes, ahora) {
  const automaticas = new Set([
    ...Object.keys(tenant().enlaceAutoadministrado?.respuestasFijas || {}),
    ...(preguntas || []).filter((p) => p.codigo && p.config?.prellenar).map((p) => p.codigo),
  ]);
  const previo = antes || {};
  return Object.entries(ahora || {})
    .filter(([codigo, valor]) => !automaticas.has(codigo) && JSON.stringify(valor) !== JSON.stringify(previo[codigo]))
    .map(([codigo]) => codigo);
}

// --- Encuestado respondiendo por enlace ------------------------------------
// Cuando el encuestado empieza la encuesta por su cuenta (firma el consentimiento o
// guarda su primera respuesta), la empresa pasa al estado «respondiendo por enlace»
// (enlaceAutoadministrado.estadoEnCurso) en la copia local y en Twenty: así sale de
// la lista de llamadas y nadie lo vuelve a llamar a presentarle el estudio. No pisa
// una encuesta completa. Devuelve la tarea para Twenty (después de responder) o null.
async function marcarEnCurso(pool, clienteId) {
  const estado = configEnlace()?.estadoEnCurso;
  if (!estado) return null;
  return cambiarEstado(pool, clienteId, estado, []);
}

// Cambia el estado de la empresa en la copia local y deja el cambio a Twenty en la
// cola (devuelve la tarea para después de responder, o null si no cambió). Nunca pisa
// una encuesta completa ni el mismo estado; `noPisar` agrega otros estados a respetar.
async function cambiarEstado(pool, clienteId, estado, noPisar = []) {
  const completada = tenant().twenty.estados?.completada || "COMPLETA";
  const { rows } = await pool.query(
    `update clientes_cache set status = $2
     where id_twenty = $1 and upper(coalesce(status, '')) <> all($3::text[])
     returning id_twenty`,
    [clienteId, estado, [estado, completada, ...noPisar]]
  );
  if (!rows[0]) return null;
  const { patchEstado, twentyConfigurado, twentyEnVivoDisponible, registrarFalloEnVivo } = require("./twenty");
  if (!twentyConfigurado()) return null;
  // Pendiente en la cola: si Twenty no responde ahora, lo reintenta el refresco y
  // mientras tanto el refresco no pisa el estado local.
  const { rows: pend } = await pool.query(
    `insert into pending_twenty_sync (cliente_twenty_id, status_target) values ($1, $2) returning id`,
    [clienteId, estado]
  );
  return async () => {
    if (!twentyEnVivoDisponible()) return;
    try {
      await patchEstado(clienteId, estado, { timeoutMs: 8000, reintentos: 0 });
      await pool.query(`delete from pending_twenty_sync where id = $1`, [pend[0].id]);
    } catch (err) {
      registrarFalloEnVivo(err);
      console.error(`Twenty no respondió al marcar ${clienteId} como ${estado}; queda en la cola:`, err.message);
    }
  };
}

// --- Solicitud de cita desde el correo ------------------------------------------
// Botón «Agendar cita» del correo de la campaña: /cita/<token> (mismo token que la
// encuesta). Al abrirse, la página solo consulta (infoCitaPublico, sin cambios): los
// antivirus de correo abren todos los enlaces apenas llega el mensaje. La solicitud se
// registra cuando la persona pulsa «Sí, quiero que me contacten» (POST) y la empresa
// pasa a `enlaceAutoadministrado.estadoCitaSolicitada`, que sigue en la lista de
// llamadas. No pisa a quien ya está respondiendo por enlace, una cita agendada ni una
// encuesta completa. Idempotente: repetir el clic no cambia nada.
async function infoCitaPublico(pool, token) {
  const cfg = configEnlace();
  if (!cfg?.estadoCitaSolicitada) return { status: 404, body: { estado: "no_disponible" } };
  const l = await buscarPorToken(pool, token);
  if (!l) return { status: 404, body: { estado: "no_existe", mensaje: NO_DISPONIBLE.no_existe } };
  const base = { empresa: l.empresa, encuesta: estadoDe(l) === "activo" ? ruta(token) : null };
  if (l.enviado_en) return { status: 200, body: { ...base, estado: "ya_respondio" } };
  return { status: 200, body: { ...base, estado: l.cita_solicitada_en ? "registrada" : "por_confirmar" } };
}

async function solicitarCitaPublico(pool, token) {
  const cfg = configEnlace();
  if (!cfg?.estadoCitaSolicitada) return { status: 404, body: { estado: "no_disponible" } };
  const l = await buscarPorToken(pool, token);
  if (!l) return { status: 404, body: { estado: "no_existe", mensaje: NO_DISPONIBLE.no_existe } };
  const base = { empresa: l.empresa, encuesta: estadoDe(l) === "activo" ? ruta(token) : null };
  if (l.enviado_en) return { status: 200, body: { ...base, estado: "ya_respondio" } };
  await pool.query(`update enlaces set cita_solicitada_en = coalesce(cita_solicitada_en, now()) where id = $1`, [l.id]);
  // Prioridad: completa > respondiendo por enlace > cita agendada > cita solicitada.
  const respetar = [tenant().twenty.estadosCierre?.cita, cfg.estadoEnCurso].filter(Boolean);
  const despues = await cambiarEstado(pool, l.cliente_twenty_id, cfg.estadoCitaSolicitada, respetar);
  return { status: 200, body: { ...base, estado: "registrada" }, despues };
}

// --- Campaña masiva ----------------------------------------------------------
// Enlaces para un envío masivo (WhatsApp / correo a muchas empresas): uno por empresa,
// el mismo para todos sus contactos (es una sola encuesta por empresa). No registra
// gestiones ni cambia estados (la empresa sigue en la lista de llamadas hasta que
// empiece a responder). Si la empresa ya tiene un enlace activo, se devuelve ese.
// Las encuestas que lleguen por estos enlaces quedan a nombre del encuestador
// interno `enlaceAutoadministrado.campana.encuestador` (inactivo: no inicia sesión).
async function encuestadorCampana(pool, nombre) {
  const { rows } = await pool.query(`select id from encuestadores where lower(nombre) = lower($1) order by created_at limit 1`, [nombre]);
  if (rows[0]) return rows[0].id;
  const { rows: nuevo } = await pool.query(`insert into encuestadores (nombre, activo) values ($1, false) returning id`, [nombre]);
  return nuevo[0].id;
}

const soloDigitos = (v) => String(v ?? "").replace(/\D/g, "");
const rucNormal = (v) => {
  const d = soloDigitos(v);
  return d.length === 12 ? `0${d}` : d;
};

// { rucs: [...] } y/o { codigos: [...] } → [{ ruc, codigo, empresa, estado, url }]
// estado: nuevo · existente · completa (ya respondió: sin enlace) · no_encontrada.
async function crearEnlacesCampana(pool, { rucs = [], codigos = [] } = {}) {
  const cfg = configEnlace();
  if (!cfg) return { status: 404, body: { error: "Este cliente no usa enlaces" } };
  const campana = { encuestador: "Campaña masiva (enlace)", diasVigencia: cfg.diasVigencia, ...(cfg.campana || {}) };
  const base = (tenant().enviosOficiales?.urlApp || process.env.APP_URL || "").replace(/\/+$/, "");
  const pedidos = [
    ...[...new Set(rucs.map(rucNormal).filter((r) => r.length >= 10))].map((ruc) => ({ ruc })),
    ...[...new Set(codigos.map((c) => String(c).trim().toUpperCase()).filter(Boolean))].map((codigo) => ({ codigo })),
  ];
  if (!pedidos.length) return { status: 400, body: { error: "Envíe rucs o codigos" } };
  if (pedidos.length > 2000) return { status: 400, body: { error: "Máximo 2000 empresas por pedido" } };

  const cuestionario = await cargarCuestionarioActivo(pool);
  if (!cuestionario) return { status: 409, body: { error: "No hay cuestionario activo" } };
  const encuestadorId = await encuestadorCampana(pool, campana.encuestador);
  const { rows: empresas } = await pool.query(
    `select c.id_twenty, c.codigo_cliente, c.nombre, c.datos->>'ruc' as ruc,
            exists (select 1 from encuestas e where e.completada and e.cliente_twenty_id = c.id_twenty) as completa
     from clientes_cache c
     where c.datos->>'ruc' = any($1::text[]) or upper(c.codigo_cliente) = any($2::text[])`,
    [pedidos.filter((p) => p.ruc).map((p) => p.ruc), pedidos.filter((p) => p.codigo).map((p) => p.codigo)]
  );
  const porRuc = new Map(empresas.map((e) => [e.ruc, e]));
  const porCodigo = new Map(empresas.map((e) => [String(e.codigo_cliente || "").toUpperCase(), e]));

  const resultados = [];
  const hechas = new Map();
  for (const p of pedidos) {
    const e = p.ruc ? porRuc.get(p.ruc) : porCodigo.get(p.codigo);
    if (!e) {
      resultados.push({ ...p, estado: "no_encontrada", url: null });
      continue;
    }
    const fila = { ruc: e.ruc, codigo: e.codigo_cliente, empresa: e.nombre };
    if (hechas.has(e.id_twenty)) {
      resultados.push({ ...fila, ...hechas.get(e.id_twenty) });
      continue;
    }
    let r;
    if (e.completa) {
      r = { estado: "completa", url: null };
    } else {
      const activo = await enlaceActivo(pool, e.id_twenty);
      if (activo) {
        r = { estado: "existente", url: base + ruta(descifrar(activo.token_cifrado)) };
      } else {
        // Si hubo una llamada a medias, el encuestado sigue donde quedó.
        const previas = await ultimaGestionAbierta(pool, e.id_twenty);
        const token = nuevoToken();
        await pool.query(
          `insert into enlaces (token_hash, token_cifrado, cliente_twenty_id, encuestador_id, cuestionario_id, borrador, vence_en)
           values ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7::int))`,
          [huella(token), cifrar(token), e.id_twenty, encuestadorId, cuestionario.id, JSON.stringify(previas), campana.diasVigencia]
        );
        r = { estado: "nuevo", url: base + ruta(token) };
      }
    }
    hechas.set(e.id_twenty, r);
    resultados.push({ ...fila, ...r });
  }
  const resumen = resultados.reduce((acc, x) => ({ ...acc, [x.estado]: (acc[x.estado] || 0) + 1 }), {});
  return { status: 200, body: { resumen, enlaces: resultados } };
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
    // Firmó: ya está respondiendo por su cuenta (sale de la lista de llamadas).
    if (r.body?.comprobante?.decision === "AUTORIZA") {
      const enCurso = await marcarEnCurso(pool, l.cliente_twenty_id);
      if (enCurso) {
        const previo = r.despues;
        return { ...r, despues: async () => { if (previo) await previo(); await enCurso(); } };
      }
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
  crearEnlacesCampana,
  marcarEnCurso,
  solicitarCitaPublico,
  infoCitaPublico,
  cambiarEstado,
  respuestasNuevas,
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
