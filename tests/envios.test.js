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
  assert.deepEqual(e.whatsapp.plantillas.consentimiento, { nombre: "consentimiento_puce", parametros: [], boton: "token" });
  assert.match(e.correo.remitente, /info@aiagentrevenue\.online/);
  assert.equal(tenant("edimca").enviosOficiales, undefined);
  assert.equal(tenant("coop23dejulio").enviosOficiales, undefined);
});

test("contactos para confirmar: celulares y correos registrados, sin repetidos", () => {
  const { opcionesWhatsApp, opcionesCorreo, celularesEn } = require("../lib/contactos-envio");
  const cliente = {
    telefono1: "0991234567",
    datos: { whatsapp: "+593 98 765 4321", telefono2: "022404419", telefono3: "0991234567 / 0977777777 · 0987654321 (WhatsApp anterior)", correo: "info@empresa.ec; ventas@empresa.ec", correo2: "gerente@empresa.ec" },
  };
  assert.deepEqual(opcionesWhatsApp(cliente), [
    { etiqueta: "WhatsApp confirmado", valor: "0987654321" },
    { etiqueta: "Teléfono 1", valor: "0991234567" },
    { etiqueta: "Otros teléfonos", valor: "0977777777" },
  ]);
  assert.deepEqual(opcionesCorreo(cliente).map((o) => o.valor), ["gerente@empresa.ec", "info@empresa.ec", "ventas@empresa.ec"]);
  assert.deepEqual(celularesEn("fijo 022404419"), []);
  assert.deepEqual(opcionesWhatsApp({ datos: {} }), []);
});

test("carta por WhatsApp solo con plantilla que lleva el PDF (encabezado documento)", () => {
  const { tiposWhatsApp } = require("../lib/tenant");
  const e = tenant("puce").enviosOficiales;
  assert.deepEqual(e.whatsapp.plantillas.carta, { nombre: "carta_decanato_puce", parametros: ["nombre"], documento: "carta" });
  assert.deepEqual(e.whatsapp.plantillas.encuesta_carta, { nombre: "carta_encuesta_puce", parametros: ["nombre", "enlace"], documento: "carta" });
  assert.deepEqual(tiposWhatsApp(e), ["encuesta", "consentimiento", "carta", "encuesta_carta"]);
  // Sin `documento` la carta no sale por WhatsApp (iría sin el PDF).
  assert.deepEqual(tiposWhatsApp({ whatsapp: { plantillas: { encuesta: "x", carta: { nombre: "y" } } } }), ["encuesta"]);
  assert.deepEqual(tiposWhatsApp(undefined), []);
});
