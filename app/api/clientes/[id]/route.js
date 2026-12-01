import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/db";
import { fetchPerson, twentyConfigurado, twentyEnVivoDisponible, registrarFalloEnVivo } from "../../../../lib/twenty";
import { filaCache, upsertClientes } from "../../../../lib/clientes";
import { esUUID, errorJson, conErrores } from "../../../../lib/http";
import { mesesHabilitados, mesHabilitadoDeCliente } from "../../../../lib/gestion";
import { pdvsConMetaAlcanzada, marcarMetaAlcanzada } from "../../../../lib/meta";
import { tenant } from "../../../../lib/tenant";

export const dynamic = "force-dynamic";

const TIMEOUT_TWENTY_MS = 5000;

// Datos actuales de un cliente, al abrir (o retomar) su encuesta: se traen de
// Twenty en ese momento para que las preguntas que dependen de sus datos (TOTAL →
// corte y laminado) se decidan con la información vigente y no con la foto de la
// búsqueda o del borrador. Si Twenty no responde, se usa la copia local.
export const GET = conErrores("GET /api/clientes/[id]", async (_request, { params }) => {
  const { id } = await params;
  if (!esUUID(id)) return errorJson("Id de cliente inválido");

  const pool = getPool();
  let twentyDisponible = null;
  if (twentyConfigurado() && !twentyEnVivoDisponible()) {
    twentyDisponible = false;
  } else if (twentyConfigurado()) {
    try {
      const person = await fetchPerson(id, { timeoutMs: TIMEOUT_TWENTY_MS, reintentos: 0 });
      // Solo un registro completo reemplaza la copia local.
      if (person?.id && (person.name || person[tenant().twenty.campos.codigo_cliente])) await upsertClientes(pool, [filaCache(person)]);
      twentyDisponible = true;
    } catch (err) {
      registrarFalloEnVivo(err);
      twentyDisponible = false;
      console.warn(`Aviso: no se pudo traer de Twenty el cliente ${id}:`, err.message);
    }
  }

  const { rows } = await pool.query(
    `select id_twenty, nombre, codigo_cliente, pdv, mes_gestion, id_edimca, status, telefono1, total, fecha_atencion, etiqueta, datos
     from clientes_cache where id_twenty = $1`,
    [id]
  );
  if (!rows[0]) return errorJson("Cliente no encontrado", 404);

  // ¿Su PDV ya cumplió la meta del mes? Se revisa al abrir o retomar un borrador, para
  // no dejar llenar una encuesta que el guardado va a rechazar. Solo aplica al mes de
  // gestión activo, que es el único que se encuesta.
  let [cliente] = rows;
  // Número de intento de llamada: cada llamada cerrada (completa, rechazo, no
  // contesta, cita…) queda como una encuesta; esta es la siguiente.
  try {
    const { rows: previas } = await pool.query(
      `select count(*)::int as n from encuestas
       where cliente_twenty_id = $1 or ($2::text is not null and codigo_cliente = $2)`,
      [id, cliente.codigo_cliente]
    );
    cliente = { ...cliente, intento: previas[0].n + 1 };
  } catch (err) {
    console.error(`No se pudo contar los intentos del cliente ${id}:`, err.message);
  }
  try {
    if (!tenant().metaPorGrupo || !tenant().gestionMensual) return NextResponse.json({ cliente, twentyDisponible });
    const mesCliente = mesHabilitadoDeCliente(cliente.mes_gestion, await mesesHabilitados(pool));
    if (mesCliente) {
      const { pdvs } = await pdvsConMetaAlcanzada(mesCliente.periodo, pool);
      [cliente] = marcarMetaAlcanzada([cliente], pdvs);
    }
  } catch (err) {
    console.error(`No se pudo calcular la meta por PDV del cliente ${id}:`, err);
  }
  return NextResponse.json({ cliente, twentyDisponible });
});
