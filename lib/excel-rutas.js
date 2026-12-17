// Excel para análisis de cuestionarios con códigos (Cooperativa 23 de Julio): una
// fila por llamada, una columna por código y el diccionario de valores. Ver
// lib/exportacion-rutas.js para la codificación.
const ExcelJS = require("exceljs");
const { tenant } = require("./tenant");
const { construirFiltro, sinPrueba } = require("./reportes");
const { formatFechaHoraEcuador } = require("./fecha");
const {
  columnasRespuestas,
  filasRespuestas,
  filasDiccionario,
  diccionarioPorColumna,
  registrosFinales,
  formatearDato,
} = require("./exportacion-rutas");

const ETIQUETA_RESULTADO = {
  completa: "Completa",
  rechazo: "Rechazo",
  parcial: "Parcial",
  cita: "Cita",
  no_contesta: "No contesta",
  no_contacto: "No contacto",
  no_interesado: "No interesado",
  numero_incorrecto: "Número incorrecto",
  informante_no_autorizado: "Informante no autorizado",
  fuera_universo: "Fuera del universo",
  primera_llamada: "Primera llamada",
  correo_enviado: "Correo enviado",
  esperando_correo: "Esperando correo",
  whatsapp_enviado: "WhatsApp enviado",
  contacto_derivado: "Contacto derivado",
  enlace_enviado: "Enlace enviado",
};

