// Envío de enlaces (encuesta o consentimiento) desde los canales oficiales de la
// empresa: WhatsApp por API (plantilla aprobada por Meta) y correo desde la cuenta
// institucional. Lo pide un encuestador desde su pantalla; el servidor arma el
// enlace (nunca se confía en uno que mande el navegador) y lo entrega a un webhook de
// n8n, que hace el envío real. Así ningún encuestador usa su WhatsApp ni su correo
// personal (protección de datos).
//
// Configuración:
//   tenant.enviosOficiales = { whatsapp: { plantillas: { encuesta, consentimiento }, idioma },
//     cada plantilla: { nombre, idioma?, parametros: ["nombre", "enlace", …] } (orden de {{1}}, {{2}}…;
//     valores posibles: nombre, empresa, enlace, encuestador) o solo el nombre (= nombre, empresa, enlace).
//     documento: "carta" → la plantilla tiene encabezado DOCUMENTO y lleva la carta en PDF.
//                              correo: { remitente, asuntos: { encuesta, consentimiento } }, urlApp }
//   ENVIOS_WHATSAPP_URL  webhook de n8n que envía la plantilla de WhatsApp (POST).
//   ENVIOS_CORREO_URL    webhook de n8n que envía el correo (POST).
//   ENVIOS_WEBHOOK_TOKEN secreto compartido; va en la cabecera Authorization: Bearer.
// Cada canal se activa solo cuando su URL está configurada.
//
// Contrato con n8n (JSON): { id, canal, tipo, telefono | correo, nombre, empresa,
// enlace, encuestador, plantilla, idioma, parametros, boton_url, encabezado_documento,
// asunto, mensaje, remitente, carta }. n8n
// responde 2xx si lo envió (opcionalmente { ok, id_mensaje }), o un error.
//
// Carta de presentación (tenant.cartaPresentacion): tipo «carta» (solo la carta; `enlace`
// es la URL del PDF) o «encuesta_carta» (enlace de la encuesta + la carta). En ambos,
// `carta = { url, nombre }`. Por correo, n8n descarga el PDF y lo adjunta. Por WhatsApp
// (solo si el tipo tiene plantilla con `documento: "carta"`), va como encabezado
// DOCUMENTO de la plantilla: `encabezado_documento = { link, filename }`, y Meta descarga
// el PDF de la URL pública (/carta) en cada envío. Enviar la carta no registra una
// gestión; la empresa pasa a cartaPresentacion.estadoEnviada (igual por ambos canales).
const { tenant } = require("./tenant");
const { cifrar, enlaceActivo, descifrar, cambiarEstado } = require("./enlaces");
const { nombrePropio, PERSONA_JURIDICA } = require("./encuesta-logica");
const { celularEcuador, celularLocal, correoValido, opcionesWhatsApp, opcionesCorreo } = require("./contactos-envio");

const TIPOS = ["encuesta", "consentimiento", "carta", "encuesta_carta"];
const CON_CARTA = ["carta", "encuesta_carta"];
const CANALES = ["whatsapp", "correo"];
const MAX_POR_HORA = 6; // por empresa: evita reenvíos en cadena

function configEnvios() {
  const c = tenant().enviosOficiales;
  if (!c) return null;
  return {
    ...c,
    webhooks: { whatsapp: process.env.ENVIOS_WHATSAPP_URL || "", correo: process.env.ENVIOS_CORREO_URL || "" },
    token: process.env.ENVIOS_WEBHOOK_TOKEN || "",
  };
}

const mascara = (canal, d) =>
  canal === "whatsapp" ? `+${d.slice(0, 3)} ****${d.slice(-4)}` : d.replace(/^(.{2})[^@]*(@.*)$/, "$1***$2");

function nombreSaludo(cliente) {
  const v = cliente?.datos?.representante_legal;
  if (!v || PERSONA_JURIDICA.test(String(v))) return "";
  return nombrePropio(String(v).trim());
}

