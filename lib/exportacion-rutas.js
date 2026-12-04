// Exportación para análisis de cuestionarios con códigos de pregunta (Cooperativa
// 23 de Julio): una fila por llamada, una columna por código, valores codificados
// y un diccionario aparte. Sin nombre ni teléfono del socio: se identifica por su
// código, como promete el consentimiento ("resultados agrupados").
//
// Valores:  NA = no aplica por ruta · NS = no sabe · NR = prefiere no responder
//           vacío = no se llegó a preguntar (llamada cerrada antes).
// Selección múltiple: una columna 1/0 por opción (A3_EMPLEO…); con NS/NR/NA,
// todas las columnas de esa pregunta llevan ese código.
const { NA } = require("./encuesta-logica");

const ETIQUETA_ESPECIAL = { NS: "No sabe", NR: "Prefiere no responder", NA: "No aplica por ruta" };

function tieneTexto(p) {
  return (p.config?.opciones || []).some((o) => o.con_texto);
}

// Columnas de datos de una pregunta: [{ key, header, pregunta, opcion? , texto? }]
function columnasDePregunta(p) {
  const opciones = p.config?.opciones || [];
  if (p.tipo === "opcion_multiple") {
    const cols = opciones.map((o) => ({ key: `${p.codigo}_${o.valor}`, header: `${p.codigo}_${o.valor}`, pregunta: p, opcion: o }));
    if (tieneTexto(p)) cols.push({ key: `${p.codigo}_TEXTO`, header: `${p.codigo}_TEXTO`, pregunta: p, texto: true });
    return cols;
  }
  const cols = [{ key: p.codigo, header: p.codigo, pregunta: p }];
  if (p.requiere_justificacion) cols.push({ key: `${p.codigo}_POR_QUE`, header: `${p.codigo}_POR_QUE`, pregunta: p, justificacion: true });
  if (tieneTexto(p)) cols.push({ key: `${p.codigo}_TEXTO`, header: `${p.codigo}_TEXTO`, pregunta: p, texto: true });
  return cols;
}

// Preguntas que van al Excel de análisis: con código, que no son indicaciones y que
// no están marcadas `config.exportar: false` (datos personales que solo sirven para
// la gestión, p. ej. nombre y teléfono del encuestado; se quedan en el CRM).
function exportable(p) {
  return p.codigo && p.tipo !== "informativa" && p.config?.exportar !== false;
}

function columnasRespuestas(preguntas) {
  return preguntas.filter(exportable).flatMap(columnasDePregunta);
}

function especialDe(valor) {
  if (valor === NA) return "NA";
  if (valor && typeof valor === "object" && (valor.especial === "NS" || valor.especial === "NR")) return valor.especial;
  return null;
}

// Valores codificados de una pregunta → { columna: valor }
function codificar(p, valor) {
  const fuera = {};
  const cols = columnasDePregunta(p);
  if (valor === undefined || valor === null) return fuera;
  const esp = especialDe(valor);
  if (esp) {
    for (const c of cols) if (!c.texto && !c.justificacion) fuera[c.key] = esp;
    return fuera;
  }
  switch (p.tipo) {
    case "opcion_multiple": {
      const lista = Array.isArray(valor) ? valor : valor.valores || [];
      for (const c of cols) if (c.opcion) fuera[c.key] = lista.includes(c.opcion.valor) ? 1 : 0;
      if (!Array.isArray(valor) && valor.texto) fuera[`${p.codigo}_TEXTO`] = valor.texto;
      return fuera;
    }
    case "opcion_unica":
      if (typeof valor === "object") {
        fuera[p.codigo] = valor.valor;
        if (valor.texto) fuera[`${p.codigo}_TEXTO`] = valor.texto;
      } else {
        fuera[p.codigo] = valor;
      }
      // Escalas cargadas como opciones (SM3 0–10): número, para poder promediar.
      // Los rangos ("0", "500_999") siguen como código de texto.
      if (p.config?.en_fila && /^\d+$/.test(String(fuera[p.codigo]))) fuera[p.codigo] = Number(fuera[p.codigo]);
      return fuera;
    case "escala":
    case "escala_1_10":
      fuera[p.codigo] = typeof valor === "object" ? valor.calificacion : valor;
      if (p.requiere_justificacion && typeof valor === "object") fuera[`${p.codigo}_POR_QUE`] = valor.justificacion || "";
      return fuera;
    case "aceptacion_si_no":
      fuera[p.codigo] = valor === true ? 1 : valor === false ? 0 : String(valor);
      return fuera;
    default:
      fuera[p.codigo] = typeof valor === "object" ? JSON.stringify(valor) : valor;
      return fuera;
  }
}

