"use client";

// «Agendar cita» del correo de la campaña. Al abrirse solo consulta: los antivirus de
// correo abren todos los enlaces apenas llega el mensaje. La solicitud se registra
// cuando la persona pulsa «Sí, quiero que me contacten» (lib/enlaces.js →
// solicitarCitaPublico); luego una encuestadora la llama para agendar.

import { use, useEffect, useState } from "react";
import { useTenant } from "../../../components/TenantProvider";

export default function SolicitarCita({ params }) {
  const { token } = use(params);
  const tenant = useTenant();
  const [r, setR] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    fetch(`/api/e/${token}/cita`, { cache: "no-store" })
      .then((res) => res.json())
      .then(setR)
      .catch(() => setR({ estado: "error" }));
  }, [token]);

  async function confirmar() {
    setEnviando(true);
    try {
      const res = await fetch(`/api/e/${token}/cita`, { method: "POST", cache: "no-store" });
      setR(await res.json());
    } catch {
      setR((x) => ({ ...x, error: "No pudimos registrar su solicitud. Revise su conexión y vuelva a intentarlo." }));
    } finally {
      setEnviando(false);
    }
  }

  const responderAhora = r?.encuesta && (
    <p style={{ marginBottom: 0, color: "#64748b", fontSize: 14 }}>
      Si prefiere responderla ahora por su cuenta, puede hacerlo en <a href={r.encuesta}>este enlace</a> (su avance se guarda).
    </p>
  );

  let contenido = <p style={{ margin: 0 }}>Un momento…</p>;
  if (r?.estado === "por_confirmar") {
    contenido = (
      <>
        <h2 style={{ margin: "0 0 12px" }}>Agendar la encuesta</h2>
        <p>
          ¿Desea que lo contactemos{r.empresa ? <> (<strong>{r.empresa}</strong>)</> : null} para agendar la encuesta en el día y la
          hora que le resulten convenientes?
        </p>
        <button className="btn btn-primary" onClick={confirmar} disabled={enviando} style={{ marginBottom: 16 }}>
          {enviando ? "Registrando…" : "Sí, quiero que me contacten"}
        </button>
        {r.error && <p style={{ color: "#b91c1c" }}>{r.error}</p>}
        {responderAhora}
      </>
    );
  } else if (r?.estado === "registrada") {
    contenido = (
      <>
        <h2 style={{ margin: "0 0 12px" }}>¡Muchas gracias por su tiempo!</h2>
        <p>
          Registramos su solicitud{r.empresa ? <> para <strong>{r.empresa}</strong></> : null}. Un agente se contactará con usted
          para agendar la encuesta en el día y la hora que le resulten convenientes.
        </p>
        {responderAhora}
      </>
    );
  } else if (r?.estado === "ya_respondio") {
    contenido = <p style={{ margin: 0 }}>Su empresa ya respondió la encuesta. ¡Muchas gracias por su participación!</p>;
  } else if (r) {
    contenido = (
      <p style={{ margin: 0 }}>
        {r.mensaje || "No pudimos cargar esta página. Revise que el enlace esté completo o vuelva a intentarlo en unos minutos."}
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
