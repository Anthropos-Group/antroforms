// PUCE: máximo 6 intentos por empresa, cada uno con fecha y hora (lib/intentos.js).
process.env.TENANT = "puce";
delete process.env.TWENTY_API_URL;
delete process.env.TWENTY_API_KEY;
const test = require("node:test");
const assert = require("node:assert/strict");
const { tenant } = require("../lib/tenant");
const { esIntento, textoIntento, campoIntento, alcanzaLimite, configLimite } = require("../lib/intentos");
const { registrarEncuesta } = require("../lib/registrar-encuesta");

const EMPRESA = "11111111-1111-4111-8111-111111111111";
const ENCUESTADORA = "22222222-2222-4222-8222-222222222222";
const preguntas = require("../tenants/puce.cuestionario").preguntas.map((p, i) => ({ ...p, id: `p${i}`, orden: i + 1 }));

// Base simulada: guarda las gestiones y el estado de la empresa.
function baseFalsa() {
  const db = { encuestas: [], status: "PENDIENTE" };
  const query = async (sql, params = []) => {
    if (/from encuestas where idempotency_key = \$1/.test(sql)) return { rows: db.encuestas.filter((e) => e.idempotency_key === params[0]) };
    if (/from cuestionarios where activo/.test(sql)) return { rows: [{ id: "cu1" }] };
    if (/from preguntas where cuestionario_id/.test(sql)) return { rows: preguntas };
    if (/select id from encuestadores where id/.test(sql)) return { rows: [{ id: ENCUESTADORA }] };
    if (/select nombre from encuestadores/.test(sql)) return { rows: [{ nombre: "Ambar" }] };
    if (/select \* from clientes_cache where id_twenty/.test(sql)) return { rows: [{ id_twenty: EMPRESA, codigo_cliente: "EMP-1", pdv: "GRANDE", status: db.status, datos: {} }] };
    if (/^\s*(begin|rollback|commit)/.test(sql) || /set local statement_timeout|pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/where e.completada = true/.test(sql)) return { rows: [] };
    if (/created_at > now\(\) - interval '5 minutes'/.test(sql)) return { rows: [] };
    if (/select count\(\*\)::int as n from encuestas/.test(sql)) {
      const intentos = db.encuestas.filter((e) => !/not like 'enlace-envio:%'/.test(sql) || !String(e.idempotency_key || "").startsWith("enlace-envio:"));
      return { rows: [{ n: intentos.length }] };
    }
    if (/insert into encuestas/.test(sql)) {
      const e = { id: `g${db.encuestas.length + 1}`, idempotency_key: params[5], resultado: params[6], completada: params[4] };
      db.encuestas.push(e);
      return { rows: [{ id: e.id }] };
    }
    if (/insert into respuestas/.test(sql)) return { rows: [] };
    if (/update clientes_cache set status/.test(sql)) {
      db.status = params[0];
      return { rows: [] };
    }
    throw new Error(`consulta inesperada: ${sql.slice(0, 120)}`);
  };
  db.pool = { query, connect: async () => ({ query, release() {} }) };
  return db;
}

const llamada = (n, extra = {}) => ({
  cuestionario_id: "cu1",
  cliente_twenty_id: EMPRESA,
  encuestador_id: ENCUESTADORA,
  respuestas: [],
  cierre: "no_contesta",
  idempotency_key: `llamada-${n}`,
  ...extra,
});

test("PUCE: 6 intentos como máximo; al 6.º la empresa pasa a «Límite de 6 intentos» y el 7.º se rechaza", async () => {
  const db = baseFalsa();
  for (let n = 1; n <= 5; n++) {
    const r = await registrarEncuesta(db.pool, llamada(n));
    assert.equal(r.status, 201, `intento ${n}`);
    assert.equal(r.body.intento, n);
    assert.equal(db.status, "NO_CONTESTA");
  }
  const sexto = await registrarEncuesta(db.pool, llamada(6));
  assert.equal(sexto.status, 201);
  assert.equal(sexto.body.intento, 6);
  assert.equal(db.status, "LIMITE_INTENTOS", "sale de la lista de llamadas");
  const septimo = await registrarEncuesta(db.pool, llamada(7));
  assert.equal(septimo.status, 409);
  assert.equal(septimo.body.code, "LIMITE_INTENTOS");
  assert.equal(db.encuestas.length, 6, "no se guardó un 7.º intento");
});

test("PUCE: la encuesta que envía el encuestado por su enlace no es un intento y siempre se recibe", () => {
  assert.equal(esIntento("enlace-envio:abc"), false);
  assert.equal(esIntento("enlace-crear:abc"), true, "el enlace que envía la encuestadora sí es un intento");
  assert.equal(esIntento(null), true);
});

test("PUCE: el 6.º intento no pisa una encuesta completa ni un resultado que ya saca de la lista", () => {
  assert.equal(alcanzaLimite(6, { completada: true, targetStatus: "COMPLETA" }), false);
  assert.equal(alcanzaLimite(6, { completada: false, targetStatus: "NO_INTERESADO" }), false);
  assert.equal(alcanzaLimite(6, { completada: false, targetStatus: "CITA" }), true);
  assert.equal(alcanzaLimite(5, { completada: false, targetStatus: "NO_CONTESTA" }), false);
});

test("PUCE: cada intento con fecha, hora, resultado y encuestadora en su campo de Twenty", () => {
  const t = tenant("puce");
  assert.deepEqual(configLimite(), { maximo: 6, estado: "LIMITE_INTENTOS", campoTwenty: "intento" });
  assert.equal(campoIntento(1), "intento1");
  assert.equal(campoIntento(6), "intento6");
  assert.equal(campoIntento(7), null);
  for (let n = 1; n <= 6; n++) assert.ok(t.esquemaTwenty.some((c) => c.name === `intento${n}`), `campo intento${n}`);
  const texto = textoIntento({ fecha: new Date("2026-12-14T21:18:00Z"), resultado: "no_contesta", encuestador: "Ambar Arauz" });
  assert.match(texto, /14\/12\/2026.*4:18.*· No contesta · Ambar Arauz/);
  assert.ok(t.twenty.estadosExcluidos.includes("LIMITE_INTENTOS"));
  for (const otro of ["edimca", "coop23dejulio"]) assert.ok(!tenant(otro).limiteIntentos, `${otro} sin límite`);
});