// encuestas: [{ ...metadatos, respuestas: { pregunta_id: valor crudo } }]
function filasRespuestas(preguntas, encuestas) {
  const conCodigo = preguntas.filter(exportable);
  return encuestas.map((e) => {
    const fila = {};
    for (const p of conCodigo) Object.assign(fila, codificar(p, e.respuestas?.[p.id]));
    return fila;
  });
}

// Diccionario: una fila por código de valor de cada pregunta.
function filasDiccionario(preguntas) {
  const filas = [];
  for (const p of preguntas.filter(exportable)) {
    const base = { codigo: p.codigo, bloque: p.bloque || "", pregunta: p.texto, tipo: p.tipo };
    const opciones = p.config?.opciones || [];
    if (p.tipo === "opcion_multiple") {
      for (const o of opciones) filas.push({ ...base, columna: `${p.codigo}_${o.valor}`, valor: "1 / 0", etiqueta: `${o.etiqueta} (1 = mencionada)` });
    } else if (opciones.length) {
      for (const o of opciones) filas.push({ ...base, columna: p.codigo, valor: o.valor, etiqueta: o.etiqueta });
    } else if (p.tipo === "escala") {
      const { min = 1, max = 10, etiquetas = {}, etiqueta_cero } = p.config || {};
      if (min === 0 && etiqueta_cero) {
        // El 0 no es un punto de la escala (p. ej. «sin información» en FC10): código propio.
        filas.push({ ...base, columna: p.codigo, valor: "0", etiqueta: etiqueta_cero });
        filas.push({ ...base, columna: p.codigo, valor: `1–${max}`, etiqueta: [etiquetas.uno, etiquetas.max].filter(Boolean).join(" · ") });
      } else {
        filas.push({ ...base, columna: p.codigo, valor: `${min}–${max}`, etiqueta: [etiquetas.min, etiquetas.max].filter(Boolean).join(" · ") });
      }
    } else if (p.tipo === "numero") {
      filas.push({ ...base, columna: p.codigo, valor: "número", etiqueta: p.config?.unidad || "" });
    } else {
      filas.push({ ...base, columna: p.codigo, valor: "texto", etiqueta: "" });
    }
    for (const e of ["NS", "NR", "NA"]) {
      if (e === "NA" ? p.mostrar_si : (p.config?.especiales || []).includes(e)) {
        filas.push({ ...base, columna: p.codigo, valor: e, etiqueta: ETIQUETA_ESPECIAL[e] });
      }
    }
  }
  return filas;
}

// ---------------------------------------------------------------------------
// Diccionario legible (una fila por columna del Excel): para quien no conoce los
// códigos. Cada fila trae la sección, el enunciado completo (en las tablas, el
// enunciado de la tabla + la afirmación) y todos los valores posibles en una celda.
// ---------------------------------------------------------------------------
const sinFlecha = (t) => String(t || "").replace(/\s*→.*$/, "").trim();

