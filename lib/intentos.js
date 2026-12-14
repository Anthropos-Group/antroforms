// Límite de intentos por empresa (tenant.limiteIntentos, p. ej. PUCE: 6). Cada gestión
// que registra una encuestadora (llamada, WhatsApp, correo, enlace) es un intento y
// queda en la base con fecha, hora, resultado y encuestadora; en Twenty, cada intento
// va además a su propio campo («Intento 1» … «Intento 6») con ese mismo detalle.
// Al llegar al máximo sin encuesta completa, la empresa pasa al estado del límite
// (sale de la lista de llamadas) y no se registran más intentos.
//
// No son intentos las encuestas que el propio encuestado envía por su enlace.
const { tenant } = require("./tenant");
const { formatFechaHoraEcuador } = require("./fecha");

function configLimite() {
  const c = tenant().limiteIntentos;
  return c && Number.isInteger(c.maximo) && c.maximo > 0 ? { campoTwenty: null, ...c } : null;
}

// ¿Esta gestión es un intento de la encuestadora? (no lo es la encuesta que envía el
// encuestado desde su enlace: idempotency_key «enlace-envio:…»).
function esIntento(idempotencyKey) {
  return !String(idempotencyKey || "").startsWith("enlace-envio:");
}

// Condición SQL equivalente (para contar intentos en la base).
const SQL_ES_INTENTO = `coalesce(idempotency_key, '') not like 'enlace-envio:%'`;

const ETIQUETAS = {
  completa: "Encuesta completa",
  rechazo: "Rechazo",
  cortada: "Cortada",
};
function etiquetaResultado(resultado, completada) {
  const r = resultado || (completada ? "completa" : "cortada");
  if (ETIQUETAS[r]) return ETIQUETAS[r];
  const t = r.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// «14/12/2026, 4:18 p. m. · No contesta · Ambar Arauz»
function textoIntento({ fecha, resultado, completada, encuestador }) {
  return [formatFechaHoraEcuador(fecha), etiquetaResultado(resultado, completada), encuestador].filter(Boolean).join(" · ");
}

// Campo de Twenty del intento N (null si no aplica).
function campoIntento(n, cfg = configLimite()) {
  if (!cfg?.campoTwenty || !Number.isInteger(n) || n < 1 || n > cfg.maximo) return null;
  return `${cfg.campoTwenty}${n}`;
}

// ¿Con este intento la empresa llega al límite? No si la encuesta quedó completa ni si
// el resultado ya la saca de la lista (rechazo, no interesado, fuera del universo…).
function alcanzaLimite(intentos, { completada, targetStatus }, cfg = configLimite()) {
  if (!cfg || completada || intentos < cfg.maximo) return false;
  const excluidos = (tenant().twenty.estadosExcluidos || []).map((s) => String(s).toUpperCase());
  return !(targetStatus && excluidos.includes(String(targetStatus).toUpperCase()));
}

module.exports = { configLimite, esIntento, SQL_ES_INTENTO, textoIntento, etiquetaResultado, campoIntento, alcanzaLimite };
