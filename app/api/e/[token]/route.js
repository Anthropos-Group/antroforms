import { NextResponse, after } from "next/server";
import { getPool } from "../../../../lib/db";
import { errorJson, leerJson, conErrores } from "../../../../lib/http";
import { leerPublico, guardarPublico, enviarPublico } from "../../../../lib/enlaces";

export const dynamic = "force-dynamic";

// Página pública del encuestado (sin sesión): el token del enlace es la llave.
// GET lee el cuestionario y su borrador · PUT guarda el avance · POST envía.
const responder = (r) => {
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
};

export const GET = conErrores("GET /api/e/[token]", async (_request, { params }) => {
  const { token } = await params;
  return responder(await leerPublico(getPool(), token));
});

export const PUT = conErrores("PUT /api/e/[token]", async (request, { params }) => {
  const { token } = await params;
  const body = await leerJson(request);
  if (!body) return errorJson("Cuerpo de la solicitud inválido");
  return responder(await guardarPublico(getPool(), token, body));
});

export const POST = conErrores("POST /api/e/[token]", async (request, { params }) => {
  const { token } = await params;
  const body = await leerJson(request);
  if (!body) return errorJson("Cuerpo de la solicitud inválido");
  return responder(await enviarPublico(getPool(), token, body));
});
