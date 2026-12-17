// Estudio a plantas de manufactura (Strattos) — encuesta a empresas en modalidad
// híbrida: el encuestador contacta por llamada, WhatsApp, correo o en persona y
// registra la encuesta aquí (el canal es la primera pregunta). Sin mes de gestión:
// levantamiento único sobre la base de empresas cargada en Twenty, agrupada por tipo
// de empresa. Proceso de la PMO: documentos/Proceso_de_encuesta.docx.
//
// Cada registro `person` de Twenty es una empresa: su nombre es el nombre de la
// empresa y la razón social va en `razonSocial` (también se busca por ella). Los
// datos de la gestión (otro contacto, cita, encuestado) se copian a Twenty desde la
// encuesta (`respuestasACampos`).

module.exports = {
  id: "puce",
  nombre: "PUCE · Estudio de plantas de manufactura",
  marca: { inicial: "P", subtitulo: "PUCE · Plantas de manufactura · Strattos" },

  twenty: {
    campos: {
      codigo_cliente: "codigoEmpresa",
      grupo: "tipoEmpresa",
      mes_gestion: null,
      // Se muestra y se busca como «Empresa».
      id_externo: "razonSocial",
      status: "estadoGestion",
      intentos: "intentosContacto",
      telefono: "celular",
      total: null,
      fecha_atencion: null,
      etiqueta: null,
    },
    datos: {
      razon_social: "razonSocial",
      ruc: "ruc",
      tipo_empresa: "tipoEmpresa",
      telefono2: "telefono2",
      correo: "correoContacto",
      whatsapp: "whatsapp",
      // Contactos confirmados por el encuestado al enviar enlaces (lib/envios.js).
      correo2: "correo2",
      telefono3: "telefono3",
      ciudad: "ciudad",
      sector: "sector",
      prioridad: "prioridad",
      elegibilidad: "elegibilidad",
      // Se nombra en el guion de apertura: «¿hablo con <representante>, de <empresa>?».
      representante_legal: "representanteLegal",
      // Perfil para el análisis multigrupo (los entrega el gestor de la base;
      // carga: scripts/cargar-empresas.js --solo-perfil). Vacíos hasta que se carguen.
      empleados: "empleados",
      ventas_anuales: "ventasAnuales",
      anio_constitucion: "anioConstitucion",
      exporta: "exporta",
    },
    // Respuestas que también se escriben en Twenty al cerrar cada gestión.
    respuestasACampos: {
      CD_NOMBRE: "contactoDerivadoNombre",
      CD_TELEFONO: "contactoDerivadoTelefono",
      CD_CORREO: "contactoDerivadoCorreo",
      CITA_FECHA: "fechaCita",
      CITA_HORA: "horaCita",
      CITA_MODALIDAD: "modalidadCita",
      ENC_NOMBRE: "encuestadoNombre",
      ENC_CARGO: "encuestadoCargo",
      ENC_TELEFONO: "encuestadoTelefono",
    },
    // Solo se encuestan empresas cargadas desde la muestra (con código).
    requiereCodigo: true,
    estados: { completada: "COMPLETA", rechazo: "RECHAZO" },
    // Resultados con los que se cierra una gestión sin terminar la encuesta (en este
    // orden se le ofrecen al encuestador).
    estadosCierre: {
      primera_llamada: "PRIMERA_LLAMADA",
      // Lo registra el botón «Compartir enlace» (no aparece en la lista de cierres).
      enlace_enviado: "ENLACE_ENVIADO",
      correo_enviado: "CORREO_ENVIADO",
      esperando_correo: "ESPERANDO_CORREO",
      whatsapp_enviado: "WHATSAPP_ENVIADO",
      // Nos dieron otro contacto (p. ej. «debe contestar el Sr. …» y su número): sigue en
      // la lista de llamadas para llamar a esa persona (Contacto derivado en Twenty).
      contacto_derivado: "CONTACTO_DERIVADO",
      cita: "CITA",
      parcial: "PARCIAL",
      no_contesta: "NO_CONTESTA",
      no_contacto: "NO_CONTACTO",
      no_interesado: "NO_INTERESADO",
      numero_incorrecto: "NUMERO_INCORRECTO",
      informante_no_autorizado: "INFORMANTE_NO_AUTORIZADO",
      fuera_universo: "FUERA_UNIVERSO",
    },
    // RESPONDIENDO_ENLACE: el encuestado ya empezó la encuesta por su enlace (no se le llama).
    // LIMITE_INTENTOS: ya tiene los 6 intentos que permite el estudio (limiteIntentos).
    estadosExcluidos: ["RECHAZO", "NO_INTERESADO", "NUMERO_INCORRECTO", "FUERA_UNIVERSO", "COMPLETA", "RESPONDIENDO_ENLACE", "LIMITE_INTENTOS"],
    limpieza: {
      texto: ["razonSocial", "tipoEmpresa", "ciudad", "sector"],
      telefono: ["celular", "telefono2", "whatsapp"],
      numerico: [],
    },
  },

  // Campos personalizados de `person` en el Twenty del estudio
  // (scripts/twenty-esquema.js crea los que falten; no modifica ni borra otros).
  esquemaTwenty: [
    { name: "codigoEmpresa", label: "Código de empresa", type: "TEXT", icon: "IconHash" },
    { name: "razonSocial", label: "Razón social", type: "TEXT", icon: "IconBuildingFactory2" },
    { name: "ruc", label: "RUC", type: "TEXT", icon: "IconReceipt" },
    { name: "tipoEmpresa", label: "Tipo de empresa", type: "TEXT", icon: "IconCategory" },
    { name: "celular", label: "Teléfono 1", type: "TEXT", icon: "IconPhone" },
    { name: "telefono2", label: "Teléfono 2", type: "TEXT", icon: "IconPhone" },
    { name: "correoContacto", label: "Correo de la empresa", type: "TEXT", icon: "IconMail" },
    { name: "ciudad", label: "Ciudad", type: "TEXT", icon: "IconMapPin" },
    { name: "sector", label: "Sector", type: "TEXT", icon: "IconBriefcase" },
    { name: "cargoContacto", label: "Cargo del contacto", type: "TEXT", icon: "IconId" },
    // Datos de la base de Strattos (base_contacto_AAAAMMDD.csv).
    { name: "prioridad", label: "Prioridad", type: "NUMBER", icon: "IconFlag" },
    { name: "elegibilidad", label: "Elegibilidad", type: "TEXT", icon: "IconChecklist" },
    { name: "telefono3", label: "Otros teléfonos", type: "TEXT", icon: "IconPhone" },
    { name: "whatsapp", label: "WhatsApp confirmado", type: "TEXT", icon: "IconBrandWhatsapp" },
    { name: "correo2", label: "Correo 2", type: "TEXT", icon: "IconMail" },
    { name: "direccion", label: "Dirección", type: "TEXT", icon: "IconMap" },
    { name: "origenBase", label: "Origen de la base", type: "TEXT", icon: "IconDatabase" },
    { name: "representanteLegal", label: "Representante legal", type: "TEXT", icon: "IconUserStar" },
    { name: "sitioWeb", label: "Sitio web", type: "TEXT", icon: "IconWorld" },
    // Campaña masiva por enlace (base «Contactos corporativos», 12/2026).
    { name: "urlEncuesta", label: "URL de la encuesta", type: "TEXT", icon: "IconLink" },
    { name: "contactosCampana", label: "Contactos de la campaña", type: "TEXT", icon: "IconAddressBook" },
    // Perfil de la empresa para el análisis multigrupo (pedido del analista).
    { name: "empleados", label: "Número de empleados", type: "NUMBER", icon: "IconUsers" },
    { name: "ventasAnuales", label: "Ventas anuales (USD)", type: "NUMBER", icon: "IconCurrencyDollar" },
    { name: "anioConstitucion", label: "Año de constitución", type: "NUMBER", icon: "IconCalendar" },
    { name: "exporta", label: "Exporta", type: "TEXT", icon: "IconWorldUpload" },
    // Gestión (se llenan desde la encuesta).
    { name: "contactoDerivadoNombre", label: "Otro contacto: nombre", type: "TEXT", icon: "IconUserShare" },
    { name: "contactoDerivadoTelefono", label: "Otro contacto: teléfono", type: "TEXT", icon: "IconPhone" },
    { name: "contactoDerivadoCorreo", label: "Otro contacto: correo", type: "TEXT", icon: "IconMail" },
    { name: "fechaCita", label: "Fecha de cita", type: "TEXT", icon: "IconCalendarEvent" },
    { name: "horaCita", label: "Hora de cita", type: "TEXT", icon: "IconClock" },
    { name: "modalidadCita", label: "Modalidad de la cita", type: "TEXT", icon: "IconMapPin" },
    { name: "encuestadoNombre", label: "Encuestado: nombre", type: "TEXT", icon: "IconUserCheck" },
    { name: "encuestadoCargo", label: "Encuestado: cargo", type: "TEXT", icon: "IconId" },
    { name: "encuestadoTelefono", label: "Encuestado: teléfono", type: "TEXT", icon: "IconPhone" },
    { name: "consentimiento", label: "Consentimiento firmado", type: "TEXT", icon: "IconSignature" },
    { name: "intentosContacto", label: "Intentos de contacto", type: "NUMBER", icon: "IconPhoneCall" },
    // Cada intento con fecha, hora, resultado y encuestadora (limiteIntentos).
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ name: `intento${n}`, label: `Intento ${n}`, type: "TEXT", icon: "IconPhoneCall" })),
    {
      name: "estadoGestion", label: "Estado de gestión", type: "SELECT", icon: "IconProgressCheck",
      defaultValue: "'PENDIENTE'",
      opciones: [
        ["PENDIENTE", "Pendiente", "gray"],
        ["COMPLETA", "Completa", "green"],
        ["PRIMERA_LLAMADA", "Primera llamada", "sky"],
        ["CARTA_ENVIADA", "Carta del decanato enviada", "blue"],
        ["CORREO_ENVIADO", "Correo enviado", "turquoise"],
        ["ESPERANDO_CORREO", "Esperando respuesta de correo", "turquoise"],
        ["WHATSAPP_ENVIADO", "WhatsApp enviado", "green"],
        ["CONTACTO_DERIVADO", "Nos dieron otro contacto (llamar)", "orange"],
        ["ENLACE_ENVIADO", "Enlace enviado (lo llena el encuestado)", "purple"],
        ["RESPONDIENDO_ENLACE", "Respondiendo por enlace (no llamar)", "purple"],
        ["SOLICITA_CITA", "Solicitó cita desde el correo (llamar)", "orange"],
        ["CITA", "Cita agendada", "blue"],
        ["PARCIAL", "Parcial", "yellow"],
        ["NO_CONTACTO", "No contacto", "orange"],
        ["NO_CONTESTA", "No contesta", "yellow"],
        ["RECHAZO", "Rechazo", "red"],
        ["NO_INTERESADO", "No interesado", "red"],
        ["NUMERO_INCORRECTO", "Número / correo incorrecto", "pink"],
        ["INFORMANTE_NO_AUTORIZADO", "Informante no autorizado", "purple"],
        ["FUERA_UNIVERSO", "Fuera del universo", "sky"],
        ["LIMITE_INTENTOS", "Límite de 6 intentos alcanzado", "gray"],
      ],
    },
  ],

  // Columnas del listado en la exportación a Excel (después del grupo: tipo de empresa).
  exportacion: {
    codigo: "CODIGO_EMPRESA",
    // Diccionario legible: una fila por columna, con enunciado completo y valores.
    diccionario: "por_columna",
    // Columna REGISTRO_FINAL (1 = la fila que representa a la empresa: la encuesta
    // completa o, si no hay, la última gestión) y hoja «Registro final».
    registroFinal: true,
    grupo: {
      descripcion: "Tamaño de la empresa según la base de Strattos (columna TAMANO).",
      valores: "GRANDE · MEDIANA",
    },
    datos: [
      { header: "RAZON_SOCIAL", dato: "razon_social", descripcion: "Razón social de la empresa (base de empresas)." },
      { header: "RUC", dato: "ruc", descripcion: "RUC de la empresa (13 dígitos)." },
      { header: "SEGMENTO", dato: "sector", descripcion: "Segmento CIIU de la empresa (base de empresas).", valores: "Código CIIU y actividad, p. ej. «C10,Alimentos»" },
      { header: "CANTON", dato: "ciudad", descripcion: "Cantón de la planta (base de empresas)." },
      { header: "PRIORIDAD", dato: "prioridad", descripcion: "Prioridad de contacto asignada por Strattos.", valores: "1 = más alta · 2 · 3" },
      { header: "ELEGIBILIDAD", dato: "elegibilidad", descripcion: "Elegibilidad de la empresa según la base.", valores: "Elegible · Por validar: CIIU…" },
      { header: "EMPLEADOS", dato: "empleados", formato: "numero", descripcion: "Número de empleados de la empresa (base de empresas).", valores: "Número entero · vacío = sin dato en la base" },
      { header: "VENTAS_ANUALES", dato: "ventas_anuales", formato: "numero", descripcion: "Ventas o ingresos anuales de la empresa en USD (base de empresas).", valores: "Número (USD) · vacío = sin dato en la base" },
      { header: "ANIO_CONSTITUCION", dato: "anio_constitucion", formato: "numero", descripcion: "Año de constitución de la empresa (base de empresas).", valores: "Año (AAAA) · vacío = sin dato en la base" },
      { header: "EXPORTA", dato: "exporta", formato: "si_no", descripcion: "La empresa exporta (base de empresas).", valores: "1 = sí exporta · 0 = no exporta · vacío = sin dato en la base" },
    ],
  },

  etiquetas: { grupo: "Tipo de empresa", grupoPlural: "Tipos de empresa", idExterno: "Razón social" },

  gestionMensual: false,
  // Todas las preguntas son obligatorias (NS/NR cuentan como respuesta).
  avanceObligatorio: true,
  // Una gestión cerrada sin terminar (parcial, cita, correo enviado…) se retoma donde
  // quedó al volver a abrir la empresa (otro día u otro dispositivo).
  retomarParciales: true,
  // Consentimiento informado firmado con cédula (requisito del comité de ética de la
  // PUCE, lib/consentimientos.js): enlace /c/<token> que el encuestador envía desde la
  // pregunta de consentimiento, y primer paso obligatorio de la encuesta por enlace.
  // Si cambia el texto, sube `version`: cada firma guarda la versión y la huella del
  // texto que leyó.
  consentimientoFirmado: {
    // La encuesta (llamada, WhatsApp o correo) no avanza hasta que el encuestado firme
    // «Autorizo» en el enlace: la pantalla se desbloquea sola y el servidor lo exige.
    bloquearEncuesta: true,
    version: "2026-12-01",
    diasVigencia: 15,
    pregunta: "CI1",
    // El nombre con el que firma pasa a la pregunta del nombre del encuestado.
    preguntaNombre: "ENC_NOMBRE",
    campoTwenty: "consentimiento",
    titulo: "Consentimiento informado",
    texto: [
      "INFORMACIÓN DEL ESTUDIO",
      "Le invitamos a participar en el proyecto de investigación «Capacidades organizacionales para la transformación competitiva de la industria manufacturera», de la Pontificia Universidad Católica del Ecuador (PUCE), aprobado por su Comité de Ética de la Investigación en Seres Humanos. STRATTOS apoya el levantamiento de la información.",
      "La encuesta trata sobre liderazgo, cultura de planta, innovación de procesos y cadena de suministro, y está dirigida al gerente de producción o a un informante clave de la empresa. Toma aproximadamente entre 45 y 60 minutos y puede responderse en varios momentos.",
      "La información es confidencial: se maneja mediante códigos, con acceso restringido al personal autorizado, y los resultados se presentan de forma agregada, sin identificar a personas ni empresas. Para verificar el estudio o hacer consultas: investigador principal de la PUCE, iarueda@puce.edu.ec · 593998373257.",
      "DECLARATORIA DE CONSENTIMIENTO INFORMADO",
      "Yo, declaro que he leído o se me ha leído este documento de consentimiento informado. He recibido información clara sobre el propósito del estudio, los procedimientos, los riesgos mínimos, los beneficios esperados, la confidencialidad de los datos y mis derechos como participante. He podido realizar preguntas y estas han sido respondidas de manera satisfactoria. Comprendo que mi participación es voluntaria y que puedo retirarme en cualquier momento, sin que esto me cause sanciones, perjuicios o consecuencias laborales, académicas o institucionales. Al firmar este documento, no renuncio a ninguno de los derechos que me corresponden por ley. Acepto participar voluntariamente en la investigación titulada “Capacidades organizacionales para la transformación competitiva de la industria manufacturera”. Se me entregará una copia de este documento una vez firmado por las partes.",
    ].join("\n\n"),
  },

  // Enlace para que el encuestado llene la encuesta por su cuenta (lib/enlaces.js):
  // botón «Compartir enlace» en la pantalla del encuestador y página pública /e/<token>.
  enlaceAutoadministrado: {
    diasVigencia: 30,
    // Mensaje que se comparte por WhatsApp, correo o SMS ({{ENLACE}}, {{EMPRESA}}).
    asunto: "Invitación PUCE – Estudio sobre empresas manufactureras de Pichincha",
    mensaje:
      "Estimado/a: le saluda STRATTOS, empresa contratada por la Pontificia Universidad Católica del Ecuador (PUCE) para el estudio «Capacidades organizacionales para la transformación competitiva de la industria manufacturera». Le compartimos el enlace para responder la encuesta cuando le resulte conveniente (toma entre 45 y 60 minutos; su avance se guarda y puede continuar después con el mismo enlace): {{ENLACE}} · Para verificar el estudio: iarueda@puce.edu.ec. ¡Muchas gracias!",
    // Respuestas que pone el sistema al enviarla por enlace (no se le muestran).
    respuestasFijas: { CANAL: "ENLACE", GESTION: "RESPONDE" },
    // Al firmar el consentimiento o guardar la primera respuesta, la empresa pasa a
    // este estado (app y Twenty) y sale de la lista de llamadas.
    estadoEnCurso: "RESPONDIENDO_ENLACE",
    // Botón «Agendar cita» del correo (/cita/<token>): la empresa pasa a este estado y
    // sigue en la lista de llamadas para que la contacten (no pisa una cita agendada).
    estadoCitaSolicitada: "SOLICITA_CITA",
    // Campaña masiva (POST /api/campana/enlaces): un enlace por empresa, sin gestión;
    // las encuestas que lleguen quedan a nombre de este encuestador interno.
    // citasConfirmadasDesde: desde aquí las citas se registran con el botón de
    // confirmación (PR #65); las anteriores las disparaban los antivirus del correo.
    campana: { encuestador: "Campaña masiva (enlace)", diasVigencia: 45, citasConfirmadasDesde: "2026-12-09T16:54:07Z" },
  },
  // Envío del enlace desde los canales oficiales de STRATTOS (lib/envios.js, vía n8n):
  // WhatsApp por API con plantilla aprobada por Meta y correo desde info@aiagentrevenue.online
  // (dominio autorizado por la PUCE). Flujos de n8n: «Antroforms PUCE > Envío de enlaces por
  // WhatsApp» y «… por correo».
  // Los encuestadores no usan su WhatsApp ni su correo personal (protección de datos).
  // Variables del stack: ENVIOS_WHATSAPP_URL, ENVIOS_CORREO_URL y ENVIOS_WEBHOOK_TOKEN.
  enviosOficiales: {
    urlApp: "https://encuestas-puce.aiagentrevenue.online",
    whatsapp: {
      // Plantillas de Meta (categoría Utilidad). Variables en orden: {{1}} nombre, {{2}} enlace.
      // Plantilla aprobada en la cuenta Strattos (número 0958794736): «campana_puce»,
      // Spanish (ECU), para el enlace de la encuesta; «consentimiento_puce» para el de
      // consentimiento.
      plantillas: {
        encuesta: { nombre: "campana_puce", parametros: ["nombre", "enlace"] },
        // Texto fijo + botón «Ir a Enlace» → https://encuestas-puce.aiagentrevenue.online/c/{{1}}.
        consentimiento: { nombre: "consentimiento_puce", parametros: [], boton: "token" },
        // Carta del Decanato por WhatsApp: «puce_carta_utilidad» (Utilidad, Spanish (ECU),
        // aprobada 17/12/2026). Encabezado DOCUMENTO = el PDF de /carta, tal cual (Meta lo
        // descarga de la URL pública en cada envío); {{1}} nombre; botón «Responder a la
        // encuesta» → https://encuestas-puce.aiagentrevenue.online/e/{{1}} (solo el código).
        // Solo «Encuesta + carta»: la carta sola sigue yendo por correo.
        encuesta_carta: { nombre: "puce_carta_utilidad", parametros: ["nombre"], boton: "token", documento: "carta" },
      },
      idioma: "es_EC",
    },
    correo: {
      remitente: "STRATTOS · Estudio PUCE <info@aiagentrevenue.online>",
      asuntos: {
        encuesta: "Invitación PUCE – Estudio sobre empresas manufactureras de Pichincha",
        consentimiento: "Consentimiento informado – Estudio PUCE sobre empresas manufactureras",
        carta: "Carta del Decanato FEGE-PUCE – Invitación al proyecto de investigación",
        encuesta_carta: "Invitación PUCE y carta del Decanato – Estudio sobre empresas manufactureras",
      },
      // Carta del Decanato (cartaPresentacion): va adjunta y con enlace en el texto.
      mensajes: {
        carta:
          "Estimado/a: le saluda STRATTOS, empresa contratada por la Pontificia Universidad Católica del Ecuador (PUCE) para el estudio «Capacidades organizacionales para la transformación competitiva de la industria manufacturera». Adjuntamos la carta de presentación del Decanato de la Facultad de Economía y Gestión Empresarial (FEGE-PUCE), que también puede ver en este enlace: {{ENLACE}} · Para verificar el estudio: iarueda@puce.edu.ec · 099 837 3257. ¡Muchas gracias!",
        encuesta_carta:
          "Estimado/a: le saluda STRATTOS, empresa contratada por la Pontificia Universidad Católica del Ecuador (PUCE) para el estudio «Capacidades organizacionales para la transformación competitiva de la industria manufacturera». Adjuntamos la carta de presentación del Decanato de la FEGE-PUCE ({{CARTA}}) y le compartimos el enlace para responder la encuesta cuando le resulte conveniente (toma entre 45 y 60 minutos; su avance se guarda y puede continuar después con el mismo enlace): {{ENLACE}} · Para verificar el estudio: iarueda@puce.edu.ec · 099 837 3257. ¡Muchas gracias!",
      },
      mensajeConsentimiento:
        "Estimado/a: le saluda STRATTOS, empresa contratada por la Pontificia Universidad Católica del Ecuador (PUCE) para el estudio «Capacidades organizacionales para la transformación competitiva de la industria manufacturera». Antes de iniciar la encuesta, le pedimos registrar su consentimiento informado (nombre y cédula) en este enlace: {{ENLACE}} · Para verificar el estudio: iarueda@puce.edu.ec. ¡Muchas gracias!",
    },
  },
  metaPorGrupo: false,

  // Carta de presentación del Decanato FEGE-PUCE (PDF escaneado, documento institucional
  // dirigido a las empresas: se publica tal cual). Se sirve en /carta solo en este sitio y
  // se envía por correo (adjunta) o por WhatsApp (encabezado documento de la plantilla)
  // desde el menú «Enviar» del encuestador (carta o encuesta + carta).
  cartaPresentacion: {
    archivo: "documentos/puce_carta_decanato_DFEGE-1200-2026.pdf",
    nombre: "Carta Decanato FEGE-PUCE - Invitacion proyecto de investigacion (DFEGE-1200-2026).pdf",
    // Al enviarla (sola o con la encuesta) la empresa pasa a este estado: queda registrado
    // que se cumplió con enviar la carta. Sigue en la lista de llamadas.
    estadoEnviada: "CARTA_ENVIADA",
  },
  // Pedido de la PUCE: máximo 6 intentos por empresa, cada uno registrado con fecha y
  // hora (base de datos y Twenty: campos intento1…intento6). Al 6.º sin encuesta
  // completa, la empresa pasa a LIMITE_INTENTOS y no se registran más (lib/intentos.js).
  limiteIntentos: { maximo: 6, estado: "LIMITE_INTENTOS", campoTwenty: "intento" },
  // Empresas de prueba: no cuentan en reportes ni métricas (código que empieza así).
  prefijoPrueba: "EMP-TEST-",

  // 0002 carga el cuestionario de EDIMCA: aquí el cuestionario es otro.
  migracionesOmitidas: ["0002_seed_cuestionario_edimca.sql"],
};
