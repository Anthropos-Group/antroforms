// PUCE: registro final por empresa en la exportación y perfil de empresa
// (empleados, ventas, año de constitución, exporta) para el análisis multigrupo.
process.env.TENANT = "puce";
const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const { registrosFinales, formatearDato } = require("../lib/exportacion-rutas");
const { mapearColumnas, empresaDesdeFila, perfilDesdeFila, personaTwenty, numero, entero, anio, siNo } = require("../lib/empresas");
const { tenant } = require("../lib/tenant");
const { excelPorCodigos } = require("../lib/excel-rutas");

const g = (id, empresa, completada, fecha) => ({ id, empresa, completada, created_at: new Date(fecha) });

test("registro final: la completa gana; si no hay, la última gestión", () => {
  const finales = registrosFinales([
    g("a1", "A", false, "2026-11-25T10:00:00Z"),
    g("a2", "A", true, "2026-11-26T10:00:00Z"),
    g("a3", "A", false, "2026-11-27T10:00:00Z"), // gestión posterior a la completa
    g("b1", "B", false, "2026-11-25T10:00:00Z"),
    g("b2", "B", false, "2026-11-28T10:00:00Z"),
    g("c1", "C", true, "2026-11-25T10:00:00Z"),
    g("c2", "C", true, "2026-11-29T10:00:00Z"), // dos completas: la más reciente
    g("d1", null, false, "2026-11-25T10:00:00Z"), // sin empresa: es su propio registro
  ]);
  assert.deepEqual([...finales].sort(), ["a2", "b2", "c2", "d1"]);
});

test("formato de datos de la base en el Excel", () => {
  assert.equal(formatearDato("120", "numero"), 120);
  assert.equal(formatearDato(1500000.5, "numero"), 1500000.5);
  assert.equal(formatearDato("abc", "numero"), "");
  assert.equal(formatearDato(null, "numero"), "");
  assert.equal(formatearDato("SI", "si_no"), 1);
  assert.equal(formatearDato("Sí", "si_no"), 1);
  assert.equal(formatearDato("NO", "si_no"), 0);
  assert.equal(formatearDato("quizá", "si_no"), "");
  assert.equal(formatearDato("C10,Alimentos"), "C10,Alimentos");
  assert.equal(formatearDato(undefined), "");
});

test("perfil de empresa: alias de columnas y lectura de valores", () => {
  const encabezados = ["CODIGO_EMPRESA", "RUC", "Número de empleados", "Ventas anuales", "Año de constitución", "Exporta"];
  const mapa = mapearColumnas(encabezados);
  assert.equal(mapa.empleados, "Número de empleados");
  assert.equal(mapa.ventasAnuales, "Ventas anuales");
  assert.equal(mapa.anioConstitucion, "Año de constitución");
  assert.equal(mapa.exporta, "Exporta");
  assert.equal(mapa.tipoEmpresa, undefined, "el perfil no se confunde con TAMANO");
  const fila = { CODIGO_EMPRESA: "e001", RUC: "1790012345001", "Número de empleados": "1.250", "Ventas anuales": "$ 2.345.678,90", "Año de constitución": "15/03/1998", Exporta: "Sí" };
  assert.deepEqual(perfilDesdeFila(fila, mapa), { empleados: 1250, ventasAnuales: 2345678.9, anioConstitucion: 1998, exporta: "SI" });
  assert.deepEqual(perfilDesdeFila({ ...fila, "Número de empleados": "", Exporta: "N/A" }, mapa), { ventasAnuales: 2345678.9, anioConstitucion: 1998 });
  // En la carga completa también viajan a Twenty (solo si vienen con dato).
  const persona = personaTwenty(empresaDesdeFila(fila, mapa));
  assert.equal(persona.empleados, 1250);
  assert.equal(persona.exporta, "SI");
  assert.ok(!("ventasAnuales" in personaTwenty(empresaDesdeFila({ CODIGO_EMPRESA: "E2" }, mapa))));
});

test("lectores de números, años y sí/no", () => {
  assert.equal(numero("1,234,567.89"), 1234567.89);
  assert.equal(numero("1234.5"), 1234.5);
  assert.equal(numero("2,5"), 2.5);
  assert.equal(numero(42), 42);
  assert.equal(numero("—"), null);
  assert.equal(entero("85.0"), 85);
  assert.equal(entero("-3"), null);
  assert.equal(anio(1987), 1987);
  assert.equal(anio("1987"), 1987);
  assert.equal(anio(new Date(Date.UTC(2001, 4, 2))), 2001);
  assert.equal(anio(36000), 1998, "número de serie de Excel");
  assert.equal(anio("3050"), null);
  assert.equal(anio("sin dato"), null);
  for (const v of ["SI", "si", "S", "1", "x", "Exportadora", true]) assert.equal(siNo(v), "SI", String(v));
  for (const v of ["NO", "n", "0", "No exporta", false]) assert.equal(siNo(v), "NO", String(v));
  assert.equal(siNo("talvez"), null);
});

