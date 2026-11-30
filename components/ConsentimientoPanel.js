"use client";

// Panel del encuestador en la pregunta de consentimiento (clientes con
// consentimientoFirmado): envía al encuestado el enlace para firmar con su cédula y
// muestra si ya firmó. Con la firma «Autorizo», la pregunta se puede marcar «Sí».

import { useCallback, useEffect, useState } from "react";

function whatsappDe(telefono) {
  const d = String(telefono || "").replace(/\D/g, "");
  if (/^09\d{8}$/.test(d)) return `593${d.slice(1)}`;
  if (/^5939\d{8}$/.test(d)) return d;
  return "";
}

export default function ConsentimientoPanel({ cliente, encuestadorId, valorActual, alUsarFirma }) {
  const [estado, setEstado] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [copiado, setCopiado] = useState(false);
  const clienteId = cliente?.id_twenty;

  const actualizar = useCallback(() => {
    if (!clienteId) return;
    fetch(`/api/consentimientos?cliente=${clienteId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setEstado(d))
      .catch(() => {});
  }, [clienteId]);

  useEffect(() => {
    setEstado(null);
    actualizar();
  }, [actualizar]);

  // Mientras espera la firma, revisa cada 15 s.
  useEffect(() => {
    if (!estado?.pendiente || estado?.firmado) return;
    const t = setInterval(actualizar, 15000);
    return () => clearInterval(t);
  }, [estado, actualizar]);

  async function generar() {
    setCargando(true);
    setError("");
    try {
      const res = await fetch("/api/consentimientos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cliente_twenty_id: clienteId, encuestador_id: encuestadorId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Error ${res.status}`);
      setEstado((e) => ({ ...(e || {}), pendiente: d.pendiente }));
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }

  const firmado = estado?.firmado;
  const pendiente = estado?.pendiente;
  const url = pendiente?.ruta ? `${window.location.origin}${pendiente.ruta}` : "";
  const mensaje = `Para participar en el estudio de la PUCE, le pedimos registrar su consentimiento informado (nombre y cédula) en este enlace: ${url} · ¡Gracias!`;
  const wa = whatsappDe(cliente?.datos?.whatsapp) || whatsappDe(cliente?.telefono1);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(mensaje);
    } catch {
      window.prompt("Copie el mensaje:", mensaje);
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  return (
    <div className="nota-box" style={{ marginBottom: 14, borderStyle: "solid" }}>
      <span className="nota-label">Consentimiento firmado (con cédula)</span>
      {firmado ? (
        <div>
          <div style={{ fontWeight: 600, color: firmado.decision === "AUTORIZA" ? "#047857" : "#b91c1c" }}>
            {firmado.decision === "AUTORIZA" ? "✓ Autorizó" : "✕ No autorizó"} · {firmado.nombre} · {firmado.documento}
          </div>
          <div style={{ fontSize: 12, color: "#64748b" }}>
            {new Date(firmado.firmado_en).toLocaleString("es-EC")} · código {firmado.codigo}
          </div>
          {firmado.decision === "AUTORIZA" && valorActual !== "SI" && (
            <button type="button" className="btn btn-primary" style={{ marginTop: 8, fontSize: 13 }} onClick={() => alUsarFirma("SI", firmado.nombre)}>
              Marcar «Sí, acepta» con esta firma
            </button>
          )}
          {firmado.decision === "NO_AUTORIZA" && valorActual !== "NO" && (
            <button type="button" className="btn" style={{ marginTop: 8, fontSize: 13 }} onClick={() => alUsarFirma("NO", firmado.nombre)}>
              Marcar «No acepta»
            </button>
          )}
        </div>
      ) : pendiente ? (
        <div>
          <div style={{ fontSize: 13 }}>
            Enlace enviado el {new Date(pendiente.creado_en).toLocaleDateString("es-EC")} ·{" "}
            {pendiente.abierto_en ? "el encuestado ya lo abrió; esperando la firma…" : "todavía no lo abre"}
          </div>
          <div className="compartir-botones">
            <a className="btn" href={`https://wa.me/${wa}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="btn" href={`mailto:${cliente?.datos?.correo || ""}?subject=${encodeURIComponent("Consentimiento informado – Estudio PUCE")}&body=${encodeURIComponent(mensaje)}`}>Correo</a>
            <a className="btn" href={`sms:${cliente?.telefono1 || ""}?&body=${encodeURIComponent(mensaje)}`}>SMS</a>
            <button type="button" className="btn" onClick={copiar}>{copiado ? "✓ Copiado" : "Copiar"}</button>
            <button type="button" className="btn" onClick={actualizar}>↻ Revisar firma</button>
          </div>
        </div>
      ) : (
        <div>
          <div style={{ fontSize: 13, marginBottom: 8 }}>
            Antes de iniciar, envíe el enlace para que el encuestado registre su consentimiento con nombre y cédula (se guarda fecha, IP y
            ubicación para el comité de ética).
          </div>
          <button type="button" className="btn btn-primary" style={{ fontSize: 13 }} disabled={cargando || !estado} onClick={generar}>
            {cargando ? "Generando…" : "Enviar enlace de consentimiento"}
          </button>
        </div>
      )}
      {error && <div style={{ color: "#b91c1c", fontSize: 12.5, marginTop: 6 }}>⚠️ {error}</div>}
    </div>
  );
}
