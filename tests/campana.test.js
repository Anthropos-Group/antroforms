// PUCE: enlaces para la campaña masiva y estado «respondiendo por enlace».
process.env.TENANT = "puce";
process.env.ADMIN_SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || "secreto-de-prueba-para-enlaces-1234567890";
delete process.env.TWENTY_API_URL;
delete process.env.TWENTY_API_KEY;
const test = require("node:test");
const assert = require("node:assert/strict");
const { crearEnlacesCampana, marcarEnCurso, cifrar, huella } = require("../lib/enlaces");
const { tenant } = require("../lib/tenant");

// Base de datos simulada con lo justo para estas funciones.
function baseFalsa({ empresas, enlacesActivos = {}, encuestadores = [], statusInicial = {} }) {
  const db = { insertados: [], encuestadores: [...encuestadores], status: { ...statusInicial } };
  db.query = async (sql, params = []) => {
    if (/from cuestionarios where activo/.test(sql)) return { rows: [{ id: "cu1" }] };
    if (/from preguntas where cuestionario_id/.test(sql)) return { rows: [] };
    if (/from encuestadores where lower\(nombre\)/.test(sql)) return { rows: db.encuestadores.filter((e) => e.nombre.toLowerCase() === params[0].toLowerCase()) };
    if (/insert into encuestadores/.test(sql)) {
      const e = { id: "enc-campana", nombre: params[0], activo: false };
      db.encuestadores.push(e);
      return { rows: [e] };
    }
    if (/from clientes_cache c/.test(sql)) {
      return { rows: empresas.filter((e) => params[0].includes(e.ruc) || params[1].includes(String(e.codigo_cliente).toUpperCase())) };
    }
    if (/from enlaces l left join encuestadores/.test(sql)) return { rows: enlacesActivos[params[0]] ? [enlacesActivos[params[0]]] : [] };
    if (/from encuestas e where e.cliente_twenty_id/.test(sql)) return { rows: [] };
    if (/insert into enlaces/.test(sql)) {
      db.insertados.push(params);
      return { rows: [] };
    }
    if (/update clientes_cache set status/.test(sql)) {
      const actual = String(db.status[params[0]] || "").toUpperCase();
      if (params[2].includes(actual)) return { rows: [] };
      db.status[params[0]] = params[1];
      return { rows: [{ id_twenty: params[0] }] };
    }
    throw new Error(`consulta inesperada: ${sql}`);
  };
  return db;
}

const empresas = [
  { id_twenty: "t1", codigo_cliente: "EMP-1790004724001", nombre: "ACERO S.A.", ruc: "1790004724001", completa: false },
  { id_twenty: "t2", codigo_cliente: "EMP-1791881222001", nombre: "OTRA S.A.", ruc: "1791881222001", completa: false },
  { id_twenty: "t3", codigo_cliente: "EMP-0990000000001", nombre: "YA RESPONDIÓ", ruc: "0990000000001", completa: true },
];

test("campaña: un enlace por empresa, reutiliza el activo, omite las completas y no registra gestiones", async () => {
  const tokenViejo = "tokenViejoDePrueba_abcdefghijklmnop";
  const db = baseFalsa({ empresas, enlacesActivos: { t2: { token_cifrado: cifrar(tokenViejo) } } });
  const r = await crearEnlacesCampana(db, {
    // RUC repetido (dos contactos de la misma empresa), sin el 0 inicial y uno que no existe.
    rucs: ["1790004724001", "1790004724001", "1791881222001", "990000000001", "1799999999001"],
  });
  assert.equal(r.status, 200);
  const porRuc = Object.fromEntries(r.body.enlaces.map((e) => [e.ruc, e]));
  assert.equal(r.body.enlaces.length, 4, "los RUC repetidos se piden una vez");
  assert.match(porRuc["1790004724001"].url, /^https:\/\/encuestas-puce\.aiagentrevenue\.online\/e\/[A-Za-z0-9_-]{32}$/);
  assert.equal(porRuc["1790004724001"].estado, "nuevo");
  assert.equal(porRuc["1791881222001"].url, `https://encuestas-puce.aiagentrevenue.online/e/${tokenViejo}`);
  assert.equal(porRuc["1791881222001"].estado, "existente");
  assert.equal(porRuc["0990000000001"].estado, "completa");
  assert.equal(porRuc["0990000000001"].url, null);
  assert.equal(porRuc["1799999999001"].estado, "no_encontrada");
  assert.deepEqual(r.body.resumen, { nuevo: 1, existente: 1, completa: 1, no_encontrada: 1 });
  // Un solo enlace nuevo, a nombre del encuestador interno (inactivo) y con 45 días.
  assert.equal(db.insertados.length, 1);
  const [hash, , cliente, encuestador, , , dias] = db.insertados[0];
  assert.equal(hash, huella(porRuc["1790004724001"].url.split("/e/")[1]), "el token se guarda solo como huella");
  assert.equal(cliente, "t1");
  assert.equal(encuestador, "enc-campana");
  assert.equal(dias, 45);
  assert.deepEqual(db.encuestadores.map((e) => [e.nombre, e.activo]), [["Campaña masiva (enlace)", false]]);
});

