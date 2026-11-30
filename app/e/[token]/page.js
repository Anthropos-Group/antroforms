"use client";

// Página pública del encuestado: llena la encuesta por su cuenta con el enlace que
// le compartió el encuestador (lib/enlaces.js). Sin sesión: el token es la llave.
// El cuestionario es el mismo; se ocultan las pantallas y notas del encuestador y se
// usan los textos para el encuestado (config.texto_encuestado, ayuda_encuestado,
// speech_encuestado, etiqueta_encuestado). El avance se guarda solo en el servidor.

import { use, useEffect, useMemo, useRef, useState } from "react";
import {
  NA,
  reconciliarAutoRespuestas,
  evaluarAutoRespuestas,
  evaluarCortePrematuro,
  respuestaCompleta,
  prepararEnvio,
  preguntaParaMostrar,
  preguntasFueraDeRuta,
  rangoGrupo,
  siguientePantalla,
} from "../../../lib/encuesta-logica";
import PreguntaCampos, { TablaEscala, BotonesEspeciales } from "../../../components/PreguntaCampos";
import FirmaConsentimiento, { Comprobante } from "../../../components/FirmaConsentimiento";
import { useTenant } from "../../../components/TenantProvider";

// La pregunta como la ve el encuestado.
function paraEncuestado(p) {
  const c = p.config || {};
  return {
    ...p,
    texto: c.texto_encuestado ?? p.texto,
    ayuda: c.ayuda_encuestado ?? null,
    config: {
      ...c,
      speech: c.speech_encuestado ?? c.speech,
      opciones: c.opciones?.map((o) => ({ ...o, etiqueta: o.etiqueta_encuestado ?? o.etiqueta.replace(/\s*→.*$/, "") })),
      grupo_texto: c.grupo_texto,
    },
  };
}

