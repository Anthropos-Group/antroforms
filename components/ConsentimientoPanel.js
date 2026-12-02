"use client";

// Panel del encuestador en la pregunta de consentimiento (clientes con
// consentimientoFirmado): envía al encuestado el enlace para firmar con su cédula y
// muestra si ya firmó. Con la firma «Autorizo», la pregunta se puede marcar «Sí».
//
// Con `bloquear` (tenant consentimiento.bloquear): el enlace se genera solo al llegar a
// la pregunta, se revisa cada 3 s y, apenas el encuestado firma, la respuesta se marca
// sola («Autorizo» → Sí y su nombre; «No autorizo» → No). Mientras tanto la encuesta
// no avanza (y el servidor tampoco acepta «Sí» sin la firma).

import { useCallback, useEffect, useState } from "react";
import EnvioOficial from "./EnvioOficial";
import { useTenant } from "./TenantProvider";

function whatsappDe(telefono) {
  const d = String(telefono || "").replace(/\D/g, "");
  if (/^09\d{8}$/.test(d)) return `593${d.slice(1)}`;
  if (/^5939\d{8}$/.test(d)) return d;
  return "";
}

const REVISION_MS = 3000;

export default function ConsentimientoPanel({ cliente, encuestadorId, valorActual, alUsarFirma, bloquear = false }) {
  const tenant = useTenant();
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

  // Mientras haya un enlace esperando la firma, revisa (cada 3 s si bloquea la
  // encuesta; si no, cada 15 s). Pausa si la pestaña no está visible.
  const esperando = !!estado?.pendiente;
  useEffect(() => {
    if (!esperando) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") actualizar();
    }, bloquear ? REVISION_MS : 15000);
    const alVolver = () => document.visibilityState === "visible" && actualizar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [esperando, bloquear, actualizar]);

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

  // Bloqueo: sin firma ni enlace vigente, el enlace se genera solo.
  const [autoGenerado, setAutoGenerado] = useState(false);
  useEffect(() => {
    if (!bloquear || !estado || autoGenerado || firmado || pendiente || cargando) return;
    setAutoGenerado(true);
    generar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bloquear, estado, autoGenerado, firmado, pendiente, cargando]);

  // Bloqueo: la decisión firmada se aplica sola a la pregunta (y desbloquea la encuesta).
  useEffect(() => {
    if (!bloquear || !firmado || pendiente) return;
    const valor = firmado.decision === "AUTORIZA" ? "SI" : "NO";
    if (valorActual !== valor) alUsarFirma(valor, firmado.decision === "AUTORIZA" ? firmado.nombre : null);
  }, [bloquear, firmado, pendiente, valorActual, alUsarFirma]);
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

  const botones = pendiente && (tenant.envios ? (
    <EnvioOficial envios={tenant.envios} cliente={cliente} encuestadorId={encuestadorId} tipo="consentimiento" compacto />
  ) : (
    <div className="compartir-botones">
      <a className="btn" href={`https://wa.me/${wa}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer">WhatsApp</a>
      <a className="btn" href={`mailto:${cliente?.datos?.correo || ""}?subject=${encodeURIComponent("Consentimiento informado – Estudio PUCE")}&body=${encodeURIComponent(mensaje)}`}>Correo</a>
      <a className="btn" href={`sms:${cliente?.telefono1 || ""}?&body=${encodeURIComponent(mensaje)}`}>SMS</a>
      <button type="button" className="btn" onClick={copiar}>{copiado ? "✓ Copiado" : "Copiar"}</button>
      {!bloquear && <button type="button" className="btn" onClick={actualizar}>↻ Revisar firma</button>}
    </div>
  ));

  if (bloquear) {
    return (
      <div className="consentimiento-espera" data-testid="consentimiento-bloqueo">
        {firmado && !pendiente ? (
          firmado.decision === "AUTORIZA" ? (
            <div>
              <div style={{ fontWeight: 700, color: "#047857", fontSize: 16 }}>✓ El encuestado firmó «Autorizo» · encuesta desbloqueada</div>
              <div style={{ fontSize: 13, color: "#334155", marginTop: 4 }}>
                {firmado.nombre} · {firmado.documento} · {new Date(firmado.firmado_en).toLocaleString("es-EC")} · código {firmado.codigo}
              </div>
              <div style={{ fontSize: 13, marginTop: 6 }}>Continúe con «Siguiente».</div>
            </div>
          ) : (
            <div>
              <div style={{ fontWeight: 700, color: "#b91c1c", fontSize: 16 }}>✕ El encuestado firmó «No autorizo»</div>
              <div style={{ fontSize: 13, color: "#334155", marginTop: 4 }}>
                {firmado.nombre} · {new Date(firmado.firmado_en).toLocaleString("es-EC")} — agradezca y termine: la encuesta se registra como rechazo.
              </div>
              <button type="button" className="btn" style={{ marginTop: 8, fontSize: 13 }} disabled={cargando} onClick={generar}>
                Cambió de opinión: generar un enlace nuevo
              </button>
            </div>
          )
        ) : pendiente ? (
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: "#1e3a8a" }}>Por favor, comparta este enlace con el encuestado</div>
            <div style={{ fontSize: 13, color: "#334155", marginTop: 4 }}>
              Debe abrirlo, leer el consentimiento informado y firmar con su nombre y cédula. La encuesta está bloqueada hasta que pulse «Autorizo».
            </div>
            <div className="enlace-caja">{url}</div>
            {botones}
            <div style={{ fontSize: 13, marginTop: 10, color: "#1e40af" }}>
              <span className="punto-vivo" />
              {pendiente.abierto_en ? "El encuestado abrió el enlace; esperando su firma…" : "Esperando que el encuestado abra el enlace…"}
              <span style={{ color: "#64748b" }}> (se actualiza solo)</span>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 14 }}>{cargando ? "Generando el enlace de consentimiento…" : "Preparando el enlace de consentimiento…"}</div>
        )}
        {error && (
          <div style={{ color: "#b91c1c", fontSize: 12.5, marginTop: 6 }}>
            ⚠️ {error}{" "}
            <button type="button" className="btn" style={{ fontSize: 12 }} onClick={generar}>Reintentar</button>
          </div>
        )}
      </div>
    );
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
          {botones}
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