test("campaña: también por código y con el encuestador interno ya creado", async () => {
  const db = baseFalsa({ empresas, encuestadores: [{ id: "enc-existe", nombre: "Campaña masiva (enlace)" }] });
  const r = await crearEnlacesCampana(db, { codigos: ["emp-1790004724001"] });
  assert.equal(r.body.enlaces[0].estado, "nuevo");
  assert.equal(db.insertados[0][3], "enc-existe");
  assert.equal((await crearEnlacesCampana(db, {})).status, 400);
});

test("respondiendo por enlace: cambia el estado una vez y no pisa una encuesta completa", async () => {
  const db = baseFalsa({ empresas, statusInicial: { t1: "PENDIENTE", t2: "COMPLETA" } });
  await marcarEnCurso(db, "t1");
  assert.equal(db.status.t1, "RESPONDIENDO_ENLACE");
  await marcarEnCurso(db, "t1"); // ya estaba: no hace nada
  await marcarEnCurso(db, "t2");
  assert.equal(db.status.t2, "COMPLETA");
});

test("configuración PUCE: estado en Twenty, fuera de la lista de llamadas y campos de la campaña", () => {
  const t = tenant("puce");
  assert.ok(t.twenty.estadosExcluidos.includes("RESPONDIENDO_ENLACE"));
  const estado = t.esquemaTwenty.find((c) => c.name === "estadoGestion");
  assert.ok(estado.opciones.some(([v]) => v === "RESPONDIENDO_ENLACE"));
  for (const campo of ["urlEncuesta", "contactosCampana"]) assert.ok(t.esquemaTwenty.some((c) => c.name === campo), campo);
  for (const otro of ["edimca", "coop23dejulio"]) assert.ok(!tenant(otro).enlaceAutoadministrado, otro);
});

test("agendar cita desde el correo: registra la solicitud y cambia el estado sin pisar una cita ni una completa", async () => {
  const { solicitarCitaPublico, cifrar: cif } = require("../lib/enlaces");
  const futuro = new Date(Date.now() + 864e5).toISOString();
  const enlaces = {
    [huella("tokenEmpresaUno_abcdefghijklmnopqr")]: { id: "l1", cliente_twenty_id: "t1", empresa: "ACERO S.A.", vence_en: futuro },
    [huella("tokenEmpresaDos_abcdefghijklmnopqr")]: { id: "l2", cliente_twenty_id: "t2", empresa: "OTRA S.A.", vence_en: futuro },
    [huella("tokenYaRespondio_abcdefghijklmnopq")]: { id: "l3", cliente_twenty_id: "t3", empresa: "LISTA", vence_en: futuro, enviado_en: new Date() },
  };
  const db = baseFalsa({ empresas, statusInicial: { t1: "PENDIENTE", t2: "CITA" } });
  const marcadas = [];
  const query = db.query;
  db.query = async (sql, params = []) => {
    if (/from enlaces l join clientes_cache c/.test(sql)) return { rows: enlaces[params[0]] ? [enlaces[params[0]]] : [] };
    if (/set cita_solicitada_en/.test(sql)) {
      marcadas.push(params[0]);
      return { rows: [] };
    }
    return query(sql, params);
  };
  const r1 = await solicitarCitaPublico(db, "tokenEmpresaUno_abcdefghijklmnopqr");
  assert.equal(r1.body.estado, "registrada");
  assert.equal(r1.body.encuesta, "/e/tokenEmpresaUno_abcdefghijklmnopqr", "se ofrece responder ahora");
  assert.equal(db.status.t1, "SOLICITA_CITA");
  await solicitarCitaPublico(db, "tokenEmpresaDos_abcdefghijklmnopqr");
  assert.equal(db.status.t2, "CITA", "una cita ya agendada no se pisa");
  assert.deepEqual(marcadas, ["l1", "l2"], "la solicitud queda registrada para medirla");
  assert.equal((await solicitarCitaPublico(db, "tokenYaRespondio_abcdefghijklmnopq")).body.estado, "ya_respondio");
  assert.equal((await solicitarCitaPublico(db, "tokenQueNoExiste_abcdefghijklmnopq")).status, 404);
  // Sigue en la lista de llamadas (no está entre los excluidos) y existe en Twenty.
  const t = tenant("puce");
  assert.ok(!t.twenty.estadosExcluidos.includes("SOLICITA_CITA"));
  assert.ok(t.esquemaTwenty.find((c) => c.name === "estadoGestion").opciones.some(([v]) => v === "SOLICITA_CITA"));
});

