// Datos de la solicitud que sirven de evidencia (consentimiento firmado): IP real del
// visitante (detrás de Cloudflare Tunnel llega en cf-connecting-ip), navegador y los
// datos de red que agrega Cloudflare (país y, si está activado, ciudad y región).
function metaSolicitud(request) {
  const h = request.headers;
  const ip = h.get("cf-connecting-ip") || (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "";
  const red = {};
  for (const [k, v] of h.entries()) {
    if (/^cf-(ip|region|timezone|postal|metro|ray$)/.test(k)) red[k] = String(v).slice(0, 120);
  }
  return { ip, userAgent: h.get("user-agent") || "", red };
}

module.exports = { metaSolicitud };