export default function EncuestaPorEnlace({ params }) {
  const { token } = use(params);
  const tenant = useTenant();
  const [estado, setEstado] = useState("cargando");
  const [mensaje, setMensaje] = useState("");
  const [datos, setDatos] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [indice, setIndice] = useState(0);
  const [inicio, setInicio] = useState(true);
  const [aviso, setAviso] = useState("");
  const [guardado, setGuardado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [final, setFinal] = useState(null);
  // Consentimiento firmado (clientes con consentimientoFirmado): primer paso obligatorio.
  const [comprobante, setComprobante] = useState(null);
  const [verComprobante, setVerComprobante] = useState(false);
  const listo = useRef(false);

  useEffect(() => {
    fetch(`/api/e/${token}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.estado !== "activo") {
          setEstado("no_disponible");
          setMensaje(d.mensaje || "Este enlace no está disponible.");
          return;
        }
        const preguntas = d.cuestionario.preguntas.map(paraEncuestado);
        setDatos({ ...d, cuestionario: { ...d.cuestionario, preguntas } });
        setRespuestas(reconciliarAutoRespuestas(preguntas, {}, { ...d.respuestas, ...d.fijas }));
        setEstado("activo");
        listo.current = true;
      })
      .catch(() => {
        setEstado("no_disponible");
        setMensaje("No se pudo cargar la encuesta. Revise su conexión y vuelva a abrir el enlace.");
      });
  }, [token]);

  const preguntas = datos?.cuestionario.preguntas || [];
  const fijas = datos?.fijas || {};
  const fuera = useMemo(() => preguntasFueraDeRuta(preguntas, respuestas, {}), [preguntas, respuestas]);
  const auto = useMemo(() => evaluarAutoRespuestas(preguntas, {}, respuestas), [preguntas, respuestas]);
  // La pregunta de consentimiento se responde con la firma, no en el cuestionario.
  const ciFirma = datos?.consentimiento ? tenant.consentimiento?.pregunta : null;
  const oculta = (p) => fuera.has(p.id) || Array.isArray(p.config?.calculo) || p.config?.solo_encuestador || p.id in fijas || (ciFirma && p.codigo === ciFirma);
  const falta = (p) => !oculta(p) && p.tipo !== "informativa" && auto[p.id] !== NA && !respuestaCompleta(p, respuestas[p.id], {});
  const corte = useMemo(() => evaluarCortePrematuro(preguntas, respuestas, {}), [preguntas, respuestas]);

  // Primera pantalla visible (salta las del encuestador) y, al retomar, la primera pendiente.
  useEffect(() => {
    if (!preguntas.length) return;
    const primera = preguntas.findIndex((p) => !oculta(p));
    const pendiente = preguntas.findIndex((p) => falta(p));
    let destino = pendiente > primera && Object.keys(datos?.respuestas || {}).length > Object.keys(fijas).length ? pendiente : primera;
    // Si la sección empieza con su introducción, se retoma desde ella.
    while (destino > primera && preguntas[destino - 1].tipo === "informativa" && preguntas[destino - 1].bloque === preguntas[destino].bloque) destino--;
    setIndice(rangoGrupo(preguntas, Math.max(0, destino)).inicio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos]);

  // Guardado automático en el servidor (y copia en el navegador).
  useEffect(() => {
    if (!listo.current || estado !== "activo") return;
    try {
      localStorage.setItem(`enlace:${token}`, JSON.stringify(respuestas));
    } catch {}
    const aplicables = preguntas.filter((p) => !oculta(p) && p.tipo !== "informativa" && auto[p.id] !== NA);
    const avance = aplicables.length ? Math.round((aplicables.filter((p) => respuestaCompleta(p, respuestas[p.id], {})).length / aplicables.length) * 100) : 0;
    setGuardado("Guardando…");
    const t = setTimeout(() => {
      fetch(`/api/e/${token}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ respuestas, avance }) })
        .then((r) => setGuardado(r.ok ? "Avance guardado" : "No se pudo guardar; revise su conexión"))
        .catch(() => setGuardado("Sin conexión: su avance se guardará al reconectarse"));
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [respuestas]);

  function responder(id, valor) {
    setAviso("");
    setRespuestas((prev) => {
      const nuevas = { ...prev };
      if (valor === undefined) delete nuevas[id];
      else nuevas[id] = valor;
      return reconciliarAutoRespuestas(preguntas, {}, nuevas);
    });
  }

  const rango = rangoGrupo(preguntas, indice);
  const pantalla = preguntas.slice(rango.inicio, rango.fin + 1);
  const actual = preguntaParaMostrar(preguntas[indice], preguntas, respuestas, {});
  const esTabla = Boolean(actual?.config?.grupo);
  const siguiente = siguientePantalla(preguntas, indice, 1, oculta);
  const anterior = siguientePantalla(preguntas, indice, -1, oculta);
  const ultima = siguiente === rango.inicio;
  const visibles = preguntas.filter((p) => !oculta(p) && p.tipo !== "informativa" && auto[p.id] !== NA);
  const hechas = visibles.filter((p) => respuestaCompleta(p, respuestas[p.id], {})).length;
  const progreso = visibles.length ? Math.round((hechas / visibles.length) * 100) : 0;

  function avanzar() {
    if (pantalla.some(falta)) {
      setAviso("Responda todas las preguntas de esta pantalla para continuar. Si no sabe o prefiere no responder, use NS o NR.");
      return;
    }
    setIndice(siguiente);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Firmado el consentimiento: su respuesta pasa a la pregunta de consentimiento. Si no
  // autoriza, la encuesta se envía ya (queda como rechazo).
  function alFirmar(c) {
    setComprobante(c);
    setDatos((d) => ({ ...d, consentimiento: { ...d.consentimiento, firmado: c } }));
    const ci = preguntas.find((p) => p.codigo === ciFirma);
    const nom = preguntas.find((p) => p.codigo === tenant.consentimiento?.preguntaNombre);
    const conFirma = { ...respuestas };
    if (ci) conFirma[ci.id] = c.decision === "AUTORIZA" ? "SI" : "NO";
    if (nom && c.nombre) conFirma[nom.id] = c.nombre; // quien firma es quien responde
    const nuevas = reconciliarAutoRespuestas(preguntas, {}, conFirma);
    setRespuestas(nuevas);
    if (c.decision === "AUTORIZA") setVerComprobante(true);
    else enviar(nuevas);
  }

  async function enviar(conRespuestas) {
    const resp = conRespuestas || respuestas;
    if (!conRespuestas && pantalla.some(falta)) {
      setAviso("Responda todas las preguntas de esta pantalla antes de enviar.");
      return;
    }
    const envio = prepararEnvio(preguntas, resp, {});
    if (!envio.valido) {
      const err = envio.errores[0];
      setIndice(rangoGrupo(preguntas, err.indice).inicio);
      setAviso(`Falta responder: ${err.mensaje}`);
      return;
    }
    setEnviando(true);
    try {
      const res = await fetch(`/api/e/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ respuestas: resp }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.mensaje || d.error || "No se pudo enviar.");
      try {
        localStorage.removeItem(`enlace:${token}`);
      } catch {}
      setFinal(d.status === tenant.estados?.rechazo ? "rechazo" : "completa");
    } catch (e) {
      setAviso(`${e.message} Su avance está guardado: puede intentar de nuevo.`);
    } finally {
      setEnviando(false);
    }
  }

  const marco = (contenido) => (
    <div className="container" style={{ maxWidth: 860 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "8px 0 20px" }}>
        <div className="logo-box" style={{ width: 36, height: 36, borderRadius: 8, background: "var(--color-primary, #4f46e5)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700 }}>
          {tenant.marca?.inicial}
        </div>
        <div style={{ fontSize: 13, color: "#64748b" }}>{tenant.marca?.subtitulo}</div>
      </div>
      {contenido}
    </div>
  );

  if (estado === "cargando") return marco(<div className="card pad">Cargando la encuesta…</div>);
  if (estado === "no_disponible") return marco(<div className="card pad"><p style={{ margin: 0 }}>{mensaje}</p></div>);
  if (final)
    return marco(
      <div className="card pad" style={{ textAlign: "center" }}>
        <div className={`result-icon-circle ${final === "completa" ? "success" : "stopped"}`}>{final === "completa" ? "✓" : "✕"}</div>
        <h2>{final === "completa" ? "¡Encuesta enviada!" : "Respuesta registrada"}</h2>
        <p style={{ color: "#475569" }}>
          {final === "completa" ? datos?.cuestionario.cierre || "Muchas gracias por su tiempo y su colaboración." : "Registramos que no desea participar. Gracias por su tiempo."}
        </p>
        {comprobante && final === "rechazo" && (
          <div style={{ textAlign: "left", marginTop: 16 }}>
            <Comprobante comprobante={comprobante} titulo={datos?.consentimiento?.titulo} />
          </div>
        )}
      </div>
    );

  if (inicio)
    return marco(
      <div className="card pad">
        <h1 className="page-title" style={{ fontSize: 22 }}>{datos.cuestionario.nombre}</h1>
        <p style={{ color: "#475569" }}>
          Encuesta para <strong>{datos.empresa}</strong>. Puede responderla en varios momentos: su avance se guarda solo y puede continuar
          después con este mismo enlace (disponible hasta el {new Date(datos.vence_en).toLocaleDateString("es-EC", { day: "numeric", month: "long" })}).
        </p>
        {progreso > 0 && <p style={{ color: "#475569" }}>Lleva un {progreso}% respondido.</p>}
        <button type="button" className="btn btn-primary" onClick={() => setInicio(false)}>
          {progreso > 0 ? "Continuar" : "Comenzar"}
        </button>
      </div>
    );

  if (datos.consentimiento && !datos.consentimiento.firmado)
    return marco(
      <div className="card pad">
        <FirmaConsentimiento
          titulo={datos.consentimiento.titulo}
          texto={datos.consentimiento.texto}
          empresa={datos.empresa}
          endpoint={`/api/e/${token}/consentimiento`}
          alFirmar={alFirmar}
        />
      </div>
    );

  if (verComprobante && comprobante)
    return marco(
      <div className="card pad">
        <Comprobante comprobante={comprobante} titulo={datos.consentimiento?.titulo} />
        <button type="button" className="btn btn-primary no-imprimir" style={{ marginTop: 12 }} onClick={() => setVerComprobante(false)}>
          Continuar con la encuesta ▶
        </button>
      </div>
    );

  return marco(
    <div className="card pad">
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#64748b", marginBottom: 6, gap: 8, flexWrap: "wrap" }}>
        <span>{actual?.bloque}</span>
        <span>{progreso}% · {guardado}</span>
      </div>
      <div className="progress-track"><div className="progress-fill" style={{ width: `${progreso}%` }} /></div>

      <h2 style={{ fontSize: 18, fontWeight: 600, margin: "18px 0 12px" }}>{esTabla ? actual.config.grupo_texto : actual?.texto}</h2>

      {actual?.tipo === "informativa" ? (
        <div className="script-box" style={{ margin: 0, whiteSpace: "pre-line" }}>{actual.config?.speech}</div>
      ) : (
        <>
          {actual?.ayuda && (
            <div className="script-box" style={{ margin: "0 0 14px", whiteSpace: "pre-line", background: "#f8fafc", borderColor: "#e2e8f0", color: "#334155" }}>
              {actual.ayuda}
            </div>
          )}
          {esTabla ? (
            <TablaEscala preguntas={pantalla} respuestas={respuestas} onChange={responder} faltantes={aviso ? new Set(pantalla.filter(falta).map((p) => p.id)) : null} />
          ) : actual?.tipo === "texto_abierto" ? (
            <div>
              <textarea
                value={typeof respuestas[actual.id] === "string" ? respuestas[actual.id] : ""}
                onChange={(e) => responder(actual.id, e.target.value)}
                placeholder={actual.config?.opcional ? "Escriba su respuesta (opcional)…" : "Escriba su respuesta…"}
              />
              <BotonesEspeciales pregunta={actual} valor={respuestas[actual.id]} onChange={(v) => responder(actual.id, v)} />
            </div>
          ) : (
            <PreguntaCampos pregunta={actual} valor={respuestas[actual.id]} onChange={(v) => responder(actual.id, v)} />
          )}
        </>
      )}

      {aviso && <div className="validation-box" role="alert" style={{ marginTop: 14 }}>{aviso}</div>}

      <div className="nav-buttons-row" style={{ marginTop: 18 }}>
        <button type="button" className="btn btn-secondary" disabled={anterior === rango.inicio} onClick={() => setIndice(anterior)}>
          ◀ Anterior
        </button>
        {ultima || corte.cortada ? (
          <button type="button" className="btn btn-primary" style={{ marginLeft: "auto" }} disabled={enviando} onClick={() => enviar()}>
            {enviando ? "Enviando…" : "Enviar encuesta ✓"}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" style={{ marginLeft: "auto" }} onClick={avanzar}>
            Siguiente ▶
          </button>
        )}
      </div>
    </div>
  );
}