test("abrir la encuesta no cuenta como «respondiendo»: solo lo que la persona cambia", () => {
  const { respuestasNuevas } = require("../lib/enlaces");
  const preguntas = require("../tenants/puce.cuestionario").preguntas.map((p, i) => ({ ...p, id: `p${i}` }));
  // Lo que guarda la página al abrirse (lo que vieron los antivirus del correo).
  const automatico = { CANAL: "ENLACE", GESTION: "RESPONDE", ENC_NOMBRE: "Juan Carlos Test" };
  assert.deepEqual(respuestasNuevas(preguntas, {}, automatico), []);
  // Lo que venía de una llamada a medias tampoco es nuevo.
  const deLaLlamada = { LM01_01: { calificacion: 5 } };
  assert.deepEqual(respuestasNuevas(preguntas, deLaLlamada, { ...automatico, ...deLaLlamada }), []);
  // Una respuesta nueva o cambiada sí.
  assert.deepEqual(respuestasNuevas(preguntas, deLaLlamada, { ...automatico, LM01_01: { calificacion: 6 }, LM01_02: { calificacion: 3 } }), ["LM01_01", "LM01_02"]);
});

test("agendar cita: abrir la página no registra nada y la solicitud no pisa a quien ya está respondiendo", async () => {
  const { solicitarCitaPublico, infoCitaPublico } = require("../lib/enlaces");
  const futuro = new Date(Date.now() + 864e5).toISOString();
  const enlaces = {
    [huella("tokenAntivirus_abcdefghijklmnopqrst")]: { id: "l1", cliente_twenty_id: "t1", empresa: "ACERO S.A.", vence_en: futuro },
    [huella("tokenRespondiendo_abcdefghijklmnopq")]: { id: "l2", cliente_twenty_id: "t2", empresa: "OTRA S.A.", vence_en: futuro },
  };
  const db = baseFalsa({ empresas, statusInicial: { t1: "PENDIENTE", t2: "RESPONDIENDO_ENLACE" } });
  const escrituras = [];
  const query = db.query;
  db.query = async (sql, params = []) => {
    if (/from enlaces l join clientes_cache c/.test(sql)) return { rows: enlaces[params[0]] ? [enlaces[params[0]]] : [] };
    if (/^\s*(update|insert)/i.test(sql)) escrituras.push(sql);
    if (/set cita_solicitada_en/.test(sql)) return { rows: [] };
    return query(sql, params);
  };
  // Lo que hace un antivirus (o la persona) al abrir la página: solo consulta.
  const info = await infoCitaPublico(db, "tokenAntivirus_abcdefghijklmnopqrst");
  assert.equal(info.body.estado, "por_confirmar");
  assert.deepEqual(escrituras, [], "abrir la página no escribe nada");
  assert.equal(db.status.t1, "PENDIENTE");
  // Quien ya está respondiendo por enlace no pasa a «solicitó cita».
  await solicitarCitaPublico(db, "tokenRespondiendo_abcdefghijklmnopq");
  assert.equal(db.status.t2, "RESPONDIENDO_ENLACE");
});

