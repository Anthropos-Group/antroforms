import { NextResponse, after } from "next/server";
import { getPool } from "../../../lib/db";
import { obtenerReporte, obtenerResumen, leerFiltros } from "../../../lib/reportes";
import { errorJson, leerJson, conErrores } from "../../../lib/http";
import { verifySessionToken, SESSION_COOKIE } from "../../../lib/auth";
import { registrarEncuesta } from "../../../lib/registrar-encuesta";

export const dynamic = "force-dynamic";

// Tope de filas que se mandan al navegador; los KPIs se calculan en SQL sobre
// el universo completo, así que no se distorsionan si se supera el tope.
const LIMITE_LISTADO = 1000;

export const GET = conErrores("GET /api/encuestas", async (request) => {
  const { searchParams } = new URL(request.url);
  const filtros = leerFiltros(searchParams);
  const pool = getPool();

  const [reporte, resumen] = await Promise.all([
    obtenerReporte(pool, { ...filtros, limit: LIMITE_LISTADO }),
    obtenerResumen(pool, filtros),
  ]);
  if (!reporte) {
    return NextResponse.json({ preguntas: [], encuestas: [], resumen: null });
  }

  return NextResponse.json({
    preguntas: reporte.cuestionario.preguntas.map((p) => ({
      id: p.id,
      orden: p.orden,
      numero_reporte: p.numero_reporte ?? p.orden,
      texto: p.texto,
      tipo: p.tipo,
      requiere_justificacion: p.requiere_justificacion,
    })),
    encuestas: reporte.encuestas,
    resumen,
    limite: LIMITE_LISTADO,
    truncado: resumen.total > reporte.encuestas.length,
  });
});

export const POST = conErrores("POST /api/encuestas", async (request) => {
  const body = await leerJson(request);
  if (!body) return errorJson("Cuerpo de la solicitud inválido");
  const esAdmin = Boolean(verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value));
  const resultado = await registrarEncuesta(getPool(), body, { esAdmin });
  if (resultado.despues) after(resultado.despues);
  return NextResponse.json(resultado.body, { status: resultado.status });
});
