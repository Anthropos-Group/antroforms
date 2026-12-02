const test = require("node:test");
const assert = require("node:assert/strict");
const { celularEcuador, correoValido } = require("../lib/envios");
const { tenant } = require("../lib/tenant");

test("envíos oficiales: normaliza celulares de Ecuador y valida correos", () => {
  assert.equal(celularEcuador("0991234567"), "593991234567");
  assert.equal(celularEcuador("+593 99 123 4567"), "593991234567");
  assert.equal(celularEcuador("991234567"), "593991234567");
  assert.equal(celularEcuador("022404419"), null); // fijo: no tiene WhatsApp
  assert.equal(celularEcuador("12345"), null);
  assert.equal(correoValido(" Gerente@Empresa.com.ec "), "gerente@empresa.com.ec");
  assert.equal(correoValido("sin-arroba"), null);
  assert.equal(correoValido("a@b"), null);
});

test("PUCE: envíos por WhatsApp/correo de Strattos; los demás clientes no cambian", () => {
  const e = tenant("puce").enviosOficiales;
  assert.deepEqual(e.whatsapp.plantillas.encuesta.parametros, ["nombre", "enlace"]);
  assert.ok(e.whatsapp.plantillas.consentimiento.nombre);
  assert.match(e.correo.remitente, /info@aiagentrevenue\.online/);
  assert.equal(tenant("edimca").enviosOficiales, undefined);
  assert.equal(tenant("coop23dejulio").enviosOficiales, undefined);
});
