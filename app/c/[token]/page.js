"use client";

// Firma del consentimiento informado por enlace (lib/consentimientos.js): el
// encuestador la envía desde la pregunta de consentimiento; el encuestado lee el
// texto, escribe su nombre y cédula y elige «Autorizo» o «No autorizo».

import { use, useEffect, useState } from "react";
import FirmaConsentimiento, { Comprobante } from "../../../components/FirmaConsentimiento";
import { useTenant } from "../../../components/TenantProvider";

export default function FirmarConsentimiento({ params }) {
  const { token } = use(params);
  const tenant = useTenant();
  const [datos, setDatos] = useState(null);
  const [comprobante, setComprobante] = useState(null);

  useEffect(() => {
    fetch(`/api/c/${token}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(setDatos)
      .catch(() => setDatos({ estado: "error", mensaje: "No se pudo cargar. Revise su conexión y vuelva a abrir el enlace." }));
  }, [token]);

  return (
    <div className="container" style={{ maxWidth: 760 }}>
      <div className="no-imprimir" style={{ display: "flex", alignItems: "center", gap: 12, margin: "8px 0 20px" }}>
        <div style={{ width: 36, height: 36, borderRadius: 8, background: "var(--color-primary, #4f46e5)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700 }}>
          {tenant.marca?.inicial}
        </div>
        <div style={{ fontSize: 13, color: "#64748b" }}>{tenant.marca?.subtitulo}</div>
      </div>
      <div className="card pad">
        {!datos && "Cargando…"}
        {datos && datos.estado !== "activo" && !comprobante && <p style={{ margin: 0 }}>{datos.mensaje}</p>}
        {datos?.estado === "activo" && !comprobante && (
          <FirmaConsentimiento titulo={datos.titulo} texto={datos.texto} empresa={datos.empresa} endpoint={`/api/c/${token}`} alFirmar={setComprobante} />
        )}
        {comprobante && <Comprobante comprobante={comprobante} titulo={datos?.titulo} />}
      </div>
    </div>
  );
}
