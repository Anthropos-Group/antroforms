"use client";

// Botón «Compartir enlace» de la pantalla del encuestador (clientes con
// enlaceAutoadministrado): genera un enlace único para que el encuestado llene la
// encuesta por su cuenta y lo comparte por WhatsApp, correo o SMS. Al generarlo, la
// gestión queda registrada como «Enlace enviado» (lib/enlaces.js).
//
// Con carta de presentación (tenant.carta, p. ej. PUCE) es el menú «Enviar»: encuesta,
// carta del decanato (solo la carta: no registra gestión ni cambia el estado) o
// encuesta + carta en un solo correo.

import { useEffect, useState } from "react";
import EnvioOficial from "./EnvioOficial";

const MENSAJE_DEFECTO =
  "Buenos días/tardes. Le compartimos el enlace para responder la encuesta del estudio. Puede llenarla cuando le resulte conveniente; su avance se guarda solo y puede continuar después con el mismo enlace: {{ENLACE}}";

function fechaCorta(f) {
  return f ? new Date(f).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" }) : "—";
}

// Número celular de Ecuador (09…) → formato internacional para wa.me.
function whatsappDe(telefono) {
  const d = String(telefono || "").replace(/\D/g, "");
  if (/^09\d{8}$/.test(d)) return `593${d.slice(1)}`;
  if (/^5939\d{8}$/.test(d)) return d;
  return "";
}

const QUE_ENVIAR = [
  ["encuesta", "Encuesta"],
  ["carta", "Carta del decanato"],
  ["encuesta_carta", "Encuesta + carta"],
];

