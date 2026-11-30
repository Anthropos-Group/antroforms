import { NextResponse, after } from "next/server";
import { getPool } from "../../../lib/db";
import { esUUID, errorJson, leerJson, conErrores } from "../../../lib/http";
import { verifySessionToken, SESSION_COOKIE } from "../../../lib/auth";
import { estadoParaEncuestador, crearEnlace, revocarEnlace } from "../../../lib/enlaces";

export const dynamic = "force-dynamic";

// Enlace para que el encuestado llene la encuesta por su cuenta (lib/enlaces.js).
// Requiere sesión de encuestador o administrador (proxy.js).
const responder = (r) => {
  if (r.despues) after(r.despues);
  return NextResponse.json(r.body, { status: r.status });
};

export const GET = conErrores("GET /api/enlaces", async (request) => {
  const cliente = new URL(request.url).searchParams.get("cliente");
  if (!esUUID(cliente)) return errorJson("Cliente inválido");
  return responder(await estadoParaEncuestador(getPool(), cliente));
});

export const POST = conErrores("POST /api/enlaces", async (request) => {
  const body = await leerJson(request);
  if (!body) return errorJson("Cuerpo de la solicitud inválido");
  const esAdmin = Boolean(verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value));
  return responder(await crearEnlace(getPool(), body, { esAdmin }));
});

export const DELETE = conErrores("DELETE /api/enlaces", async (request) => {
  const cliente = new URL(request.url).searchParams.get("cliente");
  if (!esUUID(cliente)) return errorJson("Cliente inválido");
  return responder(await revocarEnlace(getPool(), cliente));
});
