"use client";

// Envío del enlace por los canales oficiales de la empresa (lib/envios.js): WhatsApp
// por API y correo institucional, vía n8n. Reemplaza los botones que abrían el
// WhatsApp o el correo personal del encuestador. El celular y el correo vienen de la
// base y se pueden corregir antes de enviar (p. ej. si el encuestado da otro).

import { useCallback, useEffect, useState } from "react";

function celularBase(cliente) {
  for (const v of [cliente?.datos?.whatsapp, cliente?.telefono1, cliente?.datos?.telefono2]) {
    const d = String(v || "").replace(/\D/g, "");
    if (/^09\d{8}$/.test(d)) return d;
    if (/^5939\d{8}$/.test(d)) return `0${d.slice(3)}`;
  }
  return "";
}

export default function EnvioOficial({ envios, cliente, encuestadorId, tipo, compacto = false }) {
  const [telefono, setTelefono] = useState(() => celularBase(cliente));
  const [correo, setCorreo] = useState(cliente?.datos?.correo || "");
  const [enviando, setEnviando] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [historial, setHistorial] = useState([]);
  const clienteId = cliente?.id_twenty;

  const cargar = useCallback(() => {
    if (!clienteId) return;
    fetch(`/api/envios?cliente=${clienteId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setHistorial((d.envios || []).filter((e) => e.tipo === tipo)))
      .catch(() => {});
  }, [clienteId, tipo]);

  useEffect(() => {
    setTelefono(celularBase(cliente));
    setCorreo(cliente?.datos?.correo || "");
    setAviso(null);
    cargar();
  }, [cliente, cargar]);

  async function enviar(canal) {
    setEnviando(canal);
    setAviso(null);
    try {
      const res = await fetch("/api/envios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cliente_twenty_id: clienteId, encuestador_id: encuestadorId, tipo, canal, destino: canal === "whatsapp" ? telefono : correo }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Error ${res.status}`);
      setAviso({ ok: true, texto: `✓ Enviado por ${canal === "whatsapp" ? "WhatsApp" : "correo"} a ${d.destino}` });
      cargar();
    } catch (e) {
      setAviso({ ok: false, texto: e.message });
    } finally {
      setEnviando(null);
    }
  }

  return (
    <div className="envio-oficial" style={{ marginTop: compacto ? 6 : 10 }}>
      {envios.whatsapp && (
        <div className="envio-fila">
          <input
            className="search-input"
            inputMode="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            placeholder="Celular 09…"
            aria-label="Celular para WhatsApp"
          />
          <button type="button" className="btn btn-primary" disabled={!!enviando || !telefono} onClick={() => enviar("whatsapp")}>
            {enviando === "whatsapp" ? "Enviando…" : "Enviar por WhatsApp de Strattos"}
          </button>
        </div>
      )}
      {envios.correo && (
        <div className="envio-fila">
          <input
            className="search-input"
            type="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            placeholder="correo@empresa.com"
            aria-label="Correo"
          />
          <button type="button" className="btn btn-primary" disabled={!!enviando || !correo} onClick={() => enviar("correo")}>
            {enviando === "correo" ? "Enviando…" : `Enviar desde ${envios.remitente?.match(/<(.+)>/)?.[1] || "el correo de Strattos"}`}
          </button>
        </div>
      )}
      {aviso && <div style={{ fontSize: 13, marginTop: 6, color: aviso.ok ? "#047857" : "#b91c1c" }}>{aviso.ok ? aviso.texto : `⚠️ ${aviso.texto}`}</div>}
      {historial.length > 0 && (
        <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>
          Enviados:{" "}
          {historial
            .slice(0, 3)
            .map((e) => `${e.canal === "whatsapp" ? "WhatsApp" : "correo"} ${e.destino_visible} · ${new Date(e.creado_en).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" })}${e.estado === "error" ? " (falló)" : ""}`)
            .join(" · ")}
        </div>
      )}
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 4 }}>Sale desde los canales oficiales de Strattos, no desde su teléfono ni su correo personal.</div>
    </div>
  );
}
