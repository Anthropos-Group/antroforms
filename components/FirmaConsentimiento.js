"use client";

// Formulario de firma del consentimiento informado (lib/consentimientos.js): texto,
// nombre, cédula o pasaporte y «Autorizo» / «No autorizo». Pide la ubicación al
// navegador (opcional: si no la permite, se firma igual y queda registrado). Al firmar
// muestra un comprobante que se puede imprimir o guardar como PDF (la «copia» del
// documento firmado).

import { useEffect, useState } from "react";

function cedulaValida(valor) {
  const c = String(valor || "").replace(/\D/g, "");
  if (!/^\d{10}$/.test(c)) return false;
  const provincia = Number(c.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30) || Number(c[2]) >= 6) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(c[i]) * (i % 2 === 0 ? 2 : 1);
    if (d > 9) d -= 9;
    suma += d;
  }
  return (10 - (suma % 10)) % 10 === Number(c[9]);
}

export function Comprobante({ comprobante, titulo }) {
  return (
    <div className="comprobante">
      <h2 style={{ margin: "0 0 6px" }}>{comprobante.decision === "AUTORIZA" ? "Consentimiento registrado" : "Decisión registrada"}</h2>
      <p style={{ color: "#475569", marginTop: 0 }}>
        {comprobante.decision === "AUTORIZA"
          ? "Gracias. Su autorización quedó registrada. Guarde este comprobante como copia del documento firmado."
          : "Registramos que no autoriza su participación. No se le volverá a contactar por este estudio."}
      </p>
      <table className="comprobante-tabla">
        <tbody>
          <tr><th>Documento</th><td>{titulo}</td></tr>
          <tr><th>Empresa</th><td>{comprobante.empresa}</td></tr>
          <tr><th>Nombre</th><td>{comprobante.nombre}</td></tr>
          <tr><th>Identificación</th><td>{comprobante.documento}</td></tr>
          <tr><th>Decisión</th><td>{comprobante.decision === "AUTORIZA" ? "Autorizo" : "No autorizo"}</td></tr>
          <tr><th>Fecha y hora</th><td>{new Date(comprobante.firmado_en).toLocaleString("es-EC")}</td></tr>
          <tr><th>Código de verificación</th><td><strong>{comprobante.codigo}</strong></td></tr>
        </tbody>
      </table>
      <button type="button" className="btn no-imprimir" style={{ marginTop: 12 }} onClick={() => window.print()}>
        Imprimir o guardar como PDF
      </button>
    </div>
  );
}

export default function FirmaConsentimiento({ titulo, texto, empresa, endpoint, alFirmar }) {
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState("CEDULA");
  const [documento, setDocumento] = useState("");
  const [leido, setLeido] = useState(false);
  const [ubicacion, setUbicacion] = useState({ motivo: "pendiente" });
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  // La ubicación es evidencia adicional: se pide al abrir; si no la permite, se firma igual.
  useEffect(() => {
    if (!navigator.geolocation) return setUbicacion({ motivo: "no disponible" });
    navigator.geolocation.getCurrentPosition(
      (pos) => setUbicacion({ lat: pos.coords.latitude, lon: pos.coords.longitude, precision: Math.round(pos.coords.accuracy) }),
      (err) => setUbicacion({ motivo: err.code === 1 ? "no permitida" : "no disponible" }),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  }, []);

  const docOk = tipo === "PASAPORTE" ? /^[A-Za-z0-9]{5,20}$/.test(documento.trim()) : cedulaValida(documento);

  async function firmar(decision) {
    setError("");
    if (nombre.trim().length < 5) return setError("Escriba su nombre completo.");
    if (!docOk) return setError(tipo === "PASAPORTE" ? "Revise el número de pasaporte." : "La cédula no es válida. Revise los 10 dígitos.");
    if (decision === "AUTORIZA" && !leido) return setError("Marque que leyó el documento para autorizar.");
    setEnviando(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, tipo_documento: tipo, documento, decision, leido, ubicacion }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || d.mensaje || "No se pudo registrar. Intente de nuevo.");
      alFirmar(d.comprobante);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div>
      <h2 style={{ fontSize: 19, margin: "0 0 4px" }}>{titulo}</h2>
      {empresa && <p style={{ color: "#64748b", fontSize: 13, margin: "0 0 12px" }}>Empresa: {empresa}</p>}
      <div className="consentimiento-texto">{texto}</div>

      <label className="field-label" style={{ marginTop: 16 }}>Nombre completo</label>
      <input className="search-input" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" placeholder="Nombres y apellidos" />

      <label className="field-label" style={{ marginTop: 12 }}>Documento de identidad</label>
      <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <button type="button" className={`btn${tipo === "CEDULA" ? " btn-primary" : ""}`} onClick={() => setTipo("CEDULA")}>Cédula</button>
        <button type="button" className={`btn${tipo === "PASAPORTE" ? " btn-primary" : ""}`} onClick={() => setTipo("PASAPORTE")}>Pasaporte</button>
      </div>
      <input
        className="search-input"
        value={documento}
        onChange={(e) => setDocumento(e.target.value)}
        inputMode={tipo === "CEDULA" ? "numeric" : "text"}
        maxLength={tipo === "CEDULA" ? 10 : 20}
        placeholder={tipo === "CEDULA" ? "10 dígitos" : "Número de pasaporte"}
      />
      {documento.length >= (tipo === "CEDULA" ? 10 : 5) && !docOk && (
        <div style={{ color: "#b91c1c", fontSize: 12.5, marginTop: 4 }}>{tipo === "CEDULA" ? "La cédula no es válida." : "Número de pasaporte no válido."}</div>
      )}

      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 14, fontSize: 14 }}>
        <input type="checkbox" checked={leido} onChange={(e) => setLeido(e.target.checked)} style={{ marginTop: 3 }} />
        <span>He leído el documento de consentimiento informado.</span>
      </label>

      <p style={{ fontSize: 12, color: "#64748b", margin: "12px 0" }}>
        Como respaldo para el comité de ética se registran la fecha y hora, la dirección IP, el navegador y, si lo permite, la ubicación del
        dispositivo{ubicacion.lat != null ? " (compartida)" : ubicacion.motivo === "pendiente" ? "" : " (no compartida)"}.
      </p>

      {error && <div className="validation-box" role="alert">{error}</div>}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
        <button type="button" className="btn btn-primary" disabled={enviando} onClick={() => firmar("AUTORIZA")}>
          {enviando ? "Registrando…" : "Autorizo"}
        </button>
        <button type="button" className="btn" disabled={enviando} onClick={() => firmar("NO_AUTORIZA")}>
          No autorizo
        </button>
      </div>
    </div>
  );
}