// Devuelve el buffer del Excel, o null si no hay cuestionario activo.
async function excelPorCodigos(pool, filtros) {
  const { rows: cu } = await pool.query(
    `select id, nombre from cuestionarios where activo = true order by created_at desc limit 1`
  );
  if (!cu[0]) return null;
  const { rows: preguntas } = await pool.query(
    `select id, orden, codigo, bloque, texto, tipo, requiere_justificacion, config, mostrar_si
     from preguntas where cuestionario_id = $1 and activa = true order by orden`,
    [cu[0].id]
  );

  // Todas las versiones del cuestionario: al cambiarlo con encuestas ya hechas se
  // crea una versión nueva y las encuestas anteriores siguen en la suya. Las columnas
  // son las de la versión activa; las respuestas de otras versiones se ubican por
  // código de pregunta (una pregunta que ya no existe no tiene columna).
  const { where, valores } = construirFiltro(filtros);
  const { rows: encuestas } = await pool.query(
    `select e.id, e.created_at, e.completada, e.resultado, e.ultimo_bloque, e.codigo_cliente,
            enc.nombre as encuestador, cc.pdv, cc.datos as datos_cliente, c.version,
            (select count(*) from encuestas e2
              where e2.cliente_twenty_id = e.cliente_twenty_id and e2.created_at <= e.created_at) as intento
     from encuestas e
     left join encuestadores enc on enc.id = e.encuestador_id
     left join clientes_cache cc on cc.id_twenty = e.cliente_twenty_id
     left join cuestionarios c on c.id = e.cuestionario_id
     ${where}
     order by e.created_at`,
    valores
  );
  const activaPorCodigo = new Map(preguntas.filter((p) => p.codigo).map((p) => [p.codigo, p.id]));
  const { rows: todas } = await pool.query(`select id, codigo from preguntas where codigo is not null`);
  const equivalente = new Map(todas.map((p) => [p.id, activaPorCodigo.get(p.codigo) || p.id]));

  const respuestas = {};
  if (encuestas.length) {
    const { rows } = await pool.query(
      `select encuesta_id, pregunta_id, valor from respuestas where encuesta_id = any($1::uuid[])`,
      [encuestas.map((e) => e.id)]
    );
    for (const r of rows) {
      if (!respuestas[r.encuesta_id]) respuestas[r.encuesta_id] = {};
      respuestas[r.encuesta_id][equivalente.get(r.pregunta_id) || r.pregunta_id] = r.valor;
    }
  }
  const datos = filasRespuestas(preguntas, encuestas.map((e) => ({ respuestas: respuestas[e.id] || {} })));

  // Registro final por empresa (exportacion.registroFinal): se calcula sobre TODAS
  // las gestiones del estudio, no solo las del filtro, para que el 1 marque siempre
  // el mismo registro (con un filtro de fechas, la empresa puede quedar sin su 1).
  const exportacion = tenant().exportacion || {};
  let finales = null;
  if (exportacion.registroFinal) {
    const { rows } = await pool.query(
      `select id, coalesce(cliente_twenty_id::text, codigo_cliente, id::text) as empresa, completada, created_at
       from encuestas where ${sinPrueba("codigo_cliente")}`
    );
    finales = registrosFinales(rows);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = `Sistema de Encuestas ${tenant().nombre}`;
  wb.created = new Date();

  // Datos del listado que acompañan a cada encuesta (por cliente; sin configurar,
  // los de Cooperativa 23 de Julio).
  const datosListado = exportacion.datos || [
    { header: "CIUDAD", dato: "ciudad_oficina" },
    { header: "TIPO_PERSONA_LISTADO", dato: "tipo_persona" },
  ];
  const columnas = [
    { header: "ID_LLAMADA", key: "id", width: 38 },
    { header: exportacion.codigo || "CODIGO_SOCIO", key: "codigo", width: 14 },
    { header: "FECHA", key: "fecha", width: 20 },
    { header: "ENCUESTADOR", key: "encuestador", width: 20 },
    { header: tenant().etiquetas.grupo.toUpperCase(), key: "grupo", width: 16 },
    ...datosListado.map((d, i) => ({ header: d.header, key: `listado_${i}`, width: Math.max(12, d.header.length + 2) })),
    { header: "INTENTO", key: "intento", width: 9 },
    ...(finales ? [{ header: "REGISTRO_FINAL", key: "registro_final", width: 16 }] : []),
    { header: "RESULTADO", key: "resultado", width: 16 },
    { header: "ULTIMO_BLOQUE", key: "ultimo_bloque", width: 20 },
    { header: "VERSION_CUESTIONARIO", key: "version", width: 12 },
    ...columnasRespuestas(preguntas).map((c) => ({ header: c.header, key: c.key, width: Math.max(8, c.header.length + 2) })),
  ];
  const filas = encuestas.map((e, i) => ({
    id: e.id,
    codigo: e.codigo_cliente || "",
    fecha: formatFechaHoraEcuador(e.created_at),
    encuestador: e.encuestador || "",
    grupo: e.pdv || "",
    ...Object.fromEntries(datosListado.map((d, j) => [`listado_${j}`, formatearDato(e.datos_cliente?.[d.dato], d.formato)])),
    intento: Number(e.intento),
    ...(finales ? { registro_final: finales.has(e.id) ? 1 : 0 } : {}),
    resultado: e.resultado || (e.completada ? "completa" : "cortada"),
    ultimo_bloque: e.ultimo_bloque || "",
    version: e.version ?? "",
    ...datos[i],
  }));

  const agregarHoja = (nombre, lista) => {
    const ws = wb.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
    ws.columns = columnas.map((c) => ({ ...c }));
    ws.getRow(1).font = { bold: true };
    ws.addRows(lista);
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
    return ws;
  };
  const hoja = agregarHoja("Respuestas", filas);
  // Una fila por empresa, lista para el análisis (las mismas columnas).
  const hojas = [hoja];
  if (finales) hojas.push(agregarHoja("Registro final", filas.filter((f) => f.registro_final === 1)));

  if (exportacion.diccionario === "por_columna") {
    diccionarioLegible(wb, hojas, preguntas, datosListado, exportacion, Boolean(finales));
    return wb.xlsx.writeBuffer();
  }

  const dic = wb.addWorksheet("Diccionario", { views: [{ state: "frozen", ySplit: 1 }] });
  dic.columns = [
    { header: "Código", key: "codigo", width: 10 },
    { header: "Bloque", key: "bloque", width: 18 },
    { header: "Columna", key: "columna", width: 24 },
    { header: "Valor", key: "valor", width: 18 },
    { header: "Etiqueta", key: "etiqueta", width: 60 },
    { header: "Tipo", key: "tipo", width: 16 },
    { header: "Pregunta", key: "pregunta", width: 90 },
  ];
  dic.getRow(1).font = { bold: true };
  dic.addRow({
    codigo: "RESULTADO",
    columna: "RESULTADO",
    etiqueta: Object.entries(ETIQUETA_RESULTADO).map(([k, v]) => `${k} = ${v}`).join(" · "),
  });
  dic.addRow({ codigo: "—", columna: "(todas)", valor: "vacío", etiqueta: "No se llegó a preguntar (llamada cerrada antes)" });
  dic.addRows(filasDiccionario(preguntas));

  return wb.xlsx.writeBuffer();
}

// Diccionario con una fila por columna de «Respuestas» (enunciado completo y valores
// posibles en una celda) + una nota en cada encabezado con la pregunta: al pasar el
// mouse sobre LM01_01 se lee qué se preguntó. Se activa con exportacion.diccionario.
function diccionarioLegible(wb, hojas, preguntas, datosListado, exportacion, conRegistroFinal) {
  const fijas = [
    { columna: "ID_LLAMADA", pregunta: "Identificador único de la gestión (cada contacto con la empresa es una fila)." },
    { columna: exportacion.codigo || "CODIGO_SOCIO", pregunta: "Código de la empresa en la base (identifica a la empresa en todas sus gestiones)." },
    { columna: "FECHA", pregunta: "Fecha y hora de la gestión (hora de Ecuador)." },
    { columna: "ENCUESTADOR", pregunta: "Encuestador que registró la gestión." },
    {
      columna: tenant().etiquetas.grupo.toUpperCase(),
      pregunta: exportacion.grupo?.descripcion || `${tenant().etiquetas.grupo} (dato de la base).`,
      valores: exportacion.grupo?.valores || "",
    },
    ...datosListado.map((d) => ({ columna: d.header, pregunta: d.descripcion || "Dato de la base de empresas.", valores: d.valores || "" })),
    { columna: "INTENTO", pregunta: "Número de gestión con esa empresa (1 = primer contacto)." },
    ...(conRegistroFinal
      ? [{
          columna: "REGISTRO_FINAL",
          pregunta:
            "Marca una sola fila por empresa para el análisis: la encuesta completa si existe (la más reciente si hubiera más de una); si no, la última gestión. Se calcula sobre todas las gestiones del estudio. La hoja «Registro final» trae solo estas filas.",
          valores: "1 = registro final de la empresa · 0 = gestión anterior o reemplazada",
        }]
      : []),
    { columna: "RESULTADO", pregunta: "Resultado de la gestión.", valores: Object.entries(ETIQUETA_RESULTADO).map(([k, v]) => `${k} = ${v}`).join(" · ") },
    { columna: "ULTIMO_BLOQUE", pregunta: "Última sección en la que se registró una respuesta." },
    { columna: "VERSION_CUESTIONARIO", pregunta: "Versión del cuestionario con la que se registró." },
  ];
  const filas = [...fijas.map((f) => ({ seccion: "Datos de la gestión", item: "", tipo: "", valores: "", ...f })), ...diccionarioPorColumna(preguntas)];

  const dic = wb.addWorksheet("Diccionario", { views: [{ state: "frozen", ySplit: 3 }] });
  dic.columns = [
    { key: "n", width: 6 },
    { key: "columna", width: 16 },
    { key: "seccion", width: 22 },
    { key: "pregunta", width: 70 },
    { key: "item", width: 55 },
    { key: "tipo", width: 14 },
    { key: "valores", width: 80 },
  ];
  dic.getCell("A1").value = conRegistroFinal
    ? "Diccionario de datos: una fila por cada columna de las hojas «Respuestas» (una fila por gestión) y «Registro final» (una fila por empresa), en el mismo orden."
    : "Diccionario de datos: una fila por cada columna de la hoja «Respuestas», en el mismo orden.";
  dic.getCell("A1").font = { bold: true };
  dic.getCell("A2").value =
    "Celda vacía = no se llegó a esa pregunta (gestión cerrada antes). NS = No sabe · NR = Prefiere no responder · NA = No aplica por ruta: códigos, nunca valores de la escala.";
  const enc = dic.getRow(3);
  enc.values = ["N.º", "Columna", "Sección", "Pregunta (enunciado)", "Afirmación / ítem", "Tipo", "Valores posibles"];
  enc.font = { bold: true };
  filas.forEach((f, i) => {
    const row = dic.addRow({ n: i + 1, ...f });
    row.alignment = { vertical: "top", wrapText: true };
  });
  dic.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: 7 } };

  // Nota en cada encabezado de las hojas de datos con la pregunta.
  const porColumna = new Map(filas.map((f) => [f.columna, f]));
  for (const hoja of hojas) {
    hoja.getRow(1).eachCell((cell) => {
      const f = porColumna.get(String(cell.value));
      if (!f) return;
      cell.note = [f.seccion, f.pregunta, f.item && `→ ${f.item}`, f.valores && `Valores: ${f.valores}`].filter(Boolean).join("\n\n");
    });
  }
}

module.exports = { excelPorCodigos };
