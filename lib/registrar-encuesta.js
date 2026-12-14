// Registro de una encuesta (o de una gestión cerrada sin terminar): valida con las
// mismas reglas que la pantalla, guarda en una transacción con candado por cliente y
// prepara el cierre con Twenty. Lo usan POST /api/encuestas (encuestador) y el envío
// de una encuesta llenada por enlace (lib/enlaces.js), para que ambos caminos
// guarden exactamente igual.
//
// Devuelve { status, body, despues? }: `despues` (si viene) se ejecuta tras responder
// (next/server `after`) y escribe el estado en Twenty.
const { agotaAlSocio, activarReemplazos, SIN_CONTACTO } = require("./reemplazos");
const { patchEstado, twentyConfigurado, twentyEnVivoDisponible, registrarFalloEnVivo } = require("./twenty");
const { prepararEnvio } = require("./encuesta-logica");
const { esUUID } = require("./http");
const { mesesHabilitados, mesHabilitadoDeCliente } = require("./gestion");
const { metaMensual, completadasDelPdv, invalidarMeta } = require("./meta");
const { tenant } = require("./tenant");
const { camposTwentyDelCliente } = require("./respuestas-twenty");
const { configLimite, esIntento, SQL_ES_INTENTO, textoIntento, campoIntento, alcanzaLimite } = require("./intentos");

const fallo = (error, status = 400, extra = {}) => ({ status, body: { error, ...extra } });

async function cargarCuestionarioActivo(pool) {
  const { rows } = await pool.query(
    `select id from cuestionarios where activo = true order by created_at desc limit 1`
  );
  if (!rows[0]) return null;
  const { rows: preguntas } = await pool.query(
    `select id, orden, numero_reporte, texto, tipo, requiere_justificacion, condicion,
            codigo, bloque, config, mostrar_si, termina_si
     from preguntas where cuestionario_id = $1 and activa = true
     order by orden asc`,
    [rows[0].id]
  );
  return { id: rows[0].id, preguntas };
}