test("reporte diario: bloque de la campaña solo con acciones de personas", async () => {
  const { datosCampana, resumenReporte } = require("../lib/reporte-gestion");
  let consulta;
  const pool = {
    query: async (sql, params) => {
      consulta = { sql, params };
      return { rows: [{ enlaces: 718, empezaron: 2, en_curso: 2, completas: 0, citas: 1, empezaron_ayer: 1, completas_ayer: 0, citas_ayer: 1, inicio: new Date("2026-12-08T22:00:48Z") }] };
    },
  };
  const c = await datosCampana(pool);
  assert.deepEqual(consulta.params, ["Campaña masiva (enlace)", "2026-12-09T16:54:07Z"], "citas solo desde el botón de confirmación");
  assert.match(consulta.sql, /decision = 'AUTORIZA'/, "empezar = consentimiento firmado, no abrir el enlace");
  assert.doesNotMatch(consulta.sql, /abierto_en/, "las aperturas (antivirus) no se cuentan");
  const r = resumenReporte({ campana: c, ciudades: [], productividad: [], totales: { llamadas: 0, efectivas: 0, encuestadores: 0, inicio: null } });
  assert.deepEqual(
    { ...r.campana, inicio: undefined },
    { enlaces: 718, empezaron: 2, en_curso: 2, completas: 0, citas_confirmadas: 1, ayer: { empezaron: 1, completas: 0, citas_confirmadas: 1 }, inicio: undefined }
  );
});

