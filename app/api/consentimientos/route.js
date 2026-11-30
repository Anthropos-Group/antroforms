import { NextResponse } from "next/server";
import { getPool } from "../../../lib/db";
import { esUUID, errorJson, leerJson, conErrores } from "../../../lib/http";
import { estadoParaEncuestador, crearParaEncuestador } from "../../../lib/consentimientos";

export const dynamic = "force-dynamic";

// Encuestador: estado del consentimiento de una empresa y enlace para firmarlo.
export const GET = conErrores("GET /api/consentimientos", async (request) => {
  const cliente = new URL(request.url).searchParams.get("cliente");
  if (!esUUID(cliente)) return errorJson("Cliente inválido");
  const r = await estadoParaEncuestador(getPool(), cliente);
  return NextResponse.json(r.body, { status: r.status });
});

export const POST = conErrores("POST /api/consentimientos", async (request) => {
  const body = await leerJson(request);
  if (!body || !esUUID(body.cliente_twenty_id)) return errorJson("Cliente inválido");
  const r = await crearParaEncuestador(getPool(), body);
  return NextResponse.json(r.body, { status: r.status });
});