// body = { cuestionario_id, cliente_twenty_id, encuestador_id, respuestas, cierre?, idempotency_key? }
// esAdmin: el administrador no tiene el límite de mes de gestión ni de meta por PDV.
async function registrarEncuesta(pool, body, { esAdmin = false } = {}) {
  const { cuestionario_id, cliente_twenty_id, encuestador_id, respuestas } = body;
  // Cierre anticipado de la llamada (parcial, cita, no contacto…), si el cliente lo usa.
  const cierre = typeof body.cierre === "string" && body.cierre ? body.cierre : null;
  const idempotencyKey =
    typeof body.idempotency_key === "string" && body.idempotency_key.trim()
      ? body.idempotency_key.trim().slice(0, 100)
      : null;

  if (!esUUID(cliente_twenty_id) || !esUUID(encuestador_id) || !Array.isArray(respuestas)) {
    return fallo("Faltan campos requeridos para registrar la encuesta");
  }


  // 1. Idempotencia: el mismo envío reintentado (doble clic, red intermitente,
  //    reintento tras un error) devuelve la encuesta ya creada en vez de duplicarla.
  if (idempotencyKey) {
    const { rows } = await pool.query(
      `select id, completada from encuestas where idempotency_key = $1`,
      [idempotencyKey]
    );
    if (rows[0]) {
      return { status: 200, body: { id: rows[0].id, completada: rows[0].completada, duplicada: true } };
    }
  }

  // 2. Contexto real desde la BD (no se confía en lo que manda el navegador).
  const cuestionario = await cargarCuestionarioActivo(pool);
  if (!cuestionario) return fallo("No hay un cuestionario activo", 409);
  if (cuestionario_id && cuestionario_id !== cuestionario.id) {
    return fallo(
      "El cuestionario cambió mientras se llenaba esta encuesta. Recarga la página: el borrador se conserva.",
      409,
      { code: "CUESTIONARIO_DESACTUALIZADO" }
    );
  }

  const [{ rows: encRows }, { rows: cliRows }] = await Promise.all([
    pool.query(`select id from encuestadores where id = $1`, [encuestador_id]),
    pool.query(`select * from clientes_cache where id_twenty = $1`, [cliente_twenty_id]),
  ]);
  if (!encRows[0]) return fallo("El encuestador seleccionado no existe", 400);
  const cliente = cliRows[0];
  if (!cliente) return fallo("El cliente no existe en la base de clientes", 404);

  // El encuestador solo registra clientes del mes de gestión activo (un solo mes:
  // así un cliente repetido en dos meses no se encuesta en el registro equivocado).
  // El admin no tiene el límite.
  // Mes cuya meta por PDV se vigila (ver más abajo); null para el admin.
  let periodoMeta = null;
  const config = tenant();
  if (!esAdmin && config.gestionMensual) {
    const habilitados = await mesesHabilitados(pool);
    const mesCliente = mesHabilitadoDeCliente(cliente.mes_gestion, habilitados);
    if (!mesCliente) {
      return fallo(
        `Este cliente es del mes de gestión ${cliente.mes_gestion?.trim() || "(sin mes)"}; ahora solo se registran encuestas de ${habilitados.map((m) => m.nombre).join(" y ")}.`,
        422,
        { code: "MES_NO_PERMITIDO" }
      );
    }
    // La meta que se vigila es la del mes del cliente (noviembre reabierto cuenta
    // contra la meta de noviembre).
    periodoMeta = config.metaPorGrupo ? mesCliente.periodo : null;
  }

  // 3. Validación con las mismas reglas que la UI y cálculo del estado final.
  const idsValidos = new Set(cuestionario.preguntas.map((p) => p.id));
  const mapa = {};
  for (const r of respuestas) {
    if (r && idsValidos.has(r.pregunta_id)) mapa[r.pregunta_id] = r.valor;
  }
  if (cierre && !config.twenty.estadosCierre) {
    return fallo("Este cuestionario no admite cerrar la llamada sin terminar la encuesta", 400);
  }
  const envio = prepararEnvio(cuestionario.preguntas, mapa, cliente, { cierre });
  if (!envio.valido) {
    return fallo(
      "Faltan respuestas o hay valores inválidos. Si el cuestionario fue modificado, recarga la página (el borrador se conserva).",
      422,
      { code: "RESPUESTAS_INVALIDAS", errores: envio.errores }
    );
  }

  // 3b. Consentimiento firmado obligatorio (clientes con bloquearEncuesta): «Sí, acepta»
  //     solo vale si la última firma de la empresa es «Autorizo». Así nadie avanza la
  //     encuesta sin la firma, aunque manipule la pantalla.
  const cf = config.consentimientoFirmado;
  if (cf?.bloquearEncuesta && cf.pregunta) {
    const pci = cuestionario.preguntas.find((p) => p.codigo === cf.pregunta);
    if (pci && mapa[pci.id] === "SI") {
      const { autorizacionVigente } = require("./consentimientos");
      const firma = await autorizacionVigente(pool, cliente_twenty_id);
      if (firma?.decision !== "AUTORIZA") {
        return fallo(
          "El encuestado todavía no firmó «Autorizo» en el consentimiento informado: la encuesta no puede continuar.",
          422,
          { code: "CONSENTIMIENTO_PENDIENTE" }
        );
      }
    }
  }

  const { estados } = config.twenty;
  let targetStatus = envio.completada
    ? estados.completada
    : envio.rechazo
      ? estados.rechazo
      : config.twenty.estadosCierre?.[envio.resultado] || null;

  // 4. Transacción con candado por cliente: dos encuestadores (o dos pestañas)
  //    no pueden registrar a la vez una encuesta efectiva del mismo cliente. El
  //    candado va por código de cliente cuando lo hay, porque el chequeo de abajo
  //    también cuenta como "ya encuestado" otro registro con el mismo código.
  const client = await pool.connect();
  let encuestaId;
  let intentos = null;
  let agotado = false;
  let pendienteId = null;
  // Límite de intentos (si el cliente lo usa) y si esta gestión cuenta como intento.
  const limite = configLimite();
  const cuentaComoIntento = esIntento(idempotencyKey);
  try {
    await client.query("begin");
    // Tope a cada consulta (incluida la espera del candado): si la base está lenta,
    // el encuestador recibe un error para reintentar en vez de quedarse esperando.
    await client.query(`set local statement_timeout = '15s'`);
    await client.query(`select pg_advisory_xact_lock(hashtext($1))`, [
      cliente.codigo_cliente ? `codigo:${cliente.codigo_cliente}` : cliente_twenty_id,
    ]);

    // Idempotencia otra vez, ya con el candado: un reintento que llegó mientras el
    // primer envío seguía guardándose (base lenta, el navegador cortó a los 30 s)
    // pasó el chequeo del paso 1 y esperó aquí. Es el mismo envío: se devuelve la
    // encuesta ya guardada en vez de "ya tiene una encuesta efectiva".
    if (idempotencyKey) {
      const { rows: mismo } = await client.query(
        `select id, completada from encuestas where idempotency_key = $1`,
        [idempotencyKey]
      );
      if (mismo[0]) {
        await client.query("rollback");
        return { status: 200, body: { id: mismo[0].id, completada: mismo[0].completada, duplicada: true } };
      }
    }

    const { rows: previas } = await client.query(
      // Mismo registro, o mismo código en el mismo mes de gestión (una encuesta de
      // un mes anterior no impide encuestar la nueva compra del mes en curso).
      `select e.id, e.created_at, enc.nombre as encuestador
       from encuestas e
       left join encuestadores enc on enc.id = e.encuestador_id
       left join clientes_cache ce on ce.id_twenty = e.cliente_twenty_id
       where e.completada = true
         and (
           e.cliente_twenty_id = $1
           or ($2::text is not null and e.codigo_cliente = $2
               and (not $4::boolean or ce.id_twenty is null or upper(trim(ce.mes_gestion)) = upper(trim($3::text))))
         )
       order by e.created_at desc limit 1`,
      [cliente_twenty_id, cliente.codigo_cliente, cliente.mes_gestion ?? "", config.gestionMensual]
    );
    if (previas[0]) {
      await client.query("rollback");
      const fecha = new Date(previas[0].created_at).toLocaleString("es-EC", { timeZone: "America/Guayaquil" });
      return fallo(
        `Este cliente ya tiene una encuesta efectiva registrada${previas[0].encuestador ? ` por ${previas[0].encuestador}` : ""} (${fecha}); no se guardó una segunda.`,
        409,
        { code: "YA_ENCUESTADO", id: previas[0].id }
      );
    }

    // Meta mensual por PDV (25 por defecto): con la meta cumplida no se registra nada
    // más de ese punto de venta, ni siquiera un rechazo. El candado por PDV serializa
    // el conteo: dos encuestadores que guardan a la vez la encuesta 25 y 26 no pueden
    // pasarse de la meta. Siempre se toma después del candado del cliente, en el mismo
    // orden, para que no haya bloqueos cruzados. El admin no tiene el límite.
    const pdvMeta = cliente.pdv?.trim();
    if (periodoMeta && pdvMeta) {
      await client.query(`select pg_advisory_xact_lock(hashtext($1))`, [`meta:${pdvMeta}`]);
      const [meta, completadas] = await Promise.all([
        // Con el pool: si falla, no deja abortada la transacción en curso.
        metaMensual(pool),
        completadasDelPdv(client, pdvMeta, periodoMeta),
      ]);
      if (completadas >= meta) {
        await client.query("rollback");
        return fallo(
          `Meta alcanzada: ${pdvMeta} ya completó ${completadas}/${meta} encuestas este mes; no se registran más. Puedes descartar el borrador y buscar otro cliente.`,
          409,
          { code: "META_ALCANZADA" }
        );
      }
    }

    // Red de seguridad para clientes sin idempotency_key (versiones viejas de la UI).
    const { rows: recientes } = await client.query(
      `select id, completada from encuestas
       where cliente_twenty_id = $1 and encuestador_id = $2 and created_at > now() - interval '5 minutes'
       order by created_at desc limit 1`,
      [cliente_twenty_id, encuestador_id]
    );
    if (recientes[0] && !idempotencyKey) {
      await client.query("rollback");
      return { status: 200, body: { id: recientes[0].id, completada: recientes[0].completada, duplicada: true } };
    }

    // Límite de intentos (tenant.limiteIntentos): con el máximo ya registrado no se
    // registran más intentos de las encuestadoras. La encuesta que envía el propio
    // encuestado por su enlace sí se recibe siempre.
    if (limite && cuentaComoIntento) {
      const { rows: hechos } = await client.query(
        `select count(*)::int as n from encuestas
         where (cliente_twenty_id = $1 or ($2::text is not null and codigo_cliente = $2)) and ${SQL_ES_INTENTO}`,
        [cliente_twenty_id, cliente.codigo_cliente ?? null]
      );
      if (hechos[0].n >= limite.maximo) {
        await client.query("rollback");
        return fallo(
          `Esta empresa ya tiene ${hechos[0].n} intentos registrados: el estudio permite ${limite.maximo} como máximo, así que no se registran más. Busque otra empresa.`,
          409,
          { code: "LIMITE_INTENTOS" }
        );
      }
    }

    const { rows } = await client.query(
      `insert into encuestas (cuestionario_id, cliente_twenty_id, codigo_cliente, encuestador_id, completada, idempotency_key, resultado, ultimo_bloque)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning id`,
      [
        cuestionario.id,
        cliente_twenty_id,
        cliente.codigo_cliente ?? null,
        encuestador_id,
        envio.completada,
        idempotencyKey,
        envio.resultado ?? null,
        envio.ultimoBloque ?? null,
      ]
    );
    encuestaId = rows[0].id;
    // Llamadas registradas a este socio, incluida esta (va a Twenty con el estado). Con
    // límite de intentos, sin las encuestas que el encuestado envió por su enlace.
    const { rows: cuenta } = await client.query(
      `select count(*)::int as n from encuestas
       where (cliente_twenty_id = $1 or ($2::text is not null and codigo_cliente = $2))${limite ? ` and ${SQL_ES_INTENTO}` : ""}`,
      [cliente_twenty_id, cliente.codigo_cliente ?? null]
    );
    intentos = cuenta[0].n;
    // Último intento permitido sin encuesta completa: la empresa sale de la lista.
    if (limite && cuentaComoIntento && alcanzaLimite(intentos, { completada: envio.completada, targetStatus })) {
      targetStatus = limite.estado;
    }

    // 3.ª llamada sin contestar: el socio queda agotado (y se activa su reemplazo
    // después de responder, ver abajo).
    if (SIN_CONTACTO.includes(envio.resultado) && config.reemplazos) {
      const { rows: sinContacto } = await client.query(
        `select count(*)::int as n from encuestas
         where resultado = any($3::text[])
           and (cliente_twenty_id = $1 or ($2::text is not null and codigo_cliente = $2))`,
        [cliente_twenty_id, cliente.codigo_cliente ?? null, SIN_CONTACTO]
      );
      if (agotaAlSocio(envio.resultado, sinContacto[0].n)) {
        agotado = true;
        targetStatus = config.reemplazos.estadoAgotado;
      }
    }

    if (envio.respuestas.length > 0) {
      const placeholders = [];
      const params = [];
      envio.respuestas.forEach((r, i) => {
        placeholders.push(`($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`);
        params.push(encuestaId, r.pregunta_id, JSON.stringify(r.valor));
      });
      await client.query(
        `insert into respuestas (encuesta_id, pregunta_id, valor) values ${placeholders.join(", ")}`,
        params
      );
    }

    // La caché local se actualiza en la misma transacción: el cliente desaparece
    // del buscador de inmediato aunque Twenty tarde o esté caído.
    if (targetStatus) {
      await client.query(
        `update clientes_cache set status = $1, synced_at = now() where id_twenty = $2`,
        [targetStatus, cliente_twenty_id]
      );
      // El cambio hacia Twenty queda registrado como pendiente junto con la encuesta:
      // si el contenedor se reinicia antes de enviarlo, lo envía el refresco; y
      // mientras esté pendiente, el refresco no pisa el estado local con el viejo.
      if (twentyConfigurado()) {
        const { rows: pend } = await client.query(
          `insert into pending_twenty_sync (cliente_twenty_id, status_target) values ($1, $2) returning id`,
          [cliente_twenty_id, targetStatus]
        );
        pendienteId = pend[0].id;
      }
    }

    await client.query("commit");
    invalidarMeta();
  } catch (err) {
    await client.query("rollback").catch(() => {});
    // Carrera entre dos reintentos con la misma idempotency_key.
    if (err.code === "23505" && idempotencyKey) {
      const { rows } = await pool.query(`select id, completada from encuestas where idempotency_key = $1`, [idempotencyKey]);
      if (rows[0]) return { status: 200, body: { id: rows[0].id, completada: rows[0].completada, duplicada: true } };
    }
    throw err;
  } finally {
    client.release();
  }

  // 5. Cierre del ciclo con Twenty, después de responder: la encuesta ya quedó
  //    guardada y el encuestador no espera a Twenty. Si Twenty falla o está en
  //    pausa, el pendiente sigue en la cola y lo reintenta el refresco.
  let despues = null;
  if (pendienteId) {
    despues = async () => {
      if (!twentyEnVivoDisponible()) return;
      try {
        // Datos de la gestión que también van al CRM (otro contacto, cita…), si el cliente los usa.
        const extra = await camposTwentyDelCliente(pool, cliente_twenty_id).catch(() => ({}));
        // Cada intento con fecha, hora, resultado y encuestadora en su campo de Twenty.
        const campo = cuentaComoIntento ? campoIntento(intentos) : null;
        if (campo) {
          const { rows: en } = await pool.query(`select nombre from encuestadores where id = $1`, [encuestador_id]).catch(() => ({ rows: [] }));
          extra[campo] = textoIntento({ fecha: new Date(), resultado: envio.resultado, completada: envio.completada, encuestador: en[0]?.nombre });
        }
        await patchEstado(cliente_twenty_id, targetStatus, { timeoutMs: 8000, reintentos: 0, intentos, extra });
        await pool.query(`delete from pending_twenty_sync where id = $1`, [pendienteId]);
        if (agotado) await activarReemplazos(pool, { principalId: cliente_twenty_id });
      } catch (err) {
        registrarFalloEnVivo(err);
        console.error(`Twenty CRM no respondió para ${cliente_twenty_id}; queda en la cola de reintentos:`, err.message);
        await pool
          .query(
            `update pending_twenty_sync set intentos = intentos + 1, ultimo_error = $2, actualizado_en = now() where id = $1`,
            [pendienteId, err.message.slice(0, 1000)]
          )
          .catch((qErr) => console.warn("No se pudo actualizar pending_twenty_sync:", qErr.message));
      }
    };
  }

  return {
    status: 201,
    body: { id: encuestaId, completada: envio.completada, status: targetStatus, resultado: envio.resultado ?? null, intento: intentos, agotado },
    despues,
  };
}

module.exports = { registrarEncuesta, cargarCuestionarioActivo };