// Ruta del enlace vigente para la empresa.
async function rutaVigente(pool, tipo, clienteId) {
  if (tipo === "carta") return "/carta";
  if (tipo === "encuesta" || tipo === "encuesta_carta") {
    const l = await enlaceActivo(pool, clienteId);
    return l ? `/e/${descifrar(l.token_cifrado)}` : null;
  }
  const { pendienteDeEmpresa } = require("./consentimientos");
  const c = await pendienteDeEmpresa(pool, clienteId);
  return c?.token_cifrado ? `/c/${descifrar(c.token_cifrado)}` : null;
}

// Plantilla de WhatsApp del tipo de envío, normalizada.
function plantillaDe(cfg, tipo) {
  const p = cfg.whatsapp?.plantillas?.[tipo];
  if (!p) return null;
  const obj = typeof p === "string" ? { nombre: p } : p;
  if (!obj.nombre) return null;
  return {
    nombre: obj.nombre,
    idioma: obj.idioma || cfg.whatsapp.idioma || "es",
    parametros: obj.parametros || ["nombre", "empresa", "enlace"],
    // Botón de URL dinámica (la plantilla trae la base, p. ej. …/c/{{1}}): qué va en {{1}}.
    boton: obj.boton || null,
    // Encabezado DOCUMENTO: qué PDF va arriba del mensaje (hoy solo "carta").
    documento: obj.documento || null,
  };
}

function textoMensaje(cfg, tipo, enlace, empresa, cartaUrl) {
  const propio = cfg.correo?.mensajes?.[tipo];
  if (propio) return propio.replaceAll("{{ENLACE}}", enlace).replaceAll("{{CARTA}}", cartaUrl || "").replaceAll("{{EMPRESA}}", empresa || "");
  const base =
    tipo === "encuesta" || tipo === "encuesta_carta"
      ? tenant().enlaceAutoadministrado?.mensaje || "Le compartimos el enlace para responder la encuesta: {{ENLACE}}"
      : cfg.correo?.mensajeConsentimiento ||
        "Le compartimos el enlace para registrar su consentimiento informado (nombre y cédula) antes de iniciar la encuesta: {{ENLACE}}";
  return base.replaceAll("{{ENLACE}}", enlace).replaceAll("{{EMPRESA}}", empresa || "");
}

