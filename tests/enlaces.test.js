// Enlace para que el encuestado llene la encuesta por su cuenta (lib/enlaces.js).
const test = require("node:test");
const assert = require("node:assert/strict");

process.env.ADMIN_SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || "secreto-de-prueba-para-enlaces-1234567890";
const { cifrar, descifrar, huella, porCodigo, porId, estadoDe, TOKEN } = require("../lib/enlaces");
const { tenant } = require("../lib/tenant");
const def = require("../tenants/puce.cuestionario");
const { prepararEnvio, preguntasFueraDeRuta } = require("../lib/encuesta-logica");

const preguntas = def.preguntas.map((p) => ({ ...p, id: `id-${p.codigo}` }));

test("el token se guarda cifrado (se puede volver a mostrar) y se busca por su huella", () => {
  const token = "abcdefghijklmnopqrstuvwxyzABCDEF";
  assert.ok(TOKEN.test(token));
  const c = cifrar(token);
  assert.notEqual(c, token);
  assert.equal(descifrar(c), token);
  assert.equal(huella(token), huella(token));
  assert.equal(huella(token).length, 64);
  assert.ok(!TOKEN.test("corto"));
  assert.ok(!TOKEN.test("../../etc/passwd-aaaaaaaaaaaaaaaaaaaa"));
});

test("el borrador se guarda por código de pregunta (sobrevive a una nueva versión)", () => {
  const porIds = { "id-LM01_01": { calificacion: 5 }, "id-ENC_CARGO": "Gerente", "id-CD_NOMBRE": "N/A", "id-x": 1 };
  const cods = porCodigo(preguntas, porIds);
  assert.deepEqual(cods, { LM01_01: { calificacion: 5 }, ENC_CARGO: "Gerente" });
  const otraVersion = def.preguntas.map((p) => ({ ...p, id: `v2-${p.codigo}` }));
  assert.deepEqual(porId(otraVersion, cods), { "v2-LM01_01": { calificacion: 5 }, "v2-ENC_CARGO": "Gerente" });
});

test("estados del enlace", () => {
  const futuro = new Date(Date.now() + 864e5).toISOString();
  assert.equal(estadoDe(null), "no_existe");
  assert.equal(estadoDe({ vence_en: futuro }), "activo");
  assert.equal(estadoDe({ vence_en: futuro, enviado_en: new Date() }), "enviado");
  assert.equal(estadoDe({ vence_en: futuro, revocado_en: new Date() }), "revocado");
  assert.equal(estadoDe({ vence_en: new Date(Date.now() - 1000).toISOString() }), "vencido");
});

test("PUCE: la encuesta por enlace entra con canal ENLACE y gestión RESPONDE, sin pantallas del encuestador", () => {
  const cfg = tenant("puce").enlaceAutoadministrado;
  assert.deepEqual(cfg.respuestasFijas, { CANAL: "ENLACE", GESTION: "RESPONDE" });
  assert.ok(tenant("puce").twenty.estadosCierre.enlace_enviado);
  const canal = preguntas.find((p) => p.codigo === "CANAL");
  assert.ok(canal.config.opciones.some((o) => o.valor === "ENLACE" && o.solo_si), "ENLACE existe pero el encuestador no lo ve");
  // Con GESTION = RESPONDE, otro contacto y cita quedan fuera de ruta.
  const fijas = { "id-CANAL": "ENLACE", "id-GESTION": "RESPONDE" };
  const fuera = preguntasFueraDeRuta(preguntas, fijas, {});
  for (const c of ["CD_NOMBRE", "CITA_FECHA"]) assert.ok(fuera.has(`id-${c}`), c);
  // El consentimiento tiene su texto para el encuestado.
  const ci1 = preguntas.find((p) => p.codigo === "CI1");
  assert.match(ci1.config.ayuda_encuestado, /voluntaria/);
  assert.ok(ci1.config.opciones.every((o) => o.etiqueta_encuestado));
  // «No acepto» por enlace termina como rechazo.
  const rechazo = prepararEnvio(preguntas, { ...fijas, "id-CI1": "NO" }, {});
  assert.equal(rechazo.valido, true);
  assert.equal(rechazo.rechazo, true);
});

