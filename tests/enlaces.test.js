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