// body = { cliente_twenty_id, encuestador_id, tipo, canal, destino }; origen = URL base de la app.
async function enviarEnlace(pool, body, { origen } = {}) {
  const cfg = configEnvios();
  if (!cfg) return { status: 404, body: { error: "Este cliente no usa envíos oficiales" } };
  const { cliente_twenty_id: clienteId, encuestador_id: encuestadorId, tipo, canal } = body || {};
  if (!TIPOS.includes(tipo) || !CANALES.includes(canal)) return { status: 400, body: { error: "Tipo o canal inválido" } };
  if (CON_CARTA.includes(tipo) && !tenant().cartaPresentacion) return { status: 404, body: { error: "Este cliente no tiene carta de presentación" } };
  const webhook = cfg.webhooks[canal];
  if (!webhook) return { status: 503, body: { error: `El envío por ${canal === "whatsapp" ? "WhatsApp" : "correo"} todavía no está configurado. Avise al administrador.` } };
  const plantilla = plantillaDe(cfg, tipo);
  if (canal === "whatsapp" && !plantilla) {
    if (CON_CARTA.includes(tipo)) return { status: 400, body: { error: "La carta por WhatsApp todavía no está habilitada: envíela por correo." } };
    return { status: 503, body: { error: "La plantilla de WhatsApp todavía no está configurada." } };
  }
  if (canal === "whatsapp" && CON_CARTA.includes(tipo) && plantilla.documento !== "carta") {
    return { status: 503, body: { error: "La plantilla de WhatsApp de la carta no lleva el PDF. Avise al administrador." } };
  }

  const destino = canal === "whatsapp" ? celularEcuador(body.destino) : correoValido(body.destino);
  if (!destino) {
    return { status: 422, body: { error: canal === "whatsapp" ? "Revise el celular: debe ser un número de Ecuador (09…)." : "Revise el correo electrónico." } };
  }

  const { rows: cli } = await pool.query(`select id_twenty, nombre, telefono1, datos from clientes_cache where id_twenty = $1`, [clienteId]);
  if (!cli[0]) return { status: 404, body: { error: "La empresa no existe" } };
  const ruta = await rutaVigente(pool, tipo, clienteId);
  if (!ruta) return { status: 409, body: { error: tipo !== "consentimiento" ? "Primero genere el enlace de la encuesta." : "Primero genere el enlace de consentimiento." } };

  const { rows: rec } = await pool.query(
    `select count(*)::int n from envios where cliente_twenty_id = $1 and creado_en > now() - interval '1 hour'`,
    [clienteId]
  );
  if (rec[0].n >= MAX_POR_HORA) return { status: 429, body: { error: "Ya se enviaron varios mensajes a esta empresa en la última hora. Espere antes de reenviar." } };

  const { rows: enc } = await pool.query(`select nombre from encuestadores where id = $1`, [encuestadorId]);
  const visible = mascara(canal, destino);
  const { rows: ins } = await pool.query(
    `insert into envios (cliente_twenty_id, encuestador_id, tipo, canal, destino_cifrado, destino_visible)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [clienteId, enc[0] ? encuestadorId : null, tipo, canal, cifrar(destino), visible]
  );
  const id = ins[0].id;

  const base = (cfg.urlApp || origen || "").replace(/\/$/, "");
  const enlace = `${base}${ruta}`;
  const empresa = cli[0].nombre;
  const carta = CON_CARTA.includes(tipo) ? { url: `${base}/carta`, nombre: tenant().cartaPresentacion.nombre || "carta.pdf" } : null;
  // token: el código del enlace (lo que va después de /e/ o /c/), para botones de URL.
  const valorVariable = (k) =>
    ({ nombre: nombreSaludo(cli[0]) || "señor(a)", empresa, enlace, token: ruta.split("/").pop(), encuestador: enc[0]?.nombre || "STRATTOS" })[k] ?? "";
  const payload = {
    id,
    canal,
    tipo,
    ...(canal === "whatsapp" ? { telefono: destino } : { correo: destino }),
    nombre: nombreSaludo(cli[0]) || "señor(a)", // WhatsApp no admite variables vacías
    empresa,
    enlace,
    encuestador: enc[0]?.nombre || "",
    plantilla: plantilla?.nombre || null,
    idioma: plantilla?.idioma || "es",
    parametros: plantilla ? plantilla.parametros.map((k) => valorVariable(k)) : [],
    boton_url: plantilla?.boton ? valorVariable(plantilla.boton) : null,
    // PDF del encabezado: Meta lo descarga de la URL pública; el archivo no se toca.
    encabezado_documento: canal === "whatsapp" && plantilla?.documento === "carta" && carta ? { link: carta.url, filename: carta.nombre } : null,
    remitente: cfg.correo?.remitente || null,
    asunto: cfg.correo?.asuntos?.[tipo] || tenant().enlaceAutoadministrado?.asunto || "Estudio",
    mensaje: textoMensaje(cfg, tipo, enlace, empresa, carta?.url),
    carta,
  };

  let estado = "enviado";
  let error = null;
  let respuesta = null;
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    const texto = await res.text();
    try {
      respuesta = JSON.parse(texto);
    } catch {
      respuesta = texto ? { texto: texto.slice(0, 500) } : null;
    }
    if (!res.ok || respuesta?.ok === false) {
      estado = "error";
      error = String(respuesta?.error || respuesta?.message || `El servicio de envío respondió ${res.status}`).slice(0, 300);
    }
  } catch (err) {
    estado = "error";
    error = err.name === "TimeoutError" ? "El servicio de envío no respondió a tiempo." : `No se pudo contactar al servicio de envío: ${err.message}`.slice(0, 300);
  }
  await pool.query(`update envios set estado = $2, error = $3, respuesta = $4, actualizado_en = now() where id = $1`, [
    id,
    estado,
    error,
    respuesta ? JSON.stringify(respuesta) : null,
  ]);
  if (estado === "error") return { status: 502, body: { error, id } };
  // Carta enviada: la empresa pasa al estado de la carta (cartaPresentacion.estadoEnviada),
  // que sigue en la lista de llamadas. No pisa una encuesta completa ni a quien ya está
  // respondiendo por enlace. El cambio a Twenty sale después de responder.
  let despues = null;
  const estadoCarta = tenant().cartaPresentacion?.estadoEnviada;
  if (CON_CARTA.includes(tipo) && estadoCarta) {
    const respetar = [tenant().enlaceAutoadministrado?.estadoEnCurso].filter(Boolean);
    despues = await cambiarEstado(pool, clienteId, estadoCarta, respetar).catch((err) => {
      console.error(`No se pudo marcar ${clienteId} como ${estadoCarta}:`, err.message);
      return null;
    });
  }
  // El encuestado confirmó un contacto nuevo: se guarda en la ficha (app y Twenty).
  let contacto = null;
  if (body.guardar === true) contacto = await guardarContacto(pool, cli[0], canal, destino, id, enc[0]?.nombre);
  return { status: 201, body: { ok: true, id, destino: visible, canal, contacto }, despues };
}

// Guarda el contacto confirmado por el encuestado (si es nuevo para la empresa):
//   WhatsApp → campo «WhatsApp confirmado»; el anterior pasa a «Otros teléfonos» con la fecha.
//   Correo   → campo «Correo 2» (correo confirmado); el de la base no se toca.
// Queda registrado en el envío (contacto_actualizado) y en Twenty.
async function guardarContacto(pool, cli, canal, destino, envioId, encuestador) {
  const local = canal === "whatsapp" ? celularLocal(destino) : destino;
  const existentes = canal === "whatsapp" ? opcionesWhatsApp(cli) : opcionesCorreo(cli);
  const principal = existentes[0];
  const yaConfirmado = principal && principal.valor === local && principal.etiqueta.endsWith("confirmado");
  if (yaConfirmado) return { guardado: false, motivo: "ya era el contacto confirmado" };

  const d = cli.datos || {};
  const fecha = new Date().toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
  const cambios = {};
  const twenty = {};
  if (canal === "whatsapp") {
    cambios.whatsapp = local;
    twenty.whatsapp = local;
    const anterior = celularEcuador(d.whatsapp) ? celularLocal(celularEcuador(d.whatsapp)) : null;
    if (anterior && anterior !== local) {
      const historial = [d.telefono3, `${anterior} (WhatsApp anterior, reemplazado el ${fecha}${encuestador ? ` por ${encuestador}` : ""})`].filter(Boolean).join(" · ");
      cambios.telefono3 = historial.slice(0, 500);
      twenty.telefono3 = cambios.telefono3;
    }
  } else {
    cambios.correo2 = local;
    twenty.correo2 = local;
  }
  await pool.query(`update clientes_cache set datos = coalesce(datos, '{}'::jsonb) || $2::jsonb where id_twenty = $1`, [cli.id_twenty, JSON.stringify(cambios)]);
  await pool.query(`update envios set contacto_actualizado = true where id = $1`, [envioId]);
  let enTwenty = false;
  try {
    const { patchPerson, twentyConfigurado } = require("./twenty");
    if (twentyConfigurado()) {
      await patchPerson(cli.id_twenty, twenty, { timeoutMs: 8000, reintentos: 1 });
      enTwenty = true;
    }
  } catch (err) {
    console.warn("No se pudo guardar el contacto en Twenty:", err.message);
  }
  return { guardado: true, enTwenty, valor: local };
}

// Últimos envíos de la empresa (para mostrarle al encuestador qué ya salió).
async function enviosDeEmpresa(pool, clienteId) {
  const { rows } = await pool.query(
    `select e.id, e.tipo, e.canal, e.destino_visible, e.estado, e.error, e.creado_en, enc.nombre as encuestador
     from envios e left join encuestadores enc on enc.id = e.encuestador_id
     where e.cliente_twenty_id = $1 order by e.creado_en desc limit 10`,
    [clienteId]
  );
  return rows;
}

module.exports = { configEnvios, celularEcuador, correoValido, enviarEnlace, enviosDeEmpresa, guardarContacto };
