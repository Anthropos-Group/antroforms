import { NextResponse, after } from "next/server";
import { getPool } from "../../../../../lib/db";
import { errorJson, leerJson, conErrores } from "../../../../../lib/http";
import { firmarConsentimientoPublico } from "../../../../../lib/enlaces";
import { metaSolicitud } from "../../../../../lib/meta-solicitud";

export const dynamic = "force-dynamic";

// Consentimiento firmado dentro de la encuesta por enlace (pública; el token es la llave).
export const POST = conErrores("POST /api/e/[token]/consentimiento", async (request, { params }) => {
  const { token } = await params;
  const body = await leerJson(request);
  if (!body) return errorJson("Cuerpo de la solicitud inválido");
  const r = await firmarConsentimientoPublico(getPool(), token, body, metaSolicitud(request));
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
});
