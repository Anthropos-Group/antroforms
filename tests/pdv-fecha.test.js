// Un PDV que la base trae como fecha (Excel: "25 DE JULIO" → 25/07/2026) vuelve a
// texto; los PDV normales no se tocan. MCU_SERVICIOS no sirve de respaldo: en muchas
// sucursales dice "CENTRO DE SERVICIOS COSTA/SIERRA", no el nombre del PDV.
const test = require("node:test");
const assert = require("node:assert/strict");
const { filaCache } = require("../lib/clientes");

const persona = (extra) => ({
  id: "p1",
  name: { firstName: "JUAN", lastName: "PEREZ" },
  codigoCliente: "10908",
  mesGestion: "DICIEMBRE",
  ...extra,
});
// Posiciones de la fila: 3 = PDV, 10 = etiqueta.
const PDV = 3;
const ETIQUETA = 10;

test("PDV escrito como fecha: vuelve a 'día DE mes' y se corrige la etiqueta", () => {
  const fila = filaCache(
    persona({ nombrePuntoVenta: "25/07/2026", mcuServicios: "25 DE JULIO", etiqueta: "25/07/2026-10908-JUAN PEREZ" })
  );
  assert.equal(fila[PDV], "25 DE JULIO");
  assert.equal(fila[ETIQUETA], "25 DE JULIO-10908-JUAN PEREZ");
});

test("PDV como fecha: no depende de MCU_SERVICIOS", () => {
  const fila = filaCache(persona({ nombrePuntoVenta: "25/07/2026", mcuServicios: "CENTRO DE SERVICIOS COSTA" }));
  assert.equal(fila[PDV], "25 DE JULIO");
});

test("otros formatos de fecha: día sin cero y año-mes-día", () => {
  assert.equal(filaCache(persona({ nombrePuntoVenta: "09/10/2026" }))[PDV], "9 DE OCTUBRE");
  assert.equal(filaCache(persona({ nombrePuntoVenta: "2026-07-25T00:00:00.000Z" }))[PDV], "25 DE JULIO");
});

test("PDV normal o fecha imposible: no se modifica", () => {
  const normal = filaCache(
    persona({ nombrePuntoVenta: "SHOWROOM BLUE COAST", etiqueta: "SHOWROOM BLUE COAST-10908-X" })
  );
  assert.equal(normal[PDV], "SHOWROOM BLUE COAST");
  assert.equal(normal[ETIQUETA], "SHOWROOM BLUE COAST-10908-X");
  assert.equal(filaCache(persona({ nombrePuntoVenta: "45/13/2026" }))[PDV], "45/13/2026");
});
