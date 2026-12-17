"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  NA,
  tieneDatoCliente,
  evaluarAutoRespuestas,
  reconciliarAutoRespuestas,
  evaluarCortePrematuro,
  respuestaCompleta,
  prepararEnvio,
  textoConDatos,
  preguntaParaMostrar,
  prellenarRespuestas,
  rangoGrupo,
  siguientePantalla,
  preguntasFueraDeRuta,
} from "../../lib/encuesta-logica";
import PreguntaCampos, { TIPOS_CON_CAMPOS, TablaEscala, BotonesEspeciales } from "../../components/PreguntaCampos";
import CompartirEnlace from "../../components/CompartirEnlace";
import ConsentimientoPanel from "../../components/ConsentimientoPanel";
import { useTenant } from "../../components/TenantProvider";

// Resultados con los que se puede cerrar una llamada sin terminar la encuesta.
const ETIQUETAS_CIERRE = {
  parcial: "Parcial (se cortó o retiró el consentimiento)",
  cita: "Cita / volver a llamar",
  no_contesta: "No contesta (timbra y nadie atiende)",
  no_contacto: "No contacto (apagado, fuera de servicio, buzón)",
  no_interesado: "No interesado (lo dice explícitamente)",
  numero_incorrecto: "Número incorrecto",
  informante_no_autorizado: "Informante no autorizado",
  fuera_universo: "Fuera del universo",
  primera_llamada: "Primera llamada (presentación del estudio)",
  correo_enviado: "Correo enviado",
  esperando_correo: "Esperando respuesta de correo",
  whatsapp_enviado: "WhatsApp enviado",
  contacto_derivado: "Nos dieron otro contacto (llamar a esa persona)",
  enlace_enviado: "Enlace enviado (lo llena el encuestado)",
};

function armarGuion(texto, valores) {
  if (!texto) return "";
  return texto
    .replaceAll("{{ENCUESTADOR}}", valores.encuestador || "—")
    .replaceAll("{{NOMBRE}}", valores.nombre || "—")
    .replaceAll("{{SUCURSAL}}", valores.sucursal || "—")
    .replaceAll("{{FECHA}}", valores.fecha || "—");
}

function formatFecha(valor) {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return valor;
  return fecha.toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function obtenerEtiquetasEscala(textoPregunta = "") {
  const lower = textoPregunta.toLowerCase();
  if (lower.includes("recomendaría") || lower.includes("recomendar")) {
    return { min: "1 - Menos recomendado", max: "10 - Más recomendado" };
  }
  if (lower.includes("satisfecho") || lower.includes("satisfacción")) {
    return { min: "1 - Nada satisfecho", max: "10 - Muy satisfecho" };
  }
  return { min: "1 - Mínimo (Menos recomendado)", max: "10 - Máximo (Más recomendado)" };
}

const DRAFTS_KEY = "antroforms_borradores";
const ENCUESTADOR_KEY = "antroforms_encuestador";
// Borradores más viejos que esto se descartan solos (el cliente seguramente ya
// fue gestionado y la lista crecería sin límite en el navegador).
const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
// Tiempo máximo de espera al enviar una encuesta antes de ofrecer reintentar.
const ENVIO_TIMEOUT_MS = 30_000;

function getBorradoresFromStorage() {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const limite = Date.now() - DRAFT_TTL_MS;
    const vigentes = list.filter((b) => !b.updatedAt || new Date(b.updatedAt).getTime() > limite);
    if (vigentes.length !== list.length) localStorage.setItem(DRAFTS_KEY, JSON.stringify(vigentes));
    return vigentes;
  } catch (err) {
    console.error("Error leyendo borradores de localStorage:", err);
    return [];
  }
}

function leerEncuestadorRecordado() {
  try {
    return localStorage.getItem(ENCUESTADOR_KEY) || "";
  } catch {
    return "";
  }
}

function recordarEncuestador(id) {
  try {
    if (id) localStorage.setItem(ENCUESTADOR_KEY, id);
    else localStorage.removeItem(ENCUESTADOR_KEY);
  } catch {
    // Almacenamiento bloqueado (modo privado): solo se pierde la comodidad.
  }
}

// Espera máxima de una lectura (búsqueda, cliente, listas) antes de darla por fallida.
const LECTURA_TIMEOUT_MS = 15_000;

// fetch que manda al login si la sesión expiró en vez de mostrar listas vacías. Con
// límite de espera (una red o un servidor lento no deja la pantalla colgada) y, si se
// piden, reintentos ante cortes de red o errores del servidor. Una cancelación del
// llamador (options.signal) llega como AbortError; el límite, como TimeoutError.
async function fetchSesion(url, options = {}, onExpirada, { timeoutMs = LECTURA_TIMEOUT_MS, reintentos = 0 } = {}) {
  const externo = options.signal;
  for (let intento = 0; ; intento++) {
    const controller = new AbortController();
    const cortar = () => controller.abort();
    if (externo?.aborted) controller.abort();
    else externo?.addEventListener("abort", cortar, { once: true });
    const limite = setTimeout(cortar, timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (res.status === 401) {
        onExpirada();
        throw new Error("Sesión expirada");
      }
      if (res.status < 500 || intento >= reintentos) return res;
    } catch (err) {
      if (externo?.aborted || err.message === "Sesión expirada") throw err;
      if (intento >= reintentos) {
        if (controller.signal.aborted) {
          const timeout = new Error("El servidor tardó demasiado en responder");
          timeout.name = "TimeoutError";
          throw timeout;
        }
        throw err;
      }
    } finally {
      clearTimeout(limite);
      externo?.removeEventListener("abort", cortar);
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** intento));
  }
}

// Estados de Twenty con los que no se debe encuestar (mismos que excluye el buscador).
function estadoNoContactar(status, excluidos) {
  const s = String(status || "").trim().toUpperCase().replace(/ /g, "_");
  const lista = excluidos || ["NO_LLAMAR", "YA_LE_REALIZARON_LA_ENCUESTA"];
  return lista.includes(s) ? s : null;
}

function saveBorradorToStorage(borrador) {
  if (typeof window === "undefined" || !borrador || !borrador.id) return;
  try {
    const list = getBorradoresFromStorage();
    const existingIndex = list.findIndex((b) => b.id === borrador.id);
    const updatedBorrador = { ...borrador, updatedAt: new Date().toISOString() };
    if (existingIndex >= 0) {
      list[existingIndex] = updatedBorrador;
    } else {
      list.unshift(updatedBorrador);
    }
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(list));
  } catch (err) {
    console.error("Error guardando borrador en localStorage:", err);
  }
}

function deleteBorradorFromStorage(id) {
  if (typeof window === "undefined" || !id) return;
  try {
    const list = getBorradoresFromStorage();
    const filtered = list.filter((b) => b.id !== id);
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(filtered));
  } catch (err) {
    console.error("Error eliminando borrador de localStorage:", err);
  }
}

const PASOS = [
  { key: "encuestador", label: "Encuestador" },
  { key: "cliente", label: "Cliente" },
  { key: "cuestionario", label: "Cuestionario" },
];

// Círculo rojo que marca el dato de corte y laminado del cliente.
function PuntoRojo({ tamano = 9 }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: tamano,
        height: tamano,
        borderRadius: "50%",
        background: "#dc2626",
        marginRight: 6,
        verticalAlign: "middle",
      }}
    />
  );
}

function Stepper({ paso }) {
  const indiceActual = PASOS.findIndex((p) => p.key === paso);
  return (
    <div className="stepper">
      {PASOS.map((p, i) => (
        <div key={p.key} style={{ display: "flex", alignItems: "center" }}>
          <div className={`stepper-item${i === indiceActual ? " active" : i < indiceActual ? " done" : ""}`}>
            <span className="stepper-dot">{i < indiceActual ? "✓" : i + 1}</span>
            {p.label}
          </div>
          {i < PASOS.length - 1 && <div className={`stepper-line${i < indiceActual ? " done" : ""}`} />}
        </div>
      ))}
    </div>
  );
}

