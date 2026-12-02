import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/db";
import { conErrores, errorJson } from "../../../../lib/http";
import { configConsentimiento, listarRegistro } from "../../../../lib/consentimientos";

export const dynamic = "force-dynamic";

// Administradores: todos los consentimientos (firmados y pendientes) con la
// verificación del sello de integridad.
export const GET = conErrores("GET /api/consentimientos/registro", async () => {
  if (!configConsentimiento()) return errorJson("Este cliente no usa consentimiento firmado", 404);
  return NextResponse.json(await listarRegistro(getPool()), { headers: { "cache-control": "no-store" } });
});
