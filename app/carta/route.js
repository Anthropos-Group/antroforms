import fs from "node:fs/promises";
import path from "node:path";
import { tenant } from "../../lib/tenant";

export const dynamic = "force-dynamic";

// Carta de presentación del cliente (tenant.cartaPresentacion, p. ej. la del Decanato
// FEGE-PUCE): el PDF tal cual, para verlo en el navegador o adjuntarlo en los correos
// (lib/envios.js). Pública: es un documento institucional dirigido a las empresas. En
// los clientes sin carta, 404.
export async function GET() {
  const carta = tenant().cartaPresentacion;
  if (!carta?.archivo) return new Response("No encontrado", { status: 404 });
  const archivo = path.join(process.cwd(), "tenants", path.normalize(carta.archivo).replace(/^(\.\.(\/|\\|$))+/, ""));
  let pdf;
  try {
    pdf = await fs.readFile(archivo);
  } catch {
    return new Response("No encontrado", { status: 404 });
  }
  return new Response(pdf, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${String(carta.nombre || "carta.pdf").replace(/[^\w .()-]/g, "")}"`,
      "cache-control": "public, max-age=3600",
      "x-robots-tag": "noindex",
    },
  });
}