test("los demás clientes no tienen enlace", () => {
  assert.equal(tenant("edimca").enlaceAutoadministrado, undefined);
  assert.equal(tenant("coop23dejulio").enlaceAutoadministrado, undefined);
});

test("nombre del encuestado propuesto con el representante legal (no con empresas)", () => {
  const { prellenarRespuestas } = require("../lib/encuesta-logica");
  const enc = preguntas.find((p) => p.codigo === "ENC_NOMBRE");
  assert.equal(enc.config.prellenar, "representante_legal");
  const r = (rep, prev = {}) => prellenarRespuestas(preguntas, { datos: { representante_legal: rep } }, prev)[enc.id];
  assert.equal(r("ROA ECHEVERRÍA JUAN PABLO"), "Roa Echeverría Juan Pablo");
  assert.equal(r("PRADO MARENCO DOLORES DEL CARMEN"), "Prado Marenco Dolores del Carmen");
  assert.equal(r("LF MANAGER SERVICE LF-MANAGER S.A."), undefined);
  assert.equal(r("INVERSIONES XYZ CIA. LTDA."), undefined);
  assert.equal(r("ROA JUAN", { [enc.id]: "Ana Pérez" }), "Ana Pérez", "no pisa lo escrito");
});

test("consentimiento firmado: cédula ecuatoriana válida, pasaporte y datos obligatorios", () => {
  const { cedulaValida, documentoValido, datosFirma } = require("../lib/consentimientos");
  assert.equal(cedulaValida("1710034065"), true);
  assert.equal(cedulaValida("1710034066"), false, "dígito verificador");
  assert.equal(cedulaValida("2510034065"), false, "provincia inexistente");
  assert.equal(cedulaValida("171003406"), false);
  assert.equal(documentoValido("PASAPORTE", "AB123456"), true);
  const meta = { ip: "1.2.3.4", userAgent: "Prueba", red: { "cf-ipcountry": "EC" } };
  assert.match(datosFirma({ nombre: "Ana", documento: "1710034065", decision: "AUTORIZA" }, meta).error, /nombre/);
  assert.match(datosFirma({ nombre: "Ana Pérez", documento: "1710034066", decision: "AUTORIZA" }, meta).error, /cédula/);
  assert.match(datosFirma({ nombre: "Ana Pérez", documento: "1710034065" }, meta).error, /autoriza/);
  // «Autorizo» exige la casilla «He leído el documento»; «No autorizo» no.
  assert.match(datosFirma({ nombre: "Ana Pérez", documento: "1710034065", decision: "AUTORIZA" }, meta).error, /leyó/);
  const ok = datosFirma({ nombre: "  Ana   Pérez ", documento: "171-003-4065", decision: "AUTORIZA", leido: true, ubicacion: { lat: -0.18, lon: -78.47, precision: 30 } }, meta);
  assert.equal(ok.nombre, "Ana Pérez");
  assert.equal(ok.numero, "1710034065");
  assert.deepEqual(ok.ubicacion, { lat: -0.18, lon: -78.47, precision_m: 30 });
  assert.equal(ok.ip, "1.2.3.4");
  assert.equal(ok.leido, true);
  const sinUbic = datosFirma({ nombre: "Ana Pérez", documento: "1710034065", decision: "NO_AUTORIZA", ubicacion: { motivo: "no permitida" } }, meta);
  assert.deepEqual(sinUbic.ubicacion, { permitida: false, motivo: "no permitida" });
});

test("PUCE: consentimiento con la declaratoria oficial, ligado a CI1 y a un campo de Twenty", () => {
  const c = tenant("puce").consentimientoFirmado;
  assert.equal(c.pregunta, "CI1");
  // La encuesta se bloquea hasta la firma (pantalla y servidor).
  assert.equal(c.bloquearEncuesta, true);
  assert.match(c.texto, /Yo, declaro que he leído o se me ha leído este documento de consentimiento informado/);
  assert.match(c.texto, /Se me entregará una copia de este documento una vez firmado por las partes\./);
  assert.ok(tenant("puce").esquemaTwenty.some((f) => f.name === c.campoTwenty));
  assert.equal(tenant("edimca").consentimientoFirmado, undefined);
  assert.equal(tenant("coop23dejulio").consentimientoFirmado, undefined);
});
