import { NextResponse, after } from "next/server";
import { getPool } from "../../../../../lib/db";
import { conErrores } from "../../../../../lib/http";
import { infoCitaPublico, solicitarCitaPublico } from "../../../../../lib/enlaces";

export const dynamic = "force-dynamic";

// «Agendar cita» desde el correo de la campaña (pública; el token es la llave).
// GET solo consulta (lo que hace la página al abrirse, y los antivirus de correo que
// abren los enlaces): no registra nada. POST registra la solicitud: lo llama la página
// cuando la persona pulsa «Sí, quiero que me contacten».
const responder = (r) => {
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
};

export const GET = conErrores("GET /api/e/[token]/cita", async (_request, { params }) => {
  const { token } = await params;
  return responder(await infoCitaPublico(getPool(), token));
});

export const POST = conErrores("POST /api/e/[token]/cita", async (_request, { params }) => {
  const { token } = await params;
  return responder(await solicitarCitaPublico(getPool(), token));
});
