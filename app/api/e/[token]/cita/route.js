import { NextResponse, after } from "next/server";
import { getPool } from "../../../../../lib/db";
import { conErrores } from "../../../../../lib/http";
import { solicitarCitaPublico } from "../../../../../lib/enlaces";

export const dynamic = "force-dynamic";

// «Agendar cita» desde el correo de la campaña (pública; el token es la llave).
// Solo POST: la página /cita/<token> lo llama al abrirse, así los antivirus de correo
// que revisan los enlaces (GET) no registran solicitudes falsas.
export const POST = conErrores("POST /api/e/[token]/cita", async (_request, { params }) => {
  const { token } = await params;
  const r = await solicitarCitaPublico(getPool(), token);
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
});
