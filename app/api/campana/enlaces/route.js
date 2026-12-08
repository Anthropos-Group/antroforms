import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/db";
import { verifySessionToken, SESSION_COOKIE, safeEqual, adminSigueActivo } from "../../../../lib/auth";
import { errorJson, leerJson, conErrores } from "../../../../lib/http";
import { crearEnlacesCampana } from "../../../../lib/enlaces";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Enlaces de encuesta para una campaña masiva (lib/enlaces.js → crearEnlacesCampana):
// uno por empresa, sin registrar gestiones. Lo llama n8n (Authorization: Bearer
// <CRON_SECRET>) o un administrador con sesión.
//   POST { rucs: ["1790…001", …] } o { codigos: ["EMP-…", …] }
//   → { resumen: { nuevo, existente, completa, no_encontrada }, enlaces: [{ ruc, codigo, empresa, estado, url }] }
async function autorizado(request) {
  const secreto = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") || "";
  if (secreto && auth.startsWith("Bearer ") && safeEqual(auth.slice(7), secreto)) return true;
  const adminId = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!adminId) return false;
  try {
    return await adminSigueActivo(adminId, getPool);
  } catch {
    return false;
  }
}

export const POST = conErrores("POST /api/campana/enlaces", async (request) => {
  if (!(await autorizado(request))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const body = await leerJson(request);
  if (!body || (!Array.isArray(body.rucs) && !Array.isArray(body.codigos))) return errorJson("Envíe rucs o codigos (listas)");
  const r = await crearEnlacesCampana(getPool(), { rucs: body.rucs || [], codigos: body.codigos || [] });
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
});
