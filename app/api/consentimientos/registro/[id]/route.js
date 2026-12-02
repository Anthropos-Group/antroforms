import { NextResponse } from "next/server";
import { getPool } from "../../../../../lib/db";
import { conErrores, errorJson, esUUID } from "../../../../../lib/http";
import { configConsentimiento, constancia } from "../../../../../lib/consentimientos";

export const dynamic = "force-dynamic";

// Administradores: constancia completa de un consentimiento (evidencia + verificación).
export const GET = conErrores("GET /api/consentimientos/registro/[id]", async (_request, { params }) => {
  if (!configConsentimiento()) return errorJson("Este cliente no usa consentimiento firmado", 404);
  const { id } = await params;
  if (!esUUID(id)) return errorJson("Identificador inválido");
  const c = await constancia(getPool(), id);
  if (!c) return errorJson("No existe", 404);
  return NextResponse.json(c, { headers: { "cache-control": "no-store" } });
});