test("configuración PUCE: perfil en Twenty, caché y exportación", () => {
  const t = tenant("puce");
  const esquema = new Map(t.esquemaTwenty.map((c) => [c.name, c.type]));
  for (const [dato, campo] of Object.entries({ empleados: "empleados", ventas_anuales: "ventasAnuales", anio_constitucion: "anioConstitucion", exporta: "exporta" })) {
    assert.equal(t.twenty.datos[dato], campo);
    assert.ok(esquema.has(campo), campo);
    const col = t.exportacion.datos.find((d) => d.dato === dato);
    assert.ok(col && col.descripcion && col.valores, `columna y diccionario de ${dato}`);
  }
  assert.equal(t.exportacion.registroFinal, true);
  for (const otro of ["edimca", "coop23dejulio"]) assert.ok(!tenant(otro).exportacion?.registroFinal, `${otro} sin cambios`);
});

test("Excel PUCE: columna REGISTRO_FINAL, hoja «Registro final» y diccionario", async () => {
  const preguntas = [{ id: "p1", orden: 1, codigo: "LM01_01", bloque: "VI", texto: "Afirmación", tipo: "escala", config: { min: 1, max: 7 }, mostrar_si: null }];
  const datos = { razon_social: "EMPRESA A S.A.", ruc: "1790000000001", empleados: 320, ventas_anuales: null, anio_constitucion: 1985, exporta: "SI" };
  const encuestas = [
    { id: "e1", created_at: new Date("2026-11-25T15:00:00Z"), completada: false, resultado: "no_contesta", codigo_cliente: "E001", pdv: "GRANDE", datos_cliente: datos, version: 1, intento: "1" },
    { id: "e2", created_at: new Date("2026-11-26T15:00:00Z"), completada: true, resultado: "completa", codigo_cliente: "E001", pdv: "GRANDE", datos_cliente: datos, version: 1, intento: "2" },
    { id: "e3", created_at: new Date("2026-11-27T15:00:00Z"), completada: false, resultado: "cita", codigo_cliente: "E002", pdv: "MEDIANA", datos_cliente: {}, version: 1, intento: "1" },
  ];
  const pool = {
    async query(sql) {
      if (/from cuestionarios/.test(sql)) return { rows: [{ id: "c1", nombre: "PUCE" }] };
      if (/from preguntas where cuestionario_id/.test(sql)) return { rows: preguntas };
      if (/from preguntas where codigo is not null/.test(sql)) return { rows: [{ id: "p1", codigo: "LM01_01" }] };
      if (/from respuestas/.test(sql)) return { rows: [{ encuesta_id: "e2", pregunta_id: "p1", valor: { calificacion: 6 } }] };
      if (/as empresa/.test(sql)) {
        return { rows: [
          { id: "e1", empresa: "T1", completada: false, created_at: encuestas[0].created_at },
          { id: "e2", empresa: "T1", completada: true, created_at: encuestas[1].created_at },
          { id: "e3", empresa: "T2", completada: false, created_at: encuestas[2].created_at },
        ] };
      }
      if (/from encuestas e/.test(sql)) return { rows: encuestas };
      throw new Error(`consulta inesperada: ${sql}`);
    },
  };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await excelPorCodigos(pool, {}));
  const filasDe = (nombre) => {
    const ws = wb.getWorksheet(nombre);
    const enc = ws.getRow(1).values.slice(1);
    const filas = [];
    ws.eachRow((row, n) => n > 1 && filas.push(Object.fromEntries(enc.map((h, i) => [h, row.values[i + 1] ?? ""]))));
    return filas;
  };
  const respuestas = filasDe("Respuestas");
  assert.deepEqual(respuestas.map((f) => f.REGISTRO_FINAL), [0, 1, 1]);
  assert.equal(respuestas[1].EMPLEADOS, 320);
  assert.equal(respuestas[1].ANIO_CONSTITUCION, 1985);
  assert.equal(respuestas[1].EXPORTA, 1);
  assert.equal(respuestas[1].VENTAS_ANUALES, "", "sin dato = vacío");
  assert.equal(respuestas[1].LM01_01, 6);
  const finales = filasDe("Registro final");
  assert.deepEqual(finales.map((f) => f.ID_LLAMADA), ["e2", "e3"], "una fila por empresa");
  const dic = wb.getWorksheet("Diccionario");
  const columnasDic = [];
  dic.eachRow((row, n) => n > 3 && columnasDic.push(row.values[2]));
  for (const c of ["REGISTRO_FINAL", "EMPLEADOS", "VENTAS_ANUALES", "ANIO_CONSTITUCION", "EXPORTA", "TIPO DE EMPRESA"]) assert.ok(columnasDic.includes(c), c);
  assert.deepEqual(columnasDic, wb.getWorksheet("Respuestas").getRow(1).values.slice(1), "el diccionario sigue el orden de las columnas");
});
