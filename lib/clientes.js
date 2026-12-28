const { computeChanges } = require("./normalize");
const { tenant, leerCampo } = require("./tenant");
const { MESES_ES } = require("./fecha");

// Excel convierte un nombre como "25 DE JULIO" en la fecha 25/07/2026. Esta función
// lo devuelve a texto ("25 DE JULIO"); null si el valor no es una fecha (día/mes/año
// o año-mes-día) con día y mes válidos.
function fechaATexto(valor) {
  const t = String(valor ?? "").trim();
  const m = /^(\d{1,2})[/-](\d{1,2})[/-]\d{2,4}$/.exec(t) || /^\d{4}-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(t);
  if (!m) return null;
  const [dia, mes] = /^\d{4}-/.test(t) ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])];
  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null;
  return `${dia} DE ${MESES_ES[mes - 1]}`;
}

function normalizedNombre(person, patch) {
  const first = patch.name?.firstName ?? person.name?.firstName ?? "";
  const last = patch.name?.lastName ?? person.name?.lastName ?? "";
  return [first, last].filter(Boolean).join(" ").trim();
}

// Convierte un registro `people` de Twenty en la fila de clientes_cache, aplicando
// las mismas reglas de limpieza que el cron (así la búsqueda en vivo no mete
// datos "sucios" en la caché aunque el cron todavía no haya corrido).
function filaCache(person, patch = computeChanges(person).patch) {
  const { campos, datos } = tenant().twenty;
  // Lo que la limpieza ya corrigió (patch) tiene prioridad sobre el valor crudo.
  const valor = (clave) => {
    const campo = campos[clave];
    if (!campo) return null;
    return patch[campo] !== undefined ? patch[campo] : leerCampo(person, campo);
  };
  const datosCliente = {};
  for (const [clave, campo] of Object.entries(datos || {})) {
    const v = patch[campo] !== undefined ? patch[campo] : leerCampo(person, campo);
    datosCliente[clave] = v === undefined ? null : v;
  }
  const texto = (v) => (v === null || v === undefined ? null : String(v));
  // Un PDV que llega como fecha (error de Excel en la carga) se devuelve a texto; la
  // etiqueta, que empieza con el PDV, se corrige igual.
  let grupo = texto(valor("grupo"));
  let etiqueta = texto(valor("etiqueta"));
  const nombreGrupo = tenant().twenty.grupoFechaATexto ? fechaATexto(grupo) : null;
  if (nombreGrupo) {
    if (etiqueta && etiqueta.startsWith(grupo)) etiqueta = nombreGrupo + etiqueta.slice(grupo.length);
    grupo = nombreGrupo;
  }
  return [
    person.id,
    texto(valor("codigo_cliente")),
    normalizedNombre(person, patch),
    grupo,
    texto(valor("mes_gestion")),
    texto(valor("id_externo")),
    texto(valor("status")),
    texto(valor("telefono")),
    texto(valor("total")),
    texto(valor("fecha_atencion")),
    etiqueta,
    JSON.stringify(person),
    JSON.stringify(datosCliente),
  ];
}

// Upsert en lote. Si el cliente tiene un cambio de estado pendiente de enviar a
// Twenty (cola pending_twenty_sync), se conserva el estado local: de lo contrario
// la próxima búsqueda/sync traería el estado viejo de Twenty y, por ejemplo, un
// cliente que pidió NO_LLAMAR volvería a aparecer en el buscador.
//
// Concurrencia: el refresco, la limpieza nocturna y la apertura de clientes escriben
// a la vez. Las filas van ordenadas por id para que dos lotes que se cruzan tomen
// los candados en el mismo orden (sin el orden, Postgres aborta uno por deadlock).
// Una fila que no cambió no se reescribe: el refresco relee cada pasada lo
// modificado en el solape, y reescribir el JSON completo gasta disco sin motivo.
async function upsertClientes(db, filas) {
  // Clientes cuyo Twenty mezcla otros registros (p. ej. los de ejemplo que trae
  // Twenty de fábrica): solo entran a la copia local los que tienen código.
  if (tenant().twenty.requiereCodigo) filas = filas.filter((f) => f[1]);
  if (!filas.length) return;
  // Un mismo id no puede aparecer dos veces en un INSERT ... ON CONFLICT.
  const unicas = [...new Map(filas.map((f) => [f[0], f])).values()].sort((a, b) =>
    String(a[0]).localeCompare(String(b[0]))
  );

  const valores = [];
  const placeholders = unicas.map((fila) => {
    const base = valores.length;
    valores.push(...fila);
    const ps = fila.map((_, i) => `$${base + i + 1}`);
    return `(${ps.slice(0, 11).join(",")}, now(), ${ps[11]}, ${ps[12]})`;
  });

  await db.query(
    `insert into clientes_cache
       (id_twenty, codigo_cliente, nombre, pdv, mes_gestion, id_edimca, status, telefono1, total, fecha_atencion, etiqueta, synced_at, raw, datos)
     values ${placeholders.join(", ")}
     on conflict (id_twenty) do update set
       codigo_cliente = excluded.codigo_cliente,
       nombre = excluded.nombre,
       pdv = excluded.pdv,
       mes_gestion = excluded.mes_gestion,
       id_edimca = excluded.id_edimca,
       status = case
         when exists (select 1 from pending_twenty_sync p where p.cliente_twenty_id = excluded.id_twenty)
           then clientes_cache.status
         else excluded.status
       end,
       telefono1 = excluded.telefono1,
       total = excluded.total,
       fecha_atencion = excluded.fecha_atencion,
       etiqueta = excluded.etiqueta,
       synced_at = now(),
       raw = excluded.raw,
       datos = excluded.datos
     where (clientes_cache.codigo_cliente, clientes_cache.nombre, clientes_cache.pdv, clientes_cache.mes_gestion,
            clientes_cache.id_edimca, clientes_cache.status, clientes_cache.telefono1, clientes_cache.total,
            clientes_cache.fecha_atencion, clientes_cache.etiqueta, clientes_cache.raw, clientes_cache.datos)
       is distinct from
           (excluded.codigo_cliente, excluded.nombre, excluded.pdv, excluded.mes_gestion,
            excluded.id_edimca, excluded.status, excluded.telefono1, excluded.total,
            excluded.fecha_atencion, excluded.etiqueta, excluded.raw, excluded.datos)`,
    valores
  );
}

module.exports = { filaCache, upsertClientes, normalizedNombre };
