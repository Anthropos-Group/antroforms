import ExcelJS from "exceljs";
import { getPool } from "../../../../lib/db";
import { conErrores } from "../../../../lib/http";
import { filasExportacion } from "../../../../lib/consentimientos";
import { tenant } from "../../../../lib/tenant";
import { hoyISOEcuador } from "../../../../lib/fecha";

export const dynamic = "force-dynamic";

// Registro de consentimientos firmados para el comité de ética (solo administradores):
// incluye la cédula completa, la IP, la ubicación y la huella del texto firmado.
export const GET = conErrores("GET /api/consentimientos/export", async () => {
  const filas = await filasExportacion(getPool());
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Consentimientos", { views: [{ state: "frozen", ySplit: 1 }] });
  const cols = [
    ["CODIGO_VERIFICACION", "codigo_verificacion", 14], ["FECHA_FIRMA", "firmado_en", 20], ["CODIGO_EMPRESA", "codigo_empresa", 22],
    ["EMPRESA", "empresa", 32], ["DECISION", "decision", 13], ["LEYO_DOCUMENTO", "leido", 10], ["NOMBRE", "nombre", 30], ["TIPO_DOCUMENTO", "tipo_documento", 13],
    ["DOCUMENTO", "documento", 15], ["ORIGEN", "origen", 24], ["ENCUESTADOR", "encuestador", 20], ["IP", "ip", 18],
    ["UBICACION_NAVEGADOR", "ubicacion", 30], ["RED_CLOUDFLARE", "red", 40], ["NAVEGADOR", "navegador", 50],
    ["VERSION_TEXTO", "texto_version", 10], ["HUELLA_TEXTO_SHA256", "texto_huella", 66],
    ["SELLO_INTEGRIDAD", "sello", 66], ["VERIFICACION", "verificacion", 30], ["ID", "id", 38],
  ];
  ws.columns = cols.map(([header, key, width]) => ({ header, key, width }));
  ws.getRow(1).font = { bold: true };
  ws.addRows(filas);
  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${tenant().id}_consentimientos_${hoyISOEcuador()}.xlsx"`,
      "cache-control": "no-store",
    },
  });
});