export default function CompartirEnlace({ tenant, cliente, encuestadorId, cuestionarioId, respuestas, alRegistrar }) {
  const [abierto, setAbierto] = useState(false);
  // Qué se envía (solo con carta de presentación y correo oficial).
  const conCarta = Boolean(tenant.carta && tenant.envios?.correo);
  const [que, setQue] = useState("encuesta");
  const [enlace, setEnlace] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [recienCreado, setRecienCreado] = useState(false);

  const clienteId = cliente?.id_twenty;

  useEffect(() => {
    setEnlace(null);
    setRecienCreado(false);
    if (!clienteId) return;
    fetch(`/api/enlaces?cliente=${clienteId}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => setEnlace(d.enlace || null))
      .catch(() => {});
  }, [clienteId]);

  const url = enlace ? `${window.location.origin}${enlace.ruta}` : "";
  const mensaje = (tenant.enlaceMensaje || MENSAJE_DEFECTO).replaceAll("{{EMPRESA}}", cliente?.nombre || "").replaceAll("{{ENLACE}}", url);
  const wa = whatsappDe(cliente?.datos?.whatsapp) || whatsappDe(cliente?.telefono1);
  const correo = cliente?.datos?.correo || "";

  async function generar() {
    setCargando(true);
    setError("");
    try {
      const res = await fetch("/api/enlaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuestionario_id: cuestionarioId,
          cliente_twenty_id: clienteId,
          encuestador_id: encuestadorId,
          respuestas: Object.entries(respuestas || {})
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([pregunta_id, valor]) => ({ pregunta_id, valor })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Error ${res.status}`);
      setEnlace(d.enlace);
      if (!d.existente) {
        setRecienCreado(true);
        alRegistrar?.(d.gestion);
      }
    } catch (e) {
      setError(e.message || "No se pudo generar el enlace.");
    } finally {
      setCargando(false);
    }
  }

  async function revocar() {
    if (!window.confirm("¿Desactivar este enlace? El encuestado ya no podrá usarlo (lo avanzado se conserva si genera uno nuevo).")) return;
    await fetch(`/api/enlaces?cliente=${clienteId}`, { method: "DELETE" }).catch(() => {});
    setEnlace(null);
  }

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
    <>
      <button
        type="button"
        className={`btn${enlace ? " btn-primary" : ""}`}
        style={{ fontSize: 12, padding: "4px 10px" }}
        onClick={() => setAbierto(true)}
        title={conCarta ? "Enviar al encuestado la encuesta, la carta del decanato o ambas" : "Enviar al encuestado un enlace para que llene la encuesta por su cuenta"}
      >
        {conCarta
          ? `📨 Enviar${enlace ? ` · enlace ${enlace.avance}%` : ""} ▾`
          : `🔗 ${enlace ? `Enlace enviado · ${enlace.avance}%` : "Compartir enlace"}`}
      </button>

      {abierto && (
        <div className="modal-fondo" role="dialog" aria-modal="true" onClick={() => setAbierto(false)}>
          <div className="modal-caja" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>{conCarta ? "Enviar" : "Compartir enlace de la encuesta"}</h3>
              <button type="button" className="btn" style={{ fontSize: 12, padding: "2px 10px" }} onClick={() => setAbierto(false)}>
                Cerrar
              </button>
            </div>
            {conCarta && (
              <div className="compartir-botones" role="tablist" aria-label="Qué enviar" style={{ margin: "10px 0 4px" }}>
                {QUE_ENVIAR.map(([valor, etiqueta]) => (
                  <button
                    key={valor}
                    type="button"
                    role="tab"
                    aria-selected={que === valor}
                    className={`btn${que === valor ? " btn-primary" : ""}`}
                    onClick={() => setQue(valor)}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>
            )}

            {que === "carta" && conCarta ? (
              <>
                <p style={{ fontSize: 13, color: "#475569", margin: "8px 0 14px" }}>
                  Para <strong>{cliente?.nombre}</strong>. Se envía la carta de presentación del Decanato en PDF
                  {tenant.envios?.whatsappTipos?.includes("carta") ? " (por WhatsApp o adjunta al correo)" : " (adjunta al correo, con enlace para verla)"}. No
                  se registra como gestión; la empresa queda como «Carta del decanato enviada» y sigue en la lista de llamadas.{" "}
                  <a href="/carta" target="_blank" rel="noreferrer">Ver la carta</a>
                </p>
                <EnvioOficial envios={tenant.envios} cliente={cliente} encuestadorId={encuestadorId} tipo="carta" />
              </>
            ) : (
            <>
            <p style={{ fontSize: 13, color: "#475569", margin: "8px 0 14px" }}>
              Para <strong>{cliente?.nombre}</strong>. El encuestado llena la encuesta por su cuenta y puede continuarla
              después con el mismo enlace. Al enviarla, queda registrada a nombre de quien compartió el enlace.
              {que === "encuesta_carta" && conCarta && (
                <>
                  {" "}
                  Va en un solo mensaje con la carta del Decanato en PDF (<a href="/carta" target="_blank" rel="noreferrer">ver la carta</a>).
                </>
              )}
            </p>

            {!enlace && (
              <>
                <div className="nota-box" style={{ marginBottom: 12 }}>
                  <span className="nota-label">Qué pasa al generarlo</span>
                  La gestión queda registrada como «Enlace enviado» (también en el CRM), con lo que se haya respondido hasta
                  ahora; el encuestado continúa desde ahí. El enlace vence en {tenant.enlaceDias || 30} días.
                </div>
                <button type="button" className="btn btn-primary" disabled={cargando} onClick={generar}>
                  {cargando ? "Generando…" : "Generar enlace"}
                </button>
              </>
            )}

            {enlace && (
              <>
                {recienCreado && (
                  <div className="script-box" style={{ margin: "0 0 12px", background: "#ecfdf5", borderColor: "#a7f3d0", color: "#065f46" }}>
                    Enlace generado y gestión registrada como «Enlace enviado». Compártalo y luego pase a otra empresa.
                  </div>
                )}
                <label className="field-label">Mensaje para el encuestado</label>
                <textarea readOnly value={mensaje} rows={4} style={{ fontSize: 13 }} onFocus={(e) => e.target.select()} />
                {tenant.envios ? (
                  que === "encuesta_carta" && conCarta ? (
                    <EnvioOficial envios={tenant.envios} cliente={cliente} encuestadorId={encuestadorId} tipo="encuesta_carta" />
                  ) : (
                    <EnvioOficial envios={tenant.envios} cliente={cliente} encuestadorId={encuestadorId} tipo="encuesta" />
                  )
                ) : (
                  <div className="compartir-botones">
                    <a className="btn" href={`https://wa.me/${wa}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                    <a className="btn" href={`mailto:${correo}?subject=${encodeURIComponent(tenant.enlaceAsunto || "Encuesta del estudio")}&body=${encodeURIComponent(mensaje)}`}>
                      Correo
                    </a>
                    <a className="btn" href={`sms:${cliente?.telefono1 || ""}?&body=${encodeURIComponent(mensaje)}`}>
                      SMS
                    </a>
                    <button type="button" className="btn btn-primary" onClick={copiar}>
                      {copiado ? "✓ Copiado" : "Copiar mensaje"}
                    </button>
                  </div>
                  )}
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 12, lineHeight: 1.6 }}>
                  Creado el {fechaCorta(enlace.creado_en)}
                  {enlace.encuestador ? ` por ${enlace.encuestador}` : ""} · vence el {fechaCorta(enlace.vence_en)} ·{" "}
                  {enlace.abierto_en ? `abierto por el encuestado · avance ${enlace.avance}%` : "todavía no lo abre"}
                </div>
                <button type="button" className="btn" style={{ marginTop: 12, fontSize: 12, color: "#b91c1c", borderColor: "#fca5a5" }} onClick={revocar}>
                  Desactivar enlace
                </button>
              </>
            )}
            </>
            )}
            {error && (
              <div className="validation-box" style={{ marginTop: 12 }}>
                ⚠️ {error}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
