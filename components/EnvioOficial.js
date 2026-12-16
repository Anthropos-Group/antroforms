"use client";

// Envío del enlace por los canales oficiales de la empresa (lib/envios.js): WhatsApp
// por API y correo institucional, vía n8n. Reemplaza los botones que abrían el
// WhatsApp o el correo personal del encuestador.
//
// El encuestador ve los números y correos registrados de la empresa, le pregunta al
// encuestado «¿me confirma si su número es el 09…?» y elige uno; si no es ninguno,
// escribe otro. Un contacto nuevo se puede guardar en la ficha (app y Twenty) para que
// la próxima gestión use el correcto (p. ej. si el gerente anterior ya no trabaja ahí).

import { useCallback, useEffect, useMemo, useState } from "react";
import { opcionesWhatsApp, opcionesCorreo, celularEcuador, correoValido } from "../lib/contactos-envio";

const OTRO = "__otro__";

function Canal({ titulo, canal, opciones, enviando, onEnviar, pregunta, placeholder, inputMode, boton }) {
  const [elegido, setElegido] = useState(opciones[0]?.valor || OTRO);
  const [otro, setOtro] = useState("");
  const [guardar, setGuardar] = useState(true);

  useEffect(() => {
    setElegido(opciones[0]?.valor || OTRO);
    setOtro("");
    setGuardar(true);
  }, [opciones]);

  const esOtro = elegido === OTRO;
  const valor = esOtro ? otro : elegido;
  const valido = canal === "whatsapp" ? !!celularEcuador(valor) : !!correoValido(valor);
  const nombreRadio = `envio-${canal}`;

  return (
    <fieldset className="envio-canal">
      <legend>{titulo}</legend>
      {opciones.length > 0 && <div className="envio-pregunta">Pregunte: «{pregunta(elegido === OTRO ? "…" : elegido)}»</div>}
      {opciones.map((o) => (
        <label key={o.valor} className="envio-opcion">
          <input type="radio" name={nombreRadio} checked={elegido === o.valor} onChange={() => setElegido(o.valor)} />
          <span>
            <strong>{o.valor}</strong> <span className="envio-etiqueta">{o.etiqueta}</span>
          </span>
        </label>
      ))}
      <label className="envio-opcion">
        <input type="radio" name={nombreRadio} checked={esOtro} onChange={() => setElegido(OTRO)} />
        <span>{opciones.length ? "Otro (el encuestado da uno distinto)" : "No hay registrados: escriba el que le dé el encuestado"}</span>
      </label>
      {esOtro && (
        <>
          <input
            className="search-input"
            style={{ margin: "6px 0 0" }}
            inputMode={inputMode}
            type={canal === "correo" ? "email" : "text"}
            value={otro}
            onChange={(e) => setOtro(e.target.value)}
            placeholder={placeholder}
            aria-label={titulo}
          />
          <label className="envio-opcion" style={{ fontSize: 12.5 }}>
            <input type="checkbox" checked={guardar} onChange={(e) => setGuardar(e.target.checked)} />
            <span>
              Guardar como {canal === "whatsapp" ? "WhatsApp" : "correo"} confirmado de la empresa (corrige la base y Twenty). Desmárquelo si es solo una
              prueba.
            </span>
          </label>
        </>
      )}
      <button
        type="button"
        className="btn btn-primary"
        style={{ marginTop: 8 }}
        disabled={!!enviando || !valido}
        onClick={() => onEnviar(canal, valor, esOtro ? guardar : opciones.find((o) => o.valor === valor)?.etiqueta?.endsWith("confirmado") === false)}
      >
        {enviando === canal ? "Enviando…" : boton}
      </button>
      {esOtro && otro && !valido && (
        <div style={{ fontSize: 12, color: "#b91c1c", marginTop: 4 }}>
          {canal === "whatsapp" ? "Debe ser un celular de Ecuador (09…)." : "Revise el correo."}
        </div>
      )}
    </fieldset>
  );
}

// WhatsApp solo para los tipos con plantilla (envios.whatsappTipos); p. ej. la carta del
// Decanato sale por WhatsApp recién cuando su plantilla (con el PDF) está configurada.
export default function EnvioOficial({ envios, cliente, encuestadorId, tipo }) {
  const conWhatsApp = !!envios.whatsapp && (!envios.whatsappTipos || envios.whatsappTipos.includes(tipo));
  const [enviando, setEnviando] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [historial, setHistorial] = useState([]);
  // Contactos guardados en esta sesión (para que aparezcan sin recargar).
  const [extra, setExtra] = useState({});
  const clienteId = cliente?.id_twenty;

  const clienteVisto = useMemo(() => ({ ...cliente, datos: { ...(cliente?.datos || {}), ...extra } }), [cliente, extra]);
  const opcWa = useMemo(() => opcionesWhatsApp(clienteVisto), [clienteVisto]);
  const opcCorreo = useMemo(() => opcionesCorreo(clienteVisto), [clienteVisto]);

  const cargar = useCallback(() => {
    if (!clienteId) return;
    fetch(`/api/envios?cliente=${clienteId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setHistorial((d.envios || []).filter((e) => e.tipo === tipo)))
      .catch(() => {});
  }, [clienteId, tipo]);

  useEffect(() => {
    setAviso(null);
    setExtra({});
    cargar();
  }, [clienteId, cargar]);

  // guardar: el contacto elegido queda como confirmado en la ficha de la empresa.
  async function enviar(canal, destino, guardar) {
    setEnviando(canal);
    setAviso(null);
    try {
      const res = await fetch("/api/envios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cliente_twenty_id: clienteId, encuestador_id: encuestadorId, tipo, canal, destino, guardar: !!guardar }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Error ${res.status}`);
      let texto = `✓ Enviado por ${canal === "whatsapp" ? "WhatsApp" : "correo"} a ${d.destino}`;
      if (d.contacto?.guardado) {
        texto += d.contacto.enTwenty ? " · guardado como contacto confirmado (app y Twenty)" : " · guardado en la app (no se pudo actualizar Twenty: avise al administrador)";
        setExtra((x) => ({ ...x, [canal === "whatsapp" ? "whatsapp" : "correo2"]: d.contacto.valor }));
      }
      setAviso({ ok: true, texto });
      cargar();
    } catch (e) {
      setAviso({ ok: false, texto: e.message });
    } finally {
      setEnviando(null);
    }
  }

  return (
    <div className="envio-oficial">
      {conWhatsApp && (
        <Canal
          titulo="WhatsApp de Strattos"
          canal="whatsapp"
          opciones={opcWa}
          enviando={enviando}
          onEnviar={enviar}
          pregunta={(v) => `¿Me confirma si su número de WhatsApp es el ${v}?`}
          placeholder="Celular 09…"
          inputMode="tel"
          boton="Enviar por WhatsApp"
        />
      )}
      {envios.correo && (
        <Canal
          titulo={`Correo (${envios.remitente?.match(/<(.+)>/)?.[1] || "Strattos"})`}
          canal="correo"
          opciones={opcCorreo}
          enviando={enviando}
          onEnviar={enviar}
          pregunta={(v) => `¿Me confirma si su correo es ${v}?`}
          placeholder="correo@empresa.com"
          inputMode="email"
          boton="Enviar por correo"
        />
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
