"use client";

// «Agendar cita» del correo de la campaña: registra la solicitud (POST, ver
// lib/enlaces.js → solicitarCitaPublico) y agradece. Una encuestadora llama después
// para agendar; si prefiere, puede responder la encuesta ahora con su enlace.

import { use, useEffect, useState } from "react";
import { useTenant } from "../../../components/TenantProvider";

export default function SolicitarCita({ params }) {
  const { token } = use(params);
  const tenant = useTenant();
  const [r, setR] = useState(null);

  useEffect(() => {
    fetch(`/api/e/${token}/cita`, { method: "POST", cache: "no-store" })
      .then((res) => res.json())
      .then(setR)
      .catch(() => setR({ estado: "error" }));
  }, [token]);

  let contenido = <p style={{ margin: 0 }}>Un momento…</p>;
  if (r?.estado === "registrada") {
    contenido = (
      <>
        <h2 style={{ margin: "0 0 12px" }}>¡Muchas gracias por su tiempo!</h2>
        <p>
          Registramos su solicitud{r.empresa ? <> para <strong>{r.empresa}</strong></> : null}. Un agente se contactará con usted
          para agendar la encuesta en el día y la hora que le resulten convenientes.
        </p>
        {r.encuesta && (
          <p style={{ marginBottom: 0, color: "#64748b", fontSize: 14 }}>
            Si prefiere responderla ahora por su cuenta, puede hacerlo en <a href={r.encuesta}>este enlace</a> (su avance se guarda).
          </p>
        )}
      </>
    );
  } else if (r?.estado === "ya_respondio") {
    contenido = <p style={{ margin: 0 }}>Su empresa ya respondió la encuesta. ¡Muchas gracias por su participación!</p>;
  } else if (r) {
    contenido = (
      <p style={{ margin: 0 }}>
        {r.mensaje || "No pudimos registrar su solicitud. Revise que el enlace esté completo o vuelva a intentarlo en unos minutos."}
      </p>
    );
  }

  return (
    <div className="container" style={{ maxWidth: 640 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "8px 0 20px" }}>
        <div style={{ width: 36, height: 36, borderRadius: 8, background: "var(--color-primary, #4f46e5)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700 }}>
          {tenant.marca?.inicial}
        </div>
        <div style={{ fontSize: 13, color: "#64748b" }}>{tenant.marca?.subtitulo}</div>
      </div>
      <div className="card pad">{contenido}</div>
    </div>
  );
}
