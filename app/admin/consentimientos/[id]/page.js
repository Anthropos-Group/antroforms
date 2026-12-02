import Link from "next/link";
import { notFound } from "next/navigation";
import { getPool } from "../../../../lib/db";
import { esUUID } from "../../../../lib/http";
import { configConsentimiento, constancia } from "../../../../lib/consentimientos";
import { formatFechaHoraEcuador } from "../../../../lib/fecha";
import BotonImprimir from "../../../../components/BotonImprimir";

export const dynamic = "force-dynamic";

// Constancia de consentimiento informado: toda la evidencia de una firma, lista para
// imprimir o guardar como PDF para el comité de ética.
function Fila({ titulo, children }) {
  return (
    <tr>
      <th>{titulo}</th>
      <td>{children}</td>
    </tr>
  );
}

export default async function ConstanciaPage({ params }) {
  const { id } = await params;
  if (!configConsentimiento() || !esUUID(id)) notFound();
  const c = await constancia(getPool(), id);
  if (!c || !c.firmado_en) notFound();
  const u = c.ubicacion || {};
  const v = c.verificacion;

  return (
    <div className="container constancia">
      <Link href="/admin/consentimientos" className="back-link no-imprimir">← Consentimientos</Link>
      <h1 className="page-title">Constancia de consentimiento informado</h1>
      <p className="page-subtitle">
        Código de verificación <strong>{c.codigo}</strong> · emitida el {formatFechaHoraEcuador(new Date())}
      </p>

      <div className={`nota-box ${v?.ok ? "integridad-ok" : v?.ok === false ? "integridad-error" : ""}`} style={{ borderStyle: "solid", marginBottom: 16 }}>
        {v?.ok
          ? `✓ Firma íntegra: sus datos coinciden con el sello de integridad n.º ${c.sello_n} y con la cadena de firmas (${c.cadena.total} en total).`
          : v?.ok === false
            ? `✕ ATENCIÓN: ${v.motivo}. Los datos de esta firma fueron modificados después de firmarse.`
            : "Firma anterior al sello de integridad: se conserva su evidencia, pero no tiene sello."}
      </div>

      <h2 className="constancia-h2">Firma</h2>
      <table className="comprobante-tabla">
        <tbody>
          <Fila titulo="Empresa">{c.empresa} ({c.codigo_empresa})</Fila>
          <Fila titulo="Decisión"><strong>{c.decision === "AUTORIZA" ? "Autorizo" : "No autorizo"}</strong></Fila>
          <Fila titulo="«He leído el documento»">{c.leido == null ? "No registrado (firma anterior)" : c.leido ? "Marcado ✓" : "No marcado"}</Fila>
          <Fila titulo="Nombre">{c.nombre}</Fila>
          <Fila titulo={c.tipo_documento === "PASAPORTE" ? "Pasaporte" : "Cédula"}>{c.documento}</Fila>
          <Fila titulo="Fecha y hora de la firma">{formatFechaHoraEcuador(c.firmado_en)} (hora de Ecuador) · {new Date(c.firmado_en).toISOString()}</Fila>
          <Fila titulo="Canal">{c.origen}</Fila>
          <Fila titulo="Encuestador">{c.encuestador || "—"}</Fila>
        </tbody>
      </table>

      <h2 className="constancia-h2">Recorrido</h2>
      <table className="comprobante-tabla">
        <tbody>
          <Fila titulo="Enlace generado">{formatFechaHoraEcuador(c.creado_en)}</Fila>
          <Fila titulo="Abierto por el encuestado">{c.abierto_en ? formatFechaHoraEcuador(c.abierto_en) : "—"}</Fila>
          <Fila titulo="Firmado">{formatFechaHoraEcuador(c.firmado_en)}</Fila>
        </tbody>
      </table>

      <h2 className="constancia-h2">Dispositivo y red</h2>
      <table className="comprobante-tabla">
        <tbody>
          <Fila titulo="Dirección IP">{c.ip || "—"}</Fila>
          <Fila titulo="Ubicación del dispositivo">
            {u.lat != null ? (
              <>
                {u.lat}, {u.lon} (±{u.precision_m ?? "?"} m) ·{" "}
                <a href={`https://www.openstreetmap.org/?mlat=${u.lat}&mlon=${u.lon}#map=16/${u.lat}/${u.lon}`} target="_blank" rel="noreferrer">ver en el mapa</a>
              </>
            ) : (
              `No compartida (${u.motivo || "sin datos"})`
            )}
          </Fila>
          <Fila titulo="Red (Cloudflare)">{Object.entries(c.red).map(([k, val]) => `${k}: ${val}`).join(" · ") || "—"}</Fila>
          <Fila titulo="Navegador">{c.user_agent || "—"}</Fila>
        </tbody>
      </table>

      <h2 className="constancia-h2">Documento firmado</h2>
      <p style={{ fontSize: 12.5, color: "#64748b" }}>
        Versión {c.texto_version} · huella SHA-256 del texto: <code style={{ wordBreak: "break-all" }}>{c.texto_huella}</code>
      </p>
      {c.texto_firmado ? (
        <div className="consentimiento-texto" style={{ maxHeight: "none" }}>{c.texto_firmado}</div>
      ) : (
        <p>Firma anterior a la copia íntegra del texto: se identifica por su versión y huella.</p>
      )}

      <h2 className="constancia-h2">Sello de integridad</h2>
      <table className="comprobante-tabla">
        <tbody>
          <Fila titulo="N.º en la cadena">{c.sello_n ?? "—"}</Fila>
          <Fila titulo="Sello (SHA-256)"><code style={{ wordBreak: "break-all" }}>{c.sello || "—"}</code></Fila>
          <Fila titulo="Sello anterior"><code style={{ wordBreak: "break-all" }}>{c.sello_anterior || (c.sello_n ? "INICIO de la cadena" : "—")}</code></Fila>
          <Fila titulo="Identificador">{c.id}</Fila>
        </tbody>
      </table>

      <BotonImprimir />
    </div>
  );
}
