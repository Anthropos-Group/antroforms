import { NextResponse, after } from "next/server";
import { getPool } from "../../../../lib/db";
import { errorJson, leerJson, conErrores } from "../../../../lib/http";
import { leerPublico, firmarPublico } from "../../../../lib/consentimientos";
import { metaSolicitud } from "../../../../lib/meta-solicitud";

export const dynamic = "force-dynamic";

// Página pública de firma del consentimiento (/c/<token>): el token es la llave.
const responder = (r) => {
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
};

export const GET = conErrores("GET /api/c/[token]", async (_request, { params }) => {
  const { token } = await params;
  return responder(await leerPublico(getPool(), token));
});

export const POST = conErrores("POST /api/c/[token]", async (request, { params }) => {
  const { token } = await params;
  const body = await leerJson(request);
  if (!body) return errorJson("Cuerpo de la solicitud inválido");
  return responder(await firmarPublico(getPool(), token, body, metaSolicitud(request)));
});