test("carta del decanato: por correo (PDF adjunto) o por WhatsApp (plantilla con encabezado documento)", async () => {
  const fs = require("fs");
  const path = require("path");
  process.env.ENVIOS_CORREO_URL = "https://n8n.prueba/webhook/correo";
  process.env.ENVIOS_WHATSAPP_URL = "https://n8n.prueba/webhook/whatsapp";
  const { enviarEnlace } = require("../lib/envios");
  const t = tenant("puce");
  // El PDF existe donde lo busca /carta (tenants/ va en la imagen Docker).
  const pdf = fs.readFileSync(path.join(__dirname, "..", "tenants", t.cartaPresentacion.archivo));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");

  const tokenEncuesta = "tokenEncuestaCarta_abcdefghijklmnop";
  let conEnlace = false;
  let statusEmpresa = "PENDIENTE";
  const insertados = [];
  const pool = {
    query: async (sql, params = []) => {
      if (/from clientes_cache where id_twenty/.test(sql)) return { rows: [{ id_twenty: "t1", nombre: "ACERO S.A.", telefono1: null, datos: {} }] };
      if (/from enlaces l left join encuestadores/.test(sql)) return { rows: conEnlace ? [{ token_cifrado: cifrar(tokenEncuesta) }] : [] };
      if (/count\(\*\)::int n from envios/.test(sql)) return { rows: [{ n: 0 }] };
      if (/select nombre from encuestadores/.test(sql)) return { rows: [{ nombre: "Ambar" }] };
      if (/insert into envios/.test(sql)) {
        insertados.push(params);
        return { rows: [{ id: `env${insertados.length}` }] };
      }
      if (/update envios set estado/.test(sql)) return { rows: [] };
      if (/update clientes_cache set status/.test(sql)) {
        // [cliente, estado nuevo, estados que no se pisan]
        if (params[2].includes(statusEmpresa)) return { rows: [] };
        statusEmpresa = params[1];
        return { rows: [{ id_twenty: params[0] }] };
      }
      throw new Error(`consulta inesperada: ${sql}`);
    },
  };
  const enviados = [];
  const fetchOriginal = global.fetch;
  global.fetch = async (url, opts) => {
    enviados.push({ url, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
  };
  try {
    const base = { cliente_twenty_id: "t1", encuestador_id: "e1", canal: "correo", destino: "gerente@acero.com.ec" };
    // Solo la carta: no necesita enlace de encuesta.
    const r1 = await enviarEnlace(pool, { ...base, tipo: "carta" });
    assert.equal(r1.status, 201);
    const p1 = enviados[0].body;
    assert.equal(enviados[0].url, "https://n8n.prueba/webhook/correo");
    assert.equal(p1.enlace, "https://encuestas-puce.aiagentrevenue.online/carta");
    assert.deepEqual(p1.carta, { url: "https://encuestas-puce.aiagentrevenue.online/carta", nombre: t.cartaPresentacion.nombre });
    assert.match(p1.asunto, /Decanato/);
    assert.match(p1.mensaje, /encuestas-puce\.aiagentrevenue\.online\/carta/);
    // Por WhatsApp: plantilla con encabezado DOCUMENTO; Meta descarga el PDF de /carta.
    const w1 = await enviarEnlace(pool, { ...base, canal: "whatsapp", destino: "0991234567", tipo: "carta" });
    assert.equal(w1.status, 201);
    const pw1 = enviados[1].body;
    assert.equal(enviados[1].url, "https://n8n.prueba/webhook/whatsapp");
    assert.equal(pw1.telefono, "593991234567");
    assert.equal(pw1.plantilla, "carta_decanato_puce");
    assert.equal(pw1.idioma, "es_EC");
    assert.deepEqual(pw1.parametros, ["señor(a)"]);
    assert.deepEqual(pw1.encabezado_documento, { link: "https://encuestas-puce.aiagentrevenue.online/carta", filename: t.cartaPresentacion.nombre });
    assert.equal(pw1.boton_url, null);
    // Encuesta + carta: necesita el enlace de la encuesta.
    assert.equal((await enviarEnlace(pool, { ...base, tipo: "encuesta_carta" })).status, 409);
    conEnlace = true;
    const r2 = await enviarEnlace(pool, { ...base, tipo: "encuesta_carta" });
    assert.equal(r2.status, 201);
    const p2 = enviados[2].body;
    assert.equal(p2.encabezado_documento, null, "por correo el PDF va adjunto (carta), no como encabezado");
    assert.equal(p2.enlace, `https://encuestas-puce.aiagentrevenue.online/e/${tokenEncuesta}`);
    assert.equal(p2.carta.url, "https://encuestas-puce.aiagentrevenue.online/carta");
    assert.ok(p2.mensaje.includes(p2.enlace) && p2.mensaje.includes("/carta"), "el texto trae la encuesta y la carta");
    const w2 = await enviarEnlace(pool, { ...base, canal: "whatsapp", destino: "0991234567", tipo: "encuesta_carta" });
    assert.equal(w2.status, 201);
    const pw2 = enviados[3].body;
    assert.equal(pw2.plantilla, "carta_encuesta_puce");
    assert.deepEqual(pw2.parametros, ["señor(a)", `https://encuestas-puce.aiagentrevenue.online/e/${tokenEncuesta}`]);
    assert.equal(pw2.encabezado_documento.link, "https://encuestas-puce.aiagentrevenue.online/carta");
    assert.deepEqual(insertados.map((x) => x[2]), ["carta", "carta", "encuesta_carta", "encuesta_carta"], "quedan registrados como envíos (no como gestiones)");
    // La encuesta sola sigue igual (sin carta ni documento), también por WhatsApp.
    const r3 = await enviarEnlace(pool, { ...base, tipo: "encuesta" });
    assert.equal(r3.status, 201);
    assert.equal(enviados[4].body.carta, null);
    const w3 = await enviarEnlace(pool, { ...base, canal: "whatsapp", destino: "0991234567", tipo: "encuesta" });
    assert.equal(w3.status, 201);
    assert.equal(enviados[5].body.plantilla, "campana_puce");
    assert.equal(enviados[5].body.encabezado_documento, null);
    assert.equal(enviados[5].body.carta, null);
    // Enviar la carta deja la empresa en «Carta enviada» (sigue en la lista de llamadas).
    assert.equal(statusEmpresa, "CARTA_ENVIADA");
    assert.ok(!t.twenty.estadosExcluidos.includes("CARTA_ENVIADA"));
    const opciones = t.esquemaTwenty.find((c) => c.name === "estadoGestion").opciones.map(([v]) => v);
    assert.equal(opciones.indexOf("CARTA_ENVIADA"), 3, "cuarta en la lista de estados");
    // No pisa a quien ya está respondiendo por enlace (ni una encuesta completa).
    statusEmpresa = "RESPONDIENDO_ENLACE";
    await enviarEnlace(pool, { ...base, tipo: "carta" });
    assert.equal(statusEmpresa, "RESPONDIENDO_ENLACE");
    statusEmpresa = "COMPLETA";
    await enviarEnlace(pool, { ...base, tipo: "encuesta_carta" });
    assert.equal(statusEmpresa, "COMPLETA");
  } finally {
    global.fetch = fetchOriginal;
  }
});

test("empresas de prueba (EMP-TEST-…) fuera de reportes y métricas", () => {
  const { sinPrueba, construirFiltro } = require("../lib/reportes");
  assert.equal(sinPrueba("e.codigo_cliente"), "coalesce(e.codigo_cliente, '') not ilike 'EMP-TEST-%'");
  assert.match(construirFiltro({}).where, /not ilike 'EMP-TEST-%'/, "también en la exportación de respuestas");
  const fuente = require("fs").readFileSync(require("path").join(__dirname, "..", "lib", "reporte-gestion.js"), "utf8");
  // Cada consulta del reporte filtra las empresas de prueba.
  assert.ok((fuente.match(/sinPrueba\(/g) || []).length >= 9);
});
