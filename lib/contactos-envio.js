// Contactos de una empresa para enviarle enlaces (WhatsApp y correo). Lo usan la
// pantalla del encuestador (lista para confirmar con el encuestado) y el servidor
// (lib/envios.js). Sin dependencias: corre en el navegador y en Node.

// Celular de Ecuador → 5939XXXXXXXX (formato de la API de WhatsApp). Acepta
// 09…, +593 9…, 593 9…, 9…, con espacios o guiones.
function celularEcuador(valor) {
  const d = String(valor || "").replace(/\D/g, "");
  if (/^09\d{8}$/.test(d)) return `593${d.slice(1)}`;
  if (/^5939\d{8}$/.test(d)) return d;
  if (/^9\d{8}$/.test(d)) return `593${d}`;
  return null;
}

// 5939XXXXXXXX → 09XXXXXXXX (como se guarda y se muestra).
const celularLocal = (e164) => (e164 ? `0${e164.slice(3)}` : "");

function correoValido(valor) {
  const c = String(valor || "").trim().toLowerCase();
  return /^[^\s@<>(),;:"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(c) && c.length <= 254 ? c : null;
}

// Todos los celulares que aparezcan en un texto (p. ej. «Otros teléfonos»).
function celularesEn(texto) {
  return (String(texto || "").match(/(?:\+?593[\s-]?|0)?9[\d\s-]{8,11}/g) || []).map(celularEcuador).filter(Boolean);
}

// Opciones de WhatsApp: [{ etiqueta, valor (09…) }], sin repetidos, el confirmado primero.
function opcionesWhatsApp(cliente) {
  const d = cliente?.datos || {};
  const fuentes = [
    ["WhatsApp confirmado", [d.whatsapp]],
    ["Teléfono 1", [cliente?.telefono1]],
    ["Teléfono 2", [d.telefono2]],
    ["Otros teléfonos", celularesEn(d.telefono3)],
  ];
  const vistos = new Set();
  const out = [];
  for (const [etiqueta, valores] of fuentes) {
    for (const v of valores) {
      const e = celularEcuador(v);
      if (!e || vistos.has(e)) continue;
      vistos.add(e);
      out.push({ etiqueta, valor: celularLocal(e) });
    }
  }
  return out;
}

function opcionesCorreo(cliente) {
  const d = cliente?.datos || {};
  const vistos = new Set();
  const out = [];
  for (const [etiqueta, v] of [["Correo confirmado", d.correo2], ["Correo de la empresa", d.correo]]) {
    for (const parte of String(v || "").split(/[\s,;]+/)) {
      const c = correoValido(parte);
      if (!c || vistos.has(c)) continue;
      vistos.add(c);
      out.push({ etiqueta, valor: c });
    }
  }
  return out;
}

module.exports = { celularEcuador, celularLocal, correoValido, celularesEn, opcionesWhatsApp, opcionesCorreo };