function valoresPosibles(p, col) {
  if (col.texto) return "Texto que anotó el encuestador al elegir «Otro».";
  if (col.justificacion) return "Texto libre: el motivo de la calificación.";
  if (col.opcion) return `1 = mencionó «${sinFlecha(col.opcion.etiqueta)}» · 0 = no lo mencionó`;
  const c = p.config || {};
  const partes = [];
  if (p.tipo === "escala") {
    const { min = 1, max = 10, etiquetas = {}, etiqueta_cero } = c;
    if (min === 0 && etiqueta_cero) {
      partes.push(`0 = ${etiqueta_cero}`);
      partes.push(`1 = ${etiquetas.uno || "mínimo"}`, `${max} = ${etiquetas.max || "máximo"}`, `(enteros de 1 a ${max})`);
    } else {
      partes.push(`${min} = ${etiquetas.min || "mínimo"}`);
      if (etiquetas.medio) partes.push(`${Math.round((min + max) / 2)} = ${etiquetas.medio}`);
      partes.push(`${max} = ${etiquetas.max || "máximo"}`, `(enteros de ${min} a ${max})`);
    }
  } else if (p.tipo === "opcion_unica") {
    for (const o of c.opciones || []) partes.push(`${o.valor} = ${sinFlecha(o.etiqueta)}`);
  } else if (p.tipo === "numero") {
    const rango = typeof c.min === "number" && typeof c.max === "number" ? ` de ${c.min} a ${c.max}` : "";
    partes.push(`Número${rango}${c.unidad ? ` (${c.unidad})` : ""}`);
  } else {
    partes.push(c.opcional ? "Texto libre (puede quedar vacío)" : "Texto libre");
  }
  for (const e of ["NS", "NR"]) if ((c.especiales || []).includes(e)) partes.push(`${e} = ${ETIQUETA_ESPECIAL[e]}`);
  if (p.mostrar_si) partes.push("NA = No aplica por ruta");
  return partes.join(" · ");
}

const TIPO_LEGIBLE = { escala: "Escala", opcion_unica: "Opción única", opcion_multiple: "Selección múltiple (1/0)", numero: "Número", texto_abierto: "Texto libre", escala_1_10: "Escala 1–10", aceptacion_si_no: "Sí / No" };

function diccionarioPorColumna(preguntas) {
  return columnasRespuestas(preguntas).map((col) => {
    const p = col.pregunta;
    const enTabla = Boolean(p.config?.grupo);
    let tipo = TIPO_LEGIBLE[p.tipo] || p.tipo;
    if (p.tipo === "escala") tipo = `Escala ${p.config?.min ?? 1}–${p.config?.max ?? 10}`;
    return {
      columna: col.header,
      seccion: p.bloque || "",
      pregunta: enTabla ? p.config.grupo_texto || "" : p.texto,
      item: enTabla ? p.texto : "",
      tipo: col.texto || col.justificacion ? "Texto libre" : tipo,
      valores: valoresPosibles(p, col),
    };
  });
}

// ---------------------------------------------------------------------------
// Registro final por empresa: cada fila del Excel es una gestión (contacto) y una
// empresa puede tener varias. Se marca UNA por empresa: la encuesta completa (la
// más reciente si hubiera más de una) o, si no hay, la última gestión.
// gestiones: [{ id, empresa, completada, created_at }] → Set de ids finales.
// ---------------------------------------------------------------------------
function registrosFinales(gestiones) {
  const mejor = new Map();
  const tiempo = (g) => new Date(g.created_at).getTime() || 0;
  for (const g of gestiones) {
    const clave = g.empresa || g.id;
    const actual = mejor.get(clave);
    if (
      !actual ||
      (Boolean(g.completada) && !actual.completada) ||
      (Boolean(g.completada) === Boolean(actual.completada) && tiempo(g) >= tiempo(actual))
    ) {
      mejor.set(clave, g);
    }
  }
  return new Set([...mejor.values()].map((g) => g.id));
}

// Valor de un dato de la base para el Excel (exportacion.datos[].formato):
// «numero» → número (vacío si no lo es) · «si_no» → 1 / 0 (vacío si no se sabe).
function formatearDato(valor, formato) {
  if (valor === null || valor === undefined || valor === "") return "";
  if (formato === "numero") {
    const n = typeof valor === "number" ? valor : Number(String(valor).replace(",", "."));
    return Number.isFinite(n) ? n : "";
  }
  if (formato === "si_no") {
    if (valor === true || valor === 1) return 1;
    if (valor === false || valor === 0) return 0;
    const t = String(valor).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
    if (["SI", "S", "1", "TRUE"].includes(t)) return 1;
    if (["NO", "N", "0", "FALSE"].includes(t)) return 0;
    return "";
  }
  return valor;
}

module.exports = { columnasRespuestas, codificar, filasRespuestas, filasDiccionario, diccionarioPorColumna, registrosFinales, formatearDato };
