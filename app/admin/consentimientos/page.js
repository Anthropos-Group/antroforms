import Link from "next/link";
import { notFound } from "next/navigation";
import { getPool } from "../../../lib/db";
import { configConsentimiento, listarRegistro } from "../../../lib/consentimientos";
import { formatFechaHoraEcuador } from "../../../lib/fecha";

export const dynamic = "force-dynamic";

// Registro de consentimientos informados: cada envío y cada firma, con la verificación
// del sello de integridad. Desde aquí se abre la constancia de cada firma.
function Verificacion({ v }) {
  if (!v) return <span className="badge">—</span>;
  if (v.ok == null) return <span className="badge" title={v.motivo}>sin sello</span>;
  return v.ok ? (
    <span className="badge badge-ok">✓ íntegra</span>
  ) : (
    <span className="badge badge-error" title={v.motivo}>✕ alterada</span>
  );
}

export default async function ConsentimientosPage() {
  if (!configConsentimiento()) notFound();
  const { integridad, filas } = await listarRegistro(getPool());
  const firmados = filas.filter((f) => f.firmado_en);
  const autorizados = firmados.filter((f) => f.estado === "Autorizó").length;

  return (
    <div className="container">
      <Link href="/admin/preguntas" className="back-link">← Panel admin</Link>
      <h1 className="page-title">Consentimientos informados</h1>
      <p className="page-subtitle">
        Cada firma guarda la fecha y hora, la decisión, la casilla «He leído», el nombre, la cédula (cifrada), la IP, el navegador,
        la ubicación (si la permitió) y el texto íntegro que leyó. Cada firma se sella con un código SHA-256 encadenado a la anterior:
        si alguien modifica cualquier dato en la base, la verificación lo marca.
      </p>

      <div className={`nota-box ${integridad.ok ? "integridad-ok" : "integridad-error"}`} style={{ borderStyle: "solid", marginBottom: 16 }}>
        <strong>{integridad.ok ? "✓ Registro íntegro" : `✕ ${integridad.rotas} firma(s) alterada(s)`}</strong>
        <span style={{ marginLeft: 8 }}>
          {firmados.length} firmas ({autorizados} autorizan, {firmados.length - autorizados} no autorizan) · {filas.length - firmados.length} enlaces sin firmar
        </span>
        <a className="btn" style={{ marginLeft: 12, fontSize: 13 }} href="/api/consentimientos/export">Descargar Excel</a>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        {filas.length === 0 ? (
          <div className="empty-state">Todavía no hay consentimientos.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Empresa</th>
                <th>Estado</th>
                <th>Firmante</th>
                <th>Fecha</th>
                <th>Encuestador</th>
                <th>Verificación</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td><code>{f.codigo}</code></td>
                  <td>
                    {f.empresa}
                    <div style={{ fontSize: 11.5, color: "#64748b" }}>{f.codigo_empresa} · {f.origen}</div>
                  </td>
                  <td>{f.estado}</td>
                  <td>
                    {f.nombre || "—"}
                    {f.documento && <div style={{ fontSize: 11.5, color: "#64748b" }}>{f.documento}</div>}
                  </td>
                  <td>{formatFechaHoraEcuador(f.firmado_en || f.creado_en)}</td>
                  <td>{f.encuestador || "—"}</td>
                  <td><Verificacion v={f.verificacion} /></td>
                  <td>{f.firmado_en && <Link href={`/admin/consentimientos/${f.id}`}>constancia →</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
