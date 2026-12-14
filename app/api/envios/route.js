import { NextResponse, after } from "next/server";
import { getPool } from "../../../lib/db";
import { esUUID, errorJson, leerJson, conErrores } from "../../../lib/http";
import { enviarEnlace, enviosDeEmpresa, configEnvios } from "../../../lib/envios";

export const dynamic = "force-dynamic";

// Envío del enlace (encuesta o consentimiento) por el WhatsApp o el correo oficiales
// de la empresa (lib/envios.js). Requiere sesión de encuestador o administrador (proxy.js).
function origenDe(request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") || "https";
  return host ? `${proto}://${host}` : new URL(request.url).origin;
}

export const GET = conErrores("GET /api/envios", async (request) => {
  if (!configEnvios()) return errorJson("Este cliente no usa envíos oficiales", 404);
  const cliente = new URL(request.url).searchParams.get("cliente");
  if (!esUUID(cliente)) return errorJson("Cliente inválido");
  return NextResponse.json({ envios: await enviosDeEmpresa(getPool(), cliente) });
});

export const POST = conErrores("POST /api/envios", async (request) => {
  const body = await leerJson(request);
  if (!body || !esUUID(body.cliente_twenty_id) || !esUUID(body.encuestador_id)) return errorJson("Faltan datos del envío");
  const r = await enviarEnlace(getPool(), body, { origen: origenDe(request) });
  // Cambio de estado hacia Twenty (p. ej. «Carta enviada»), después de responder.
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status });
});