export default function EncuestaPage() {
  const tenant = useTenant();
  const router = useRouter();
  const [step, setStep] = useState("encuestador");

  const [encuestadores, setEncuestadores] = useState([]);
  const [encuestadorId, setEncuestadorId] = useState("");
  const [borradores, setBorradores] = useState([]);

  const [cuestionario, setCuestionario] = useState(null);
  const [cargandoCuestionario, setCargandoCuestionario] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");

  const [query, setQuery] = useState("");
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState("");
  const [twentyCaido, setTwentyCaido] = useState(false);
  // Mes de gestión activo (lo decide el servidor, ver lib/gestion.js): el único
  // cuyos clientes se buscan y se pueden encuestar.
  const [mesesPermitidos, setMesesPermitidos] = useState([]);
  const [cliente, setCliente] = useState(null);
  // Id del cliente abierto, para descartar respuestas de un refresco que llegue
  // cuando el encuestador ya cambió de cliente.
  const clienteAbiertoRef = useRef(null);
  const [respuestas, setRespuestas] = useState({});
  const [indice, setIndice] = useState(0);
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [erroresValidacion, setErroresValidacion] = useState([]);
  // Cliente con todas las preguntas obligatorias (tenant.avanceObligatorio): aviso al
  // intentar pasar a la siguiente sin responder la actual.
  const [avisoAvance, setAvisoAvance] = useState("");

  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState(null);
  const [resultadoFinal, setResultadoFinal] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const [mostrarGuion, setMostrarGuion] = useState(true);
  const [sinConexion, setSinConexion] = useState(false);
  const [cierreElegido, setCierreElegido] = useState("");
  // Encuesta a medias del cliente que se retomó desde el servidor (parcial o cita).
  const [retomada, setRetomada] = useState(null);

  function sesionExpirada() {
    router.replace("/login?next=/encuesta");
  }

  // Aviso de conexión: el encuestador sabe que el problema es su red y que puede
  // seguir llenando (el borrador se guarda en el dispositivo).
  useEffect(() => {
    const actualizar = () => setSinConexion(!navigator.onLine);
    actualizar();
    window.addEventListener("online", actualizar);
    window.addEventListener("offline", actualizar);
    return () => {
      window.removeEventListener("online", actualizar);
      window.removeEventListener("offline", actualizar);
    };
  }, []);

  useEffect(() => {
    // Una respuesta de error (p. ej. la base de datos no responde) no es una lista
    // vacía: se avisa al encuestador en vez de decir que no hay encuestadores.
    const comoJson = async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      return d;
    };
    fetchSesion("/api/encuestadores", undefined, sesionExpirada, { reintentos: 2 })
      .then(comoJson)
      .then((d) => {
        const activos = (d.encuestadores || []).filter((e) => e.activo);
        setEncuestadores(activos);
        // Recordar al encuestador del dispositivo: no tiene que elegirse en cada recarga.
        const recordado = leerEncuestadorRecordado();
        if (recordado && activos.some((e) => e.id === recordado)) {
          setEncuestadorId(recordado);
          setStep((prev) => (prev === "encuestador" ? "cliente" : prev));
        }
      })
      .catch((err) => {
        if (err.message !== "Sesión expirada") {
          setErrorCarga("No se pudo cargar la lista de encuestadores: el sistema no logra conectarse con la base de datos. Avisa al administrador y vuelve a intentar en unos minutos.");
        }
      });
    fetchSesion("/api/clientes/meses", undefined, sesionExpirada, { reintentos: 2 })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.mesesHabilitados) && d.mesesHabilitados.length) setMesesPermitidos(d.mesesHabilitados);
        else if (d.mesActivo) setMesesPermitidos([d.mesActivo]);
      })
      .catch(() => {});
    fetchSesion("/api/cuestionarios/activo", undefined, sesionExpirada, { reintentos: 2 })
      // 404 = no hay cuestionario activo (se muestra como tal, no como error de conexión).
      .then((r) => (r.status === 404 ? {} : comoJson(r)))
      .then((d) => setCuestionario(d.preguntas ? d : null))
      .catch((err) => {
        if (err.message !== "Sesión expirada") setErrorCarga("No se pudo cargar el cuestionario. Revisa tu conexión y recarga.");
      })
      .finally(() => setCargandoCuestionario(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (query.trim().length < 3) {
      setResultados([]);
      setErrorBusqueda("");
      return;
    }
    setBuscando(true);
    // Cancela búsquedas anteriores: sin esto una respuesta lenta de una búsqueda
    // vieja podía pisar los resultados de lo último que se tecleó.
    const controller = new AbortController();
    const t = setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim() });
      fetchSesion(`/api/clientes/search?${params.toString()}`, { signal: controller.signal }, sesionExpirada)
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || "Error en la búsqueda");
          setResultados(d.results || []);
          if (Array.isArray(d.mesesPermitidos) && d.mesesPermitidos.length) setMesesPermitidos(d.mesesPermitidos);
          setTwentyCaido(d.twentyDisponible === false ? d.twentyMotivo || "error" : false);
          setErrorBusqueda("");
        })
        .catch((err) => {
          if (err.name === "AbortError" || err.message === "Sesión expirada") return;
          setResultados([]);
          setErrorBusqueda(
            err.name === "TimeoutError"
              ? "La búsqueda tardó demasiado. Intenta de nuevo."
              : "No se pudo buscar. Revisa tu conexión e intenta de nuevo."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setBuscando(false);
        });
    }, 300);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Cargar borradores cuando cambia el encuestador
  useEffect(() => {
    if (encuestadorId) {
      const list = getBorradoresFromStorage();
      setBorradores(list.filter((b) => b.encuestadorId === encuestadorId));
    } else {
      setBorradores([]);
    }
  }, [encuestadorId, step]);

  // Auto-guardar borrador al cambiar respuestas o índice
  useEffect(() => {
    if (step === "cuestionario" && activeDraftId && cliente && cuestionario) {
      saveBorradorToStorage({
        id: activeDraftId,
        encuestadorId,
        cuestionarioId: cuestionario.id,
        cliente,
        respuestas,
        indice,
      });
    }
  }, [respuestas, indice, step, activeDraftId, cliente, cuestionario, encuestadorId]);

  const preguntaOriginal = cuestionario?.preguntas?.[indice];
  // Texto, ayuda y opciones según la ruta (config.variantes, ver lib/encuesta-logica.js).
  const preguntaActual = useMemo(
    () => preguntaParaMostrar(preguntaOriginal, cuestionario?.preguntas, respuestas, cliente, { semilla: cliente?.id_twenty }),
    [preguntaOriginal, cuestionario, respuestas, cliente]
  );

  const autoRespuestas = useMemo(
    () => (cuestionario ? evaluarAutoRespuestas(cuestionario.preguntas, cliente, respuestas) : {}),
    [cuestionario, cliente, respuestas]
  );
  // Preguntas que "No aplican por ruta" (saltos del cuestionario): la navegación
  // las pasa de largo. La N/A por dato del cliente (P7 de EDIMCA) sí se muestra.
  // Las calculadas (tipo de persona, ruta) tampoco se visitan: se muestran arriba.
  const fueraDeRuta = useMemo(
    () => (cuestionario ? preguntasFueraDeRuta(cuestionario.preguntas, respuestas, cliente) : new Set()),
    [cuestionario, respuestas, cliente]
  );
  const esSaltoDeRuta = (p) => fueraDeRuta.has(p?.id) || Array.isArray(p?.config?.calculo);
  // N/A visible: dato del cliente faltante (P7 de EDIMCA) o fuera de la ruta. Una
  // indicación que sí aplica no lleva respuesta, pero no es N/A.
  const esNoAplica = (p) => fueraDeRuta.has(p.id) || (autoRespuestas[p.id] === NA && p.tipo !== "informativa");
  // ¿Este cuestionario usa la regla de corte y laminado de EDIMCA (dato TOTAL)?
  const usaCorte = Boolean(cuestionario?.preguntas?.some((p) => p.condicion?.campo === "total"));
  // ¿Falta responder esta pregunta? (las que no aplican, las indicaciones y las
  // calculadas no cuentan).
  const faltaResponder = (p) =>
    Boolean(p) && !esSaltoDeRuta(p) && !esNoAplica(p) && p.tipo !== "informativa" && !respuestaCompleta(p, respuestas[p.id], cliente);
  // Con avance obligatorio solo se puede ir hasta la primera pregunta sin responder.
  const primeraPendiente = useMemo(() => {
    if (!tenant.avanceObligatorio || !cuestionario) return Infinity;
    const i = cuestionario.preguntas.findIndex((p) => faltaResponder(p));
    return i === -1 ? Infinity : rangoGrupo(cuestionario.preguntas, i).inicio;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant.avanceObligatorio, cuestionario, respuestas, cliente, fueraDeRuta, autoRespuestas]);
  const MENSAJE_OBLIGATORIA = "Responda esta pregunta para continuar. Si el socio no sabe o no quiere responder, use «No sabe» o «Prefiere no responder».";
  // Una pantalla es una pregunta, o una tabla de afirmaciones (config.grupo).
  function siguienteIndice(desde, paso) {
    return siguientePantalla(cuestionario?.preguntas, desde, paso, esSaltoDeRuta);
  }
  const inicioPantalla = (i) => rangoGrupo(cuestionario?.preguntas, i).inicio;
  const rangoActual = rangoGrupo(cuestionario?.preguntas, indice);
  const preguntasPantalla = (cuestionario?.preguntas || []).slice(rangoActual.inicio, rangoActual.fin + 1);
  const esTabla = Boolean(preguntaOriginal?.config?.grupo);
  const faltaPantalla = () => preguntasPantalla.some((p) => faltaResponder(p));

  function elegirEncuestador(id) {
    setEncuestadorId(id);
    recordarEncuestador(id);
    const list = getBorradoresFromStorage();
    setBorradores(list.filter((b) => b.encuestadorId === id));
    setStep("cliente");
  }

  function cambiarEncuestador() {
    recordarEncuestador("");
    setEncuestadorId("");
    setStep("encuestador");
  }

  // Trae los datos vigentes del cliente (Twenty en ese momento, o la copia local)
  // y reajusta las preguntas que dependen de ellos: si el TOTAL apareció después
  // de la búsqueda o del borrador, la pregunta de corte y laminado vuelve a quedar
  // habilitada en vez de seguir omitida.
  async function refrescarCliente(id) {
    clienteAbiertoRef.current = id;
    try {
      const res = await fetchSesion(`/api/clientes/${id}`, {}, sesionExpirada);
      if (!res.ok) return;
      const { cliente: vigente } = await res.json();
      if (!vigente || clienteAbiertoRef.current !== id) return;
      setCliente((actual) => (actual?.id_twenty === id ? { ...actual, ...vigente } : actual));
      setRespuestas((prev) => reconciliarAutoRespuestas(cuestionario?.preguntas, vigente, prev));
    } catch {
      // Sin conexión o sesión expirada: se sigue con los datos que ya había.
    }
  }

  function elegirCliente(c) {
    // Su PDV ya cumplió la meta del mes: se muestra pero no se encuesta.
    if (c.meta_alcanzada) return;
    setCliente(c);
    refrescarCliente(c.id_twenty);
    // Datos de la base que se proponen como respuesta (p. ej. el representante legal como
    // nombre del encuestado); el encuestador los confirma o cambia.
    const iniciales = reconciliarAutoRespuestas(cuestionario?.preguntas, c, prellenarRespuestas(cuestionario?.preguntas, c, {}));
    setRespuestas(iniciales);
    setIndice(0);
    const newDraftId = `draft_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    setActiveDraftId(newDraftId);
    setErroresValidacion([]);
    setErrorEnvio(null);
    setRetomada(null);
    setStep("cuestionario");
    if (tenant.retomarParciales) retomarParcial(c);

    saveBorradorToStorage({
      id: newDraftId,
      encuestadorId,
      cuestionarioId: cuestionario?.id,
      cliente: c,
      respuestas: iniciales,
      indice: 0,
    });
  }

  // Si la última gestión del cliente quedó sin terminar (parcial, cita, correo…), se cargan sus
  // respuestas para seguir donde quedó (otro día, otra persona, otro dispositivo).
  async function retomarParcial(c) {
    const id = c.id_twenty;
    try {
      const res = await fetchSesion(`/api/clientes/${id}/retomar`, {}, sesionExpirada);
      if (!res.ok) return;
      const { encuesta } = await res.json();
      if (!encuesta || clienteAbiertoRef.current !== id) return;
      const previas = encuesta.respuestas || {};
      const preguntas = cuestionario?.preguntas || [];
      // Lo que el encuestador ya marcó en esta sesión tiene prioridad (no los N/A
      // automáticos, que se recalculan con las respuestas retomadas).
      setRespuestas((prev) => {
        const propias = Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== NA));
        return reconciliarAutoRespuestas(preguntas, c, { ...previas, ...propias });
      });
      const primera = preguntas.findIndex(
        (p) => !(p.id in previas) && !p.mostrar_si && !p.config?.opcional && p.tipo !== "informativa" && !Array.isArray(p.config?.calculo)
      );
      // Si la sección empieza con una indicación (S5, S4…), se retoma desde ella.
      let desde = primera;
      while (desde > 0 && preguntas[desde - 1].tipo === "informativa" && preguntas[desde - 1].bloque === preguntas[primera].bloque) desde--;
      if (primera > 0) setIndice(rangoGrupo(preguntas, desde).inicio);
      setRetomada({ ...encuesta, total: Object.keys(previas).length });
    } catch {
      // Sin conexión: se empieza desde cero, como antes.
    }
  }

  function continuarBorrador(b) {
    setCliente(b.cliente);
    // El borrador guarda la foto del cliente de cuando se abrió: se reajusta ya
    // con esa foto y luego con los datos vigentes.
    setRespuestas(reconciliarAutoRespuestas(cuestionario?.preguntas, b.cliente, b.respuestas || {}));
    if (b.cliente?.id_twenty) refrescarCliente(b.cliente.id_twenty);
    setIndice(inicioPantalla(Math.min(b.indice || 0, Math.max(0, (cuestionario?.preguntas?.length || 1) - 1))));
    setActiveDraftId(b.id);
    setErroresValidacion([]);
    setErrorEnvio(null);
    setStep("cuestionario");
  }

  function eliminarBorradorHandler(e, bId) {
    e.stopPropagation();
    if (!window.confirm("¿Descartar este borrador? Se perderán las respuestas guardadas.")) return;
    deleteBorradorFromStorage(bId);
    setBorradores((prev) => prev.filter((b) => b.id !== bId));
  }

  function descartarBorradorActivo() {
    if (activeDraftId) deleteBorradorFromStorage(activeDraftId);
    nuevaEncuesta();
  }

  function actualizarRespuesta(preguntaId, nuevoValor) {
    setAvisoAvance("");
    // Cada respuesta puede cambiar la ruta: se recalculan las preguntas calculadas y
    // las que dejan (o vuelven a) aplicar.
    setRespuestas((prev) => {
      const nuevas = { ...prev };
      if (nuevoValor === undefined) delete nuevas[preguntaId];
      else nuevas[preguntaId] = nuevoValor;
      return reconciliarAutoRespuestas(cuestionario?.preguntas, cliente, nuevas);
    });
    setErroresValidacion((prev) => prev.filter((e) => e.preguntaId !== preguntaId));
  }

  function manejarSubmit() {
    if (!cuestionario || !cliente || enviando || cliente.meta_alcanzada) return;
    const envio = prepararEnvio(cuestionario.preguntas, respuestas, cliente);

    if (!envio.valido) {
      setErroresValidacion(envio.errores);
      return;
    }

    setErroresValidacion([]);
    enviar(envio);
  }

  // Cerrar la llamada sin terminar (parcial, cita, no contacto…): se guarda lo
  // respondido hasta ahora con el resultado elegido.
  function cerrarLlamada() {
    if (!cuestionario || !cliente || enviando || !cierreElegido) return;
    if (!window.confirm(`¿Cerrar la llamada como "${ETIQUETAS_CIERRE[cierreElegido]}"? Se guardará lo respondido hasta ahora.`)) return;
    const envio = prepararEnvio(cuestionario.preguntas, respuestas, cliente, { cierre: cierreElegido });
    if (!envio.valido) {
      setErroresValidacion(envio.errores);
      return;
    }
    enviar(envio, cierreElegido);
  }

  async function enviar(envio, cierre = null) {
    setEnviando(true);
    setErrorEnvio(null);
    // Sin límite, un servidor lento dejaba "Guardando respuesta…" para siempre y había
    // que salir y volver a entrar. Reintentar es seguro: el idempotency_key evita duplicados.
    const controller = new AbortController();
    const limite = setTimeout(() => controller.abort(), ENVIO_TIMEOUT_MS);

    try {
      const res = await fetch("/api/encuestas", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuestionario_id: cuestionario.id,
          cliente_twenty_id: cliente.id_twenty,
          encuestador_id: encuestadorId,
          // El id del borrador identifica este envío: si se reintenta (doble clic,
          // corte de red), el servidor devuelve la misma encuesta sin duplicarla.
          idempotency_key: activeDraftId,
          respuestas: envio.respuestas,
          ...(cierre ? { cierre } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        // El borrador NO se borra: el trabajo del encuestador se conserva para reintentar.
        if (res.status === 401) {
          setErrorEnvio({
            tipo: "sesion",
            mensaje: "Tu sesión expiró. Vuelve a iniciar sesión: el borrador quedó guardado en este dispositivo.",
          });
        } else if (data.code === "YA_ENCUESTADO" || data.code === "MES_NO_PERMITIDO" || data.code === "META_ALCANZADA") {
          setErrorEnvio({ tipo: "duplicado", mensaje: data.error });
        } else if (data.code === "CONSENTIMIENTO_PENDIENTE") {
          setErrorEnvio({ tipo: "revisar", mensaje: data.error });
        } else if (data.code === "RESPUESTAS_INVALIDAS") {
          // P. ej. la pregunta de corte y laminado quedó omitida con datos viejos del
          // cliente: se traen los vigentes (la reactiva) y se dice qué falta.
          refrescarCliente(cliente.id_twenty);
          const faltan = (data.errores || []).map((e) => e.mensaje).join(" ");
          setErrorEnvio({ tipo: "revisar", mensaje: faltan || data.error });
        } else if (data.code === "CUESTIONARIO_DESACTUALIZADO") {
          setErrorEnvio({ tipo: "recargar", mensaje: data.error });
        } else {
          setErrorEnvio({ tipo: "reintentar", mensaje: data.error || `Error del servidor (${res.status}).` });
        }
        return;
      }

      const completada = data.completada ?? envio.completada;
      setResultadoFinal({
        completada,
        id: data.id,
        status: data.status,
        resultado: data.resultado ?? envio.resultado ?? null,
        duplicada: data.duplicada,
      });

      // Solo con confirmación del servidor se elimina el borrador local.
      if (activeDraftId) {
        deleteBorradorFromStorage(activeDraftId);
        setActiveDraftId(null);
      }
      setStep("fin");
    } catch (err) {
      setErrorEnvio({
        tipo: "reintentar",
        mensaje:
          err.name === "AbortError"
            ? "El servidor tardó demasiado en responder. El borrador está guardado; vuelve a intentar el envío (no se duplicará)."
            : "No hubo conexión con el servidor. El borrador está guardado; vuelve a intentar el envío.",
      });
    } finally {
      clearTimeout(limite);
      setEnviando(false);
    }
  }

  function nuevaEncuesta() {
    clienteAbiertoRef.current = null;
    setStep("cliente");
    setCliente(null);
    setQuery("");
    setResultados([]);
    setRespuestas({});
    setCierreElegido("");
    setRetomada(null);
    setIndice(0);
    setActiveDraftId(null);
    setErroresValidacion([]);
    setErrorEnvio(null);
    setResultadoFinal(null);
    setCopiado(false);
  }

  async function copiarEtiqueta() {
    const texto = cliente?.etiqueta || "";
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const area = document.createElement("textarea");
      area.value = texto;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  const corteInfoActual = useMemo(() => {
    if (!cuestionario) return { cortada: false };
    return evaluarCortePrematuro(cuestionario.preguntas, respuestas, cliente);
  }, [cuestionario, respuestas, cliente]);

  // El progreso solo cuenta las preguntas que realmente hay que hacer: las N/A
  // automáticas y las que quedan fuera por un corte no restan (antes nunca se
  // llegaba al 100% si el cliente no tenía servicio de corte).
  const progreso = useMemo(() => {
    if (!cuestionario) return 0;
    const aplicables = cuestionario.preguntas
      .slice(0, corteInfoActual.cortada ? corteInfoActual.indiceCorte : undefined)
      .filter((p) => autoRespuestas[p.id] !== NA);
    if (aplicables.length === 0) return 100;
    const respondidas = aplicables.filter((p) => respuestaCompleta(p, respuestas[p.id], cliente)).length;
    return Math.round((respondidas / aplicables.length) * 100);
  }, [respuestas, cuestionario, autoRespuestas, corteInfoActual]);

  const nombreEncuestador = encuestadores.find((e) => e.id === encuestadorId)?.nombre || "";
  // Además de {{NOMBRE}}, {{ENCUESTADOR}}…, el guion puede usar cualquier dato del
  // listado del cliente ({{representante_legal}} en PUCE).
  const guionApertura = cuestionario
    ? textoConDatos(
        armarGuion(cuestionario.guion_apertura, {
          encuestador: nombreEncuestador,
          nombre: cliente?.nombre,
          sucursal: cliente?.pdv,
          fecha: formatFecha(cliente?.fecha_atencion),
        }),
        cliente
      )
    : "";

  return (
    <div className="container">
      <h1 className="page-title">{tenant.id === "edimca" ? "Encuesta de satisfacción" : "Levantar encuesta"}</h1>
      <p className="page-subtitle">
        {cuestionario ? cuestionario.nombre : cargandoCuestionario ? "Cargando cuestionario…" : "No hay cuestionario activo"}
      </p>

      {step !== "fin" && <Stepper paso={step} />}

      {sinConexion && (
        <div className="validation-box" style={{ marginBottom: 16 }}>
          📡 Sin conexión a internet. Puedes seguir llenando la encuesta: el borrador se guarda en este
          dispositivo. Envíala cuando vuelva la conexión.
        </div>
      )}

      {errorCarga && (
        <div className="validation-box" style={{ marginBottom: 16 }}>
          ⚠️ {errorCarga}
        </div>
      )}

      {step === "encuestador" && (
        <div className="card pad">
          <label className="field-label">¿Quién está levantando esta encuesta?</label>
          <div className="option-list">
            {encuestadores.length === 0 && !errorCarga && (
              <div className="empty-state">No hay encuestadores activos registrados.</div>
            )}
            {encuestadores.map((e) => (
              <div key={e.id} className="option-item" onClick={() => elegirEncuestador(e.id)}>
                <div className="nombre">{e.nombre}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {step === "cliente" && (
        <div>
          {borradores.length > 0 && (
            <div className="card pad" style={{ marginBottom: 20, borderColor: "#c7d2fe", background: "#f5f7ff" }}>
              <h3 style={{ margin: "0 0 4px", fontSize: 16, color: "#3730a3" }}>
                📋 Borradores pendientes de {nombreEncuestador}
              </h3>
              <p style={{ margin: "0 0 14px", fontSize: 13, color: "#4f46e5" }}>
                Tienes encuestas iniciadas que no se han finalizado. Puedes reanudarlas o iniciar una nueva.
              </p>
              <div className="drafts-list">
                {borradores.map((b) => (
                  <div key={b.id} className="draft-item" onClick={() => continuarBorrador(b)}>
                    <div className="draft-info">
                      <div className="draft-title">
                        {b.cliente?.nombre || "Cliente sin nombre"}
                        {cuestionario && b.cuestionarioId && b.cuestionarioId !== cuestionario.id && (
                          <span style={{ marginLeft: 8, fontSize: 11, color: "#b45309" }}>(cuestionario anterior)</span>
                        )}
                        {mesesPermitidos.length > 0 && b.cliente?.mes_gestion && !mesesPermitidos.includes(String(b.cliente.mes_gestion).trim().toUpperCase()) && (
                          <span style={{ marginLeft: 8, fontSize: 11, color: "#b91c1c" }}>
                            (mes {b.cliente.mes_gestion} cerrado: ya no se puede enviar)
                          </span>
                        )}
                      </div>
                      <div className="draft-meta">
                        Código {b.cliente?.codigo_cliente || "—"} · {b.cliente?.pdv || "—"} ·{" "}
                        {b.updatedAt ? new Date(b.updatedAt).toLocaleString("es-EC") : "Reciente"}
                      </div>
                    </div>
                    <div className="draft-actions">
                      <button className="btn btn-primary" style={{ padding: "6px 12px", fontSize: 13 }}>
                        Continuar
                      </button>
                      <button
                        className="btn"
                        style={{ padding: "6px 10px", fontSize: 13, color: "#dc2626", borderColor: "#fca5a5" }}
                        onClick={(e) => eliminarBorradorHandler(e, b.id)}
                      >
                        Descartar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card pad">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Iniciar nueva encuesta</h3>
              {nombreEncuestador && (
                <span style={{ fontSize: 13, color: "#6b7280" }}>
                  Encuestador: <strong>{nombreEncuestador}</strong>{" "}
                  <button type="button" className="btn" style={{ fontSize: 12, padding: "2px 8px", marginLeft: 4 }} onClick={cambiarEncuestador}>
                    Cambiar
                  </button>
                </span>
              )}
            </div>

            <label className="field-label" style={{ marginTop: 4 }}>
              Buscar cliente por nombre, código o teléfono:
            </label>
            {mesesPermitidos.length > 0 && (
              <p style={{ margin: "0 0 8px", fontSize: 12, color: "#6b7280" }}>
                Se muestran solo clientes del mes de gestión <strong>{mesesPermitidos.join(" y ")}</strong>.
              </p>
            )}
            <input
              className="search-input"
              placeholder="Buscar cliente por nombre, código o teléfono (escribe al menos 3 caracteres)…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            {buscando && <div style={{ fontSize: 13, color: "#9ca3af", marginTop: 8 }}>Buscando…</div>}
            {errorBusqueda && !buscando && (
              <div style={{ fontSize: 13, color: "#b91c1c", marginTop: 8 }}>⚠️ {errorBusqueda}</div>
            )}
            {twentyCaido && !buscando && !errorBusqueda && (
              <div style={{ fontSize: 12.5, color: "#92400e", marginTop: 8 }}>
                {twentyCaido === "lento"
                  ? "Twenty CRM está lento y no respondió a tiempo"
                  : "No se pudo consultar Twenty CRM en este momento"}
                : los resultados vienen de la copia local, que se actualiza cada pocos minutos.
              </div>
            )}
            {resultados.length > 0 && (
              <div className="option-list" style={{ marginTop: 12 }}>
                {resultados.map((r) => {
                  const tieneCorte = tieneDatoCliente(r, "total");
                  return (
                    <div
                      key={r.id_twenty}
                      className="option-item"
                      onClick={() => elegirCliente(r)}
                      aria-disabled={r.meta_alcanzada || undefined}
                      style={r.meta_alcanzada ? { opacity: 0.6, cursor: "not-allowed", background: "#f8fafc" } : undefined}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div className="nombre">{r.nombre}</div>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          {r.meta_alcanzada ? (
                            <span
                              className="badge"
                              style={{ fontSize: 11, padding: "2px 8px", background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca", fontWeight: 700 }}
                              title="Este punto de venta ya cumplió la meta mensual de encuestas: no se pueden registrar más."
                            >
                              🔒 Meta alcanzada
                            </span>
                          ) : !usaCorte ? null : tieneCorte ? (
                            <span
                              className="badge"
                              style={{
                                background: "#ecfdf5",
                                color: "#065f46",
                                border: "1px solid #a7f3d0",
                                fontSize: 11,
                                padding: "2px 8px",
                              }}
                              title="El cliente registra servicio de corte y laminado en Twenty CRM"
                            >
                              <PuntoRojo /> Corte: {r.total} · P7 activa
                            </span>
                          ) : (
                            <span
                              className="badge"
                              style={{
                                background: "#f1f5f9",
                                color: "#64748b",
                                border: "1px solid #e2e8f0",
                                fontSize: 11,
                                padding: "2px 8px",
                              }}
                              title="Sin servicio de corte registrado. La pregunta 7 se omitirá automáticamente."
                            >
                              Sin corte · P7 N/A
                            </span>
                          )}
                          {r.status === "EFECTIVA" ? (
                            // En el buscador solo aparecen clientes SIN encuesta en la app: un
                            // EFECTIVA aquí se marcó a mano en Twenty y falta registrar la encuesta.
                            <span
                              className="badge"
                              style={{ fontSize: 11, padding: "2px 8px", background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" }}
                              title="Marcado EFECTIVA en Twenty, pero la encuesta todavía no está registrada en el sistema."
                            >
                              EFECTIVA en Twenty · falta registrar
                            </span>
                          ) : r.status ? (
                            <span className="badge badge-mode-incremental" style={{ fontSize: 11, padding: "2px 8px" }}>{r.status}</span>
                          ) : null}
                        </div>
                      </div>
                      <div className="detalle" style={{ marginTop: 6, display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                        <span>Código: <strong>{r.codigo_cliente || "—"}</strong></span>
                        <span>·</span>
                        <span>{tenant.etiquetas.grupo}: {r.pdv || "—"}</span>
                        {tenant.gestionMensual && (
                          <>
                            <span>·</span>
                            <span>Mes: <strong>{r.mes_gestion || "—"}</strong></span>
                          </>
                        )}
                        {r.telefono1 && (
                          <>
                            <span>·</span>
                            <span style={{ color: "#4f46e5", fontWeight: 600 }}>📞 {r.telefono1}</span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!buscando && !errorBusqueda && query.trim().length >= 3 && resultados.length === 0 && (
              <div className="empty-state">
                No se encontraron clientes que coincidan con la búsqueda.
              </div>
            )}
          </div>
        </div>
      )}

      {step === "cuestionario" && cuestionario && cliente && (
        <div className="card">
          <div className="client-summary">
            {/* A la vista durante toda la llamada: la encuesta queda a nombre de esta persona. */}
            <div><span>Encuestador</span><strong style={{ color: "#4338ca" }}>{nombreEncuestador || "—"}</strong></div>
            <div><span>Cliente</span>{cliente.nombre}</div>
            <div><span>Código</span>{cliente.codigo_cliente}</div>
            {cliente.telefono1 && <div><span>Teléfono</span>📞 {cliente.telefono1}</div>}
            <div><span>{tenant.etiquetas.grupo}</span>{cliente.pdv}</div>
            {cliente.intento > 0 && <div><span>Intento de llamada</span>N.º {cliente.intento}</div>}
            {tenant.gestionMensual && <div><span>Mes</span>{cliente.mes_gestion}</div>}
            {cliente.datos?.tipo_persona && (
              <div><span>Tipo de persona</span>{cliente.datos.tipo_persona}</div>
            )}
            {cliente.datos?.actividad && (
              <div><span>Actividad registrada</span>{cliente.datos.actividad}</div>
            )}
            {usaCorte && (
            <div>
              <span>Servicio de corte</span>
              {tieneDatoCliente(cliente, "total") ? (
                <span style={{ color: "#059669", fontWeight: 700 }}>
                  <PuntoRojo /> Sí ({cliente.total}) · P7 activa
                </span>
              ) : (
                <span style={{ color: "#6b7280", fontWeight: 600 }}>
                  Sin corte · P7 omitida (N/A)
                </span>
              )}
            </div>
            )}
            <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
              {tenant.enlace && (
                <CompartirEnlace
                  tenant={tenant}
                  cliente={cliente}
                  encuestadorId={encuestadorId}
                  cuestionarioId={cuestionario.id}
                  respuestas={respuestas}
                />
              )}
              <button
                className="btn"
                style={{ fontSize: 12, padding: "4px 10px" }}
                onClick={() => setStep("cliente")}
              >
                Cambiar cliente
              </button>
            </div>
          </div>

          {cuestionario.preguntas.some((p) => Array.isArray(p.config?.calculo)) && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "8px 16px 0" }}>
              {cuestionario.preguntas
                .filter((p) => Array.isArray(p.config?.calculo))
                .map((p) => {
                  const v = respuestas[p.id];
                  const etiqueta = (p.config.opciones || []).find((o) => o.valor === v)?.etiqueta || v || "—";
                  return (
                    <span key={p.id} className="badge" style={{ fontSize: 12, padding: "3px 10px", background: "#eef2ff", color: "#3730a3", border: "1px solid #c7d2fe" }}>
                      {p.texto}: <strong>{etiqueta}</strong>
                    </span>
                  );
                })}
            </div>
          )}

          <div className="pad">
            {cliente?.meta_alcanzada && (
              <div className="validation-box" style={{ marginBottom: 12 }}>
                🔒 <strong>Meta alcanzada:</strong> el PDV {cliente.pdv} ya cumplió la meta mensual de encuestas y no se
                pueden registrar más.
                <div style={{ marginTop: 8 }}>
                  <button className="btn btn-primary" style={{ fontSize: 12, padding: "4px 10px" }} onClick={descartarBorradorActivo}>
                    Descartar borrador y buscar otro cliente
                  </button>
                </div>
              </div>
            )}
            {estadoNoContactar(cliente?.status, tenant.estadosExcluidos) && (
              <div className="validation-box" style={{ marginBottom: 12 }}>
                ⚠️ En Twenty este cliente figura como <strong>{estadoNoContactar(cliente.status, tenant.estadosExcluidos)}</strong>. Verifica
                antes de continuar con la encuesta.
              </div>
            )}
            {retomada && (
              <div className="script-box" style={{ marginBottom: 12, background: "#eff6ff", borderColor: "#bfdbfe" }}>
                <span className="script-label">Encuesta retomada</span>
                Se cargaron {retomada.total} respuestas de la gestión anterior ({ETIQUETAS_CIERRE[retomada.resultado] || retomada.resultado}
                {retomada.encuestador ? `, ${retomada.encuestador}` : ""}, {new Date(retomada.fecha).toLocaleString("es-EC")}
                {retomada.ultimo_bloque ? `; quedó en ${retomada.ultimo_bloque}` : ""}). Continúe desde la primera pregunta pendiente.
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: "#6b7280", fontWeight: 600 }}>
                Progreso general ({progreso}%)
              </div>
              {activeDraftId && (
                <span style={{ fontSize: 11.5, color: "#16a34a", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
                  <span>💾</span> Borrador guardado localmente
                </span>
              )}
            </div>

            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progreso}%` }} />
            </div>

            {/* Selector directo de preguntas */}
            <div className="question-nav-bar">
              {cuestionario.preguntas.map((p, i) => {
                // Una tabla de afirmaciones tiene un solo botón (el de su primera fila).
                const rango = rangoGrupo(cuestionario.preguntas, i);
                if (rango.inicio !== i) return null;
                if (p.config?.grupo) {
                  const miembros = cuestionario.preguntas.slice(rango.inicio, rango.fin + 1);
                  const hecha = miembros.every((m) => esNoAplica(m) || respuestaCompleta(m, respuestas[m.id], cliente));
                  return (
                    <button
                      key={p.id}
                      className={`question-pill${i === indice ? " active" : ""}${hecha ? " done" : ""}`}
                      title={`${p.config.grupo}${p.bloque ? ` · ${p.bloque}` : ""} (${miembros.length} afirmaciones)`}
                      onClick={() => {
                        if (i > primeraPendiente) {
                          setIndice(primeraPendiente);
                          setAvisoAvance(MENSAJE_OBLIGATORIA);
                          return;
                        }
                        setIndice(i);
                        setAvisoAvance("");
                        setErroresValidacion([]);
                      }}
                    >
                      {p.config.grupo}
                    </button>
                  );
                }
                const esNA = esNoAplica(p);
                const numLabel = p.numero_reporte ?? (i + 1);
                const etiquetaPill = p.codigo || `P${numLabel}`;
                const esCompleta = esNA || respuestaCompleta(p, respuestas[p.id], cliente);

                return (
                  <button
                    key={p.id}
                    className={`question-pill${i === indice ? " active" : ""}${esNA ? " na" : esCompleta ? " done" : ""}`}
                    onClick={() => {
                      if (i > primeraPendiente) {
                        setIndice(primeraPendiente);
                        setAvisoAvance(MENSAJE_OBLIGATORIA);
                        return;
                      }
                      setIndice(i);
                      setAvisoAvance("");
                      setErroresValidacion([]);
                    }}
                    title={
                      esNA
                        ? p.mostrar_si
                          ? `${etiquetaPill}: No aplica por ruta`
                          : `Pregunta ${numLabel}: Omitida (N/A) - Cliente sin servicio de corte`
                        : p.bloque
                          ? `${etiquetaPill} · ${p.bloque}`
                          : `Pregunta ${numLabel}`
                    }
                  >
                    {etiquetaPill} {esNA && <span style={{ fontSize: 10, marginLeft: 2 }}>(N/A)</span>}
                  </button>
                );
              })}
            </div>

            {enviando && <div className="empty-state">Guardando respuesta…</div>}

            {/* Guión de llamada (disponible en cualquier pregunta con botón para ver/ocultar) */}
            {!enviando && guionApertura && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 4 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: 12, padding: "3px 10px", background: "#f8fafc", borderColor: "#e2e8f0" }}
                    onClick={() => setMostrarGuion(!mostrarGuion)}
                  >
                    📖 {mostrarGuion ? "Ocultar guión de llamada" : "Ver guión de llamada (speech)"}
                  </button>
                </div>
                {mostrarGuion && (
                  <div className="script-box" style={{ margin: 0, whiteSpace: "pre-line" }}>
                    <span className="script-label">Guion de apertura (léelo al cliente)</span>
                    {guionApertura}
                  </div>
                )}
              </div>
            )}

            {/* Banner si la encuesta se cortó por respuesta Negativa en filtro inicial */}
            {corteInfoActual.cortada && (
              <div className="script-box" style={{ background: "#fee2e2", borderColor: "#fca5a5", color: "#991b1b" }}>
                <span className="script-label" style={{ color: "#7f1d1d" }}>Aviso de finalización anticipada</span>
                {corteInfoActual.resultado === "rechazo"
                  ? <>No acepta participar. Agradezca y finalice: la encuesta se guardará como <strong>RECHAZO</strong>.</>
                  : <>El cliente respondió "No" en una de las preguntas de filtro. Al finalizar, la encuesta se guardará como <strong>CORTADA</strong>.</>}
              </div>
            )}

            {/* Alerta de validación si al intentar finalizar faltan respuestas */}
            {erroresValidacion.length > 0 && (
              <div className="validation-box">
                <h4 style={{ margin: "0 0 6px", fontSize: 15, color: "#991b1b" }}>
                  ⚠️ No se puede finalizar la encuesta
                </h4>
                <p style={{ margin: "0 0 8px", fontSize: 13, color: "#7f1d1d" }}>
                  Por favor completa las siguientes preguntas obligatorias antes de enviar:
                </p>
                <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13, color: "#991b1b" }}>
                  {erroresValidacion.map((err) => (
                    <li
                      key={err.preguntaId}
                      style={{ cursor: "pointer", textDecoration: "underline", marginBottom: 4 }}
                      onClick={() => {
                        setIndice(inicioPantalla(err.indice));
                        setErroresValidacion([]);
                      }}
                    >
                      {err.mensaje}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!enviando && preguntaActual && (() => {
              const esNA = esNoAplica(preguntaActual);
              const numReporte = preguntaActual.numero_reporte ?? (indice + 1);
              const etiquetaPregunta = preguntaActual.codigo || `Pregunta ${numReporte}`;

              return (
                <div style={{ marginTop: 16 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 8 }}>
                    <div style={{ fontSize: 12, textTransform: "uppercase", color: "#6b7280", fontWeight: 700 }}>
                      {esTabla ? preguntaActual.config.grupo : etiquetaPregunta}
                      {preguntaActual.bloque ? ` · ${preguntaActual.bloque}` : ""} · {esTabla
                        ? `Preguntas ${rangoActual.inicio + 1}–${rangoActual.fin + 1}`
                        : `Paso ${indice + 1}`} de {cuestionario.preguntas.length}
                    </div>
                    {preguntaActual.condicion?.campo === "total" && (
                      <div>
                        {tieneDatoCliente(cliente, "total") ? (
                          <span className="badge" style={{ background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", fontSize: 11 }}>
                            <PuntoRojo /> Servicio de corte registrado: {cliente.total}
                          </span>
                        ) : (
                          <span className="badge" style={{ background: "#f1f5f9", color: "#64748b", border: "1px solid #cbd5e1", fontSize: 11 }}>
                            ℹ️ Sin servicio de corte registrado en CRM
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <p style={{ fontSize: 17, fontWeight: 500, marginBottom: 14 }}>
                    {esTabla
                      ? preguntaActual.config.grupo_texto || ""
                      : textoConDatos(preguntaActual.texto, cliente)}
                  </p>
                  {preguntaActual.ayuda && preguntaActual.tipo !== "informativa" && !esNA && (
                    <div
                      style={{ background: "#fff7ed", border: "1px solid #fed7aa", color: "#9a3412", borderRadius: 8, padding: "8px 12px", fontSize: 13, marginBottom: 14, whiteSpace: "pre-line" }}
                    >
                      {preguntaActual.ayuda}
                    </div>
                  )}

                  {esTabla ? (
                    <TablaEscala
                      preguntas={preguntasPantalla}
                      respuestas={respuestas}
                      onChange={actualizarRespuesta}
                      faltantes={avisoAvance ? new Set(preguntasPantalla.filter(faltaResponder).map((p) => p.id)) : null}
                    />
                  ) : esNA ? (
                    <div
                      className="card pad"
                      style={{
                        background: "#f8fafc",
                        border: "1px dashed #cbd5e1",
                        textAlign: "center",
                        padding: "24px 16px",
                        margin: "16px 0",
                      }}
                    >
                      <div style={{ marginBottom: 8 }}><PuntoRojo tamano={22} /></div>
                      <h4 style={{ margin: "0 0 6px", color: "#334155", fontSize: 16 }}>
                        {preguntaActual.mostrar_si ? "No aplica por ruta" : "Pregunta omitida automáticamente (N/A)"}
                      </h4>
                      <p style={{ margin: "0 0 12px", color: "#64748b", fontSize: 14, maxWidth: 520, marginInline: "auto", lineHeight: 1.5 }}>
                        {preguntaActual.mostrar_si
                          ? "Por las respuestas anteriores o los datos del listado, esta pregunta no se hace a este socio."
                          : <>Esta pregunta sobre la calidad de piezas cortadas y laminadas solo aplica para clientes que registraron dicho servicio (columna <code>total</code> en Twenty CRM).</>}
                      </p>
                      <div style={{ display: "inline-block", padding: "6px 14px", borderRadius: 6, background: "#e2e8f0", color: "#475569", fontSize: 13, fontWeight: 600 }}>
                        ✓ Registrada como N/A — No requiere respuesta del encuestador
                      </div>
                    </div>
                  ) : (
                    <>
                      {tenant.consentimiento && preguntaActual.codigo === tenant.consentimiento.pregunta && (
                        <ConsentimientoPanel
                          bloquear={!!tenant.consentimiento.bloquear}
                          cliente={cliente}
                          encuestadorId={encuestadorId}
                          valorActual={respuestas[preguntaActual.id]}
                          alUsarFirma={(v, nombreFirma) => {
                            actualizarRespuesta(preguntaActual.id, v);
                            // Quien firma es quien responde: su nombre pasa al nombre del encuestado.
                            const pn = cuestionario.preguntas.find((p) => p.codigo === tenant.consentimiento.preguntaNombre);
                            if (pn && nombreFirma) actualizarRespuesta(pn.id, nombreFirma);
                          }}
                        />
                      )}
                      {preguntaActual.tipo === "aceptacion_si_no" && (
                        <div className="choice-row">
                          <button
                            className={`btn-choice btn-choice-yes${respuestas[preguntaActual.id] === true ? " selected" : ""}`}
                            onClick={() => actualizarRespuesta(preguntaActual.id, true)}
                          >
                            Sí
                          </button>
                          <button
                            className={`btn-choice btn-choice-no${respuestas[preguntaActual.id] === false ? " selected" : ""}`}
                            onClick={() => actualizarRespuesta(preguntaActual.id, false)}
                          >
                            No
                          </button>
                        </div>
                      )}

                      {preguntaActual.tipo === "escala_1_10" && (() => {
                        const valObj = respuestas[preguntaActual.id];
                        const cal = typeof valObj === "object" ? valObj?.calificacion : valObj;
                        const just = typeof valObj === "object" ? (valObj?.justificacion ?? "") : "";
                        const etiquetas = obtenerEtiquetasEscala(preguntaActual.texto);

                        return (
                          <div>
                            <div className="scale-grid">
                              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                                const nps = n <= 6 ? "detractor" : n <= 8 ? "passive" : "promoter";
                                return (
                                  <button
                                    key={n}
                                    className={`scale-btn ${nps}${cal === n ? " selected" : ""}`}
                                    onClick={() =>
                                      actualizarRespuesta(
                                        preguntaActual.id,
                                        preguntaActual.requiere_justificacion
                                          ? { calificacion: n, justificacion: just }
                                          : { calificacion: n }
                                      )
                                    }
                                  >
                                    {n}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Leyendas explicativas para 1 y 10 */}
                            <div className="scale-labels">
                              <span className="scale-label-min">{etiquetas.min}</span>
                              <span className="scale-label-max">{etiquetas.max}</span>
                            </div>

                            {preguntaActual.requiere_justificacion && (
                              <div style={{ marginTop: 16 }}>
                                <label className="field-label">¿Por qué? (motivo de su calificación)</label>
                                <textarea
                                  value={just}
                                  onChange={(e) =>
                                    actualizarRespuesta(preguntaActual.id, {
                                      calificacion: cal ?? null,
                                      justificacion: e.target.value,
                                    })
                                  }
                                  placeholder="Escribe el motivo de la calificación…"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {TIPOS_CON_CAMPOS.includes(preguntaActual.tipo) &&
                        // Con bloqueo, la respuesta de consentimiento la pone la firma, no el encuestador.
                        !(tenant.consentimiento?.bloquear && preguntaActual.codigo === tenant.consentimiento.pregunta) && (
                        <PreguntaCampos
                          pregunta={preguntaActual}
                          valor={respuestas[preguntaActual.id]}
                          onChange={(v) => actualizarRespuesta(preguntaActual.id, v)}
                        />
                      )}

                      {preguntaActual.tipo === "texto_abierto" && (
                        <div>
                          <textarea
                            value={typeof respuestas[preguntaActual.id] === "string" ? respuestas[preguntaActual.id] : ""}
                            onChange={(e) => actualizarRespuesta(preguntaActual.id, e.target.value)}
                            placeholder={preguntaActual.config?.opcional ? "Escribe la respuesta (opcional: puede quedar en blanco)…" : "Escribe la respuesta…"}
                          />
                          <BotonesEspeciales
                            pregunta={preguntaActual}
                            valor={respuestas[preguntaActual.id]}
                            onChange={(v) => actualizarRespuesta(preguntaActual.id, v)}
                          />
                        </div>
                      )}
                    </>
                  )}

                  {avisoAvance && (
                    <div className="validation-box" style={{ marginBottom: 12 }} role="alert">
                      {avisoAvance}
                    </div>
                  )}

                  {/* Botones de Navegación Flexible */}
                  <div className="nav-buttons-row">
                    <button
                      className="btn btn-secondary"
                      disabled={indice === 0}
                      onClick={() => {
                        setIndice((prev) => siguienteIndice(prev, -1));
                        setAvisoAvance("");
                        setErroresValidacion([]);
                      }}
                    >
                      ◀ Anterior
                    </button>

                    {siguienteIndice(indice, 1) !== indice ? (
                      <button
                        className="btn btn-secondary"
                        onClick={() => {
                          if (tenant.avanceObligatorio && faltaPantalla()) {
                            setAvisoAvance(MENSAJE_OBLIGATORIA);
                            return;
                          }
                          setAvisoAvance("");
                          setIndice((prev) => siguienteIndice(prev, 1));
                          setErroresValidacion([]);
                        }}
                      >
                        Siguiente ▶
                      </button>
                    ) : (
                      <div />
                    )}

                    <button
                      className="btn btn-primary"
                      style={{ marginLeft: "auto" }}
                      onClick={manejarSubmit}
                      disabled={enviando || cliente.meta_alcanzada}
                      title={cliente.meta_alcanzada ? "Meta alcanzada: este PDV ya no admite más encuestas" : undefined}
                    >
                      {enviando ? "Enviando…" : errorEnvio ? "Reintentar envío ✓" : "Finalizar y Enviar Encuesta ✓"}
                    </button>
                  </div>

                  {tenant.cierres?.length > 0 && (
                    <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px dashed #e2e8f0", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: 13, color: "#475569", fontWeight: 600 }}>Cerrar la llamada sin terminar:</span>
                      <select value={cierreElegido} onChange={(e) => setCierreElegido(e.target.value)} style={{ padding: "6px 8px" }}>
                        <option value="">Elegir resultado…</option>
                        {tenant.cierres.filter((c) => c !== "enlace_enviado").map((c) => (
                          <option key={c} value={c}>{ETIQUETAS_CIERRE[c] || c}</option>
                        ))}
                      </select>
                      <button className="btn" disabled={!cierreElegido || enviando} onClick={cerrarLlamada}>
                        Guardar resultado
                      </button>
                    </div>
                  )}

                  {errorEnvio && (
                    <div className="validation-box" style={{ marginTop: 16 }}>
                      <h4 style={{ margin: "0 0 6px", fontSize: 15, color: "#991b1b" }}>
                        ⚠️ La encuesta no se guardó
                      </h4>
                      <p style={{ margin: "0 0 10px", fontSize: 13, color: "#7f1d1d" }}>{errorEnvio.mensaje}</p>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {errorEnvio.tipo === "sesion" && (
                          <button className="btn btn-primary" onClick={sesionExpirada}>Iniciar sesión</button>
                        )}
                        {errorEnvio.tipo === "recargar" && (
                          <button className="btn btn-primary" onClick={() => window.location.reload()}>Recargar página</button>
                        )}
                        {errorEnvio.tipo === "duplicado" && (
                          <button className="btn btn-primary" onClick={descartarBorradorActivo}>
                            Descartar borrador y buscar otro cliente
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {step === "fin" && resultadoFinal && (
        <div className="card pad" style={{ textAlign: "center" }}>
          <div className={`result-icon-circle ${resultadoFinal.completada ? "success" : "stopped"}`}>
            {resultadoFinal.completada ? "✓" : "✕"}
          </div>
          <h2 style={{ margin: "0 0 8px" }}>
            {resultadoFinal.completada
              ? "Encuesta completada"
              : ETIQUETAS_CIERRE[resultadoFinal.resultado]
                ? "Llamada cerrada"
                : "Encuesta cortada"}
          </h2>
          <p style={{ color: "#6b7280", fontSize: 14 }}>
            {resultadoFinal.completada
              ? `Se guardó la respuesta y el estado del cliente quedó como ${tenant.estados.completada}.`
              : resultadoFinal.status === tenant.estados.rechazo
                ? `El cliente no aceptó participar: se guardó lo respondido y quedó marcado como ${tenant.estados.rechazo}.`
                : ETIQUETAS_CIERRE[resultadoFinal.resultado]
                  ? `Se guardó lo respondido con el resultado "${ETIQUETAS_CIERRE[resultadoFinal.resultado]}"${resultadoFinal.status ? ` (estado ${resultadoFinal.status} en el CRM)` : ""}.`
                  : "El cliente no continuó (no era quien realizó la compra). Se guardó lo respondido."}
          </p>
          {cuestionario?.guion_cierre && (
            <div className="script-box" style={{ textAlign: "left" }}>
              <span className="script-label">Guion de cierre (léelo al cliente)</span>
              {cuestionario.guion_cierre}
            </div>
          )}

          {cliente?.etiqueta && (
            <div className="copy-box">
              <span className="script-label" style={{ color: "#3730a3" }}>Etiqueta del cliente (para pegar donde corresponda)</span>
              <div className="copy-box-value">{cliente.etiqueta}</div>
              <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={copiarEtiqueta}>
                {copiado ? "✓ Copiado" : "Copiar"}
              </button>
            </div>
          )}

          <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={nuevaEncuesta}>
            Levantar otra encuesta
          </button>
        </div>
      )}
    </div>
  );
}
