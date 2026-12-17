# Ficha — PUCE · Estudio de plantas de manufactura (Strattos)

> Slug: **`puce`** · base `af_puce` · stack `antroforms-puce` ·
> `encuestas-puce.aiagentrevenue.online`

## Cliente

| Dato | Valor |
|---|---|
| Nombre comercial | PUCE |
| Contratante | Strattos (administradora de proyectos) |
| Tipo de estudio | Encuesta a empresas (plantas de manufactura) |
| Modalidad | Híbrida: el encuestador contacta por **llamada, WhatsApp o correo** y registra la encuesta en Antroforms, igual que en 23 de Julio |
| Administrador de la plataforma | info@strattos.io |
| Twenty | `https://puce.aiagentrevenue.online` (campos creados el 23/11/2026) |
| URL de encuestas | `encuestas-<slug>.aiagentrevenue.online` |
| Inicio de campo | Entre el 23 y el 24 de noviembre de 2026 (urgente) |
| Reporte | Sí, el más simple posible al inicio (avance, efectivas, estados por encuestador y ciudad); se mejora después |

## Instrumento (documentos/)

Cuatro segmentos de **una sola encuesta**, en el orden **6 → 5 → 4 → 2**:

| Sección | Archivo | Contenido | Preguntas |
|---|---|---|---|
| VI Liderazgo | `6_Leadership.docx` | LM01 (26 afirmaciones, 1–7) | 26 |
| V Cultura de planta | `5_Plant_Culture.docx` | FC01–FC09 (tablas 1–7), FC10 participación por departamento | 50 + 9 |
| IV Innovación | `4_Innovation.docx` | IN01–IN15 (tablas 1–7), IN13 función, IN16–18 abiertas, IN19 participación | 75 + 1 + 3 + 9 |
| II Cadena de suministro | `2_Supply_Chain.docx` | SC01–SC12 (tablas 1–7), SC13 departamento, SC14 %, SC15 participación, SC16–22 abiertas | 55 + 1 + 1 + 9 + 7 |

Digitalizado en `tenants/puce.cuestionario.js`: 258 preguntas (233 de escala en 37 tablas,
15 abiertas, 4 de opción única, 1 numérica, 5 indicaciones). Duración estimada: 50–70 min.

## Base de empresas → Twenty (`person`)

Proceso de la PMO: `documentos/Proceso_de_encuesta.docx`. Cada registro de Twenty es **una empresa**.

| Columna de la base | Campo en Twenty | Uso en la app |
|---|---|---|
| Código (o RUC si no hay) | `codigoEmpresa` | código (obligatorio para encuestar) |
| Nombre de la empresa | `name` | nombre en el buscador y en el guion |
| Razón social | `razonSocial` | se muestra y se busca |
| RUC | `ruc` | exportación |
| Tipo de empresa | `tipoEmpresa` | grupo de reportes (Mediana/Grande) |
| Números de contacto | `celular` (Teléfono 1), `telefono2` | varios números en una celda se separan |
| Correo de la empresa | `correoContacto` | |
| — | `estadoGestion`, `intentosContacto` | estado e intentos |

**Base real de Strattos** (`base_contacto_20261126.csv`, 831 empresas, separada por «;»):
CODIGO_EMPRESA → código · NOMBRE_COMERCIAL (o NOMBRE_EMPRESA) → nombre · NOMBRE_EMPRESA → razón
social · TAMANO → tipo de empresa (GRANDE 372 / MEDIANA 459) · PRIORIDAD (1–3) · ELEGIBILIDAD
(572 «Elegible», 259 «Por validar: CIIU…») · CANTON · DIRECCION · Segmento → sector ·
ORIGEN_BASE · REPRESENTANTE_LEGAL · CORREO, CORREO2 · WHATSAPP_CONFIRMADO · SITIO_WEB ·
TELEFONO1…6 (1 y 2 en sus campos; el resto en «Otros teléfonos»). No se cargan Fecha, ETIQUETA
ni MES_GESTION. La base (datos personales) no se sube al repositorio. Kanban ordenado por prioridad.

Ciudad, sector, contacto y cargo son opcionales. Plantilla: `documentos/plantilla_base_empresas.xlsx`.
Carga: `TENANT=puce node scripts/cargar-empresas.js --base=<archivo>` (simula; `--aplicar` carga).

**Datos de la gestión** (se registran en la encuesta y se copian a Twenty al cerrar cada gestión,
`twenty.respuestasACampos`):

| En la encuesta | Campo en Twenty |
|---|---|
| GESTION «¿qué pasó en este contacto?» = DERIVA → CD_NOMBRE, CD_TELEFONO, CD_CORREO | `contactoDerivadoNombre/Telefono/Correo` |
| GESTION = AGENDA → CITA_FECHA, CITA_HORA, CITA_MODALIDAD | `fechaCita`, `horaCita`, `modalidadCita` |
| ENC_NOMBRE, ENC_CARGO (obligatorios), ENC_TELEFONO (opcional) | `encuestadoNombre/Cargo/Telefono` |

Las respuestas de la encuesta **no** van a Twenty.

## Exportación para el analista (registro final y perfil de empresa) — 04/12/2026

Pedido del analista de la PUCE. En el Excel de respuestas (Reportes y exportación):

- **REGISTRO_FINAL** (1/0): cada fila es una gestión y una empresa puede tener varias; el 1
  marca UNA fila por empresa: la encuesta completa (la más reciente si hubiera dos) o, si no
  hay, la última gestión. Se calcula sobre todas las gestiones del estudio (no solo las del
  filtro). Hoja **«Registro final»** con solo esas filas (una por empresa). Está en el diccionario.
- **Perfil para el análisis multigrupo**: EMPLEADOS, VENTAS_ANUALES (USD), ANIO_CONSTITUCION y
  EXPORTA (1/0). El tamaño categórico ya existe: columna TIPO DE EMPRESA (GRANDE / MEDIANA, de
  TAMANO). La base de Strattos del 26/11 **no** trae empleados, ventas, año ni exportación:
  las columnas salen vacías hasta que el gestor de la base los entregue.
  - Campos en Twenty (`esquemaTwenty`): `empleados`, `ventasAnuales`, `anioConstitucion`
    (NUMBER) y `exporta` (TEXT SI/NO). Crearlos: `TENANT=puce node scripts/twenty-esquema.js --aplicar`.
  - Carga: `TENANT=puce node scripts/cargar-empresas.js --base=<archivo> --solo-perfil`
    (simula; `--aplicar` actualiza). Busca cada empresa por CODIGO_EMPRESA (o RUC) y solo
    escribe esos cuatro campos: no crea empresas ni toca estados, intentos ni gestiones.
    Acepta variantes de nombre de columna (NUMERO DE EMPLEADOS, VENTAS, INGRESOS, AÑO DE
    CONSTITUCION, FECHA DE CONSTITUCION, EXPORTA, EXPORTADORA…; ver `ALIAS` en lib/empresas.js).

## Campaña masiva por enlace (base «Contactos corporativos») — 08/12/2026

Base de Strattos con 1.106 contactos corporativos (cédula, nombre, cargo, correo, celular) de
411 empresas, todas ya cargadas en Twenty (cruce por RUC). La base NO se sube al repositorio.

- **Un enlace por empresa**, el mismo para todos sus contactos (es una sola encuesta por empresa):
  `POST /api/campana/enlaces` con `{ rucs: [...] }` o `{ codigos: [...] }` (Bearer `CRON_SECRET`
  o sesión de administrador). No registra gestiones ni cambia estados; si la empresa ya tenía un
  enlace activo lo reutiliza; las que ya respondieron no reciben enlace. Vigencia: 45 días
  (`enlaceAutoadministrado.campana`). Las encuestas que lleguen quedan a nombre del encuestador
  interno «Campaña masiva (enlace)» (inactivo: no inicia sesión; aparece en la productividad).
- **Respondiendo por enlace**: cuando el encuestado firma el consentimiento o guarda su primera
  respuesta, la empresa pasa a `RESPONDIENDO_ENLACE` («Respondiendo por enlace (no llamar)») en la
  app y en Twenty y sale de la lista de llamadas (`estadosExcluidos`). Si se queda a medias y hay
  que recordarle, se cambia el estado en Twenty (p. ej. a PARCIAL) y vuelve a la lista.
- **Agendar cita desde el correo**: botón «Agendar cita» → `/cita/<token>` (mismo token que la
  encuesta: `https://encuestas-puce.aiagentrevenue.online/cita/<token>`). Al abrirse, la página
  solo pregunta «¿Desea que lo contactemos…?»: los antivirus de correo abren todos los enlaces
  apenas llega el mensaje (09/12: 16 empresas «pulsaron» los dos botones en el mismo segundo).
  La solicitud se registra cuando la persona pulsa «Sí, quiero que me contacten»:
  `enlaces.cita_solicitada_en` y la empresa pasa a `SOLICITA_CITA` («Solicitó cita desde el
  correo (llamar)»), que SIGUE en la lista de llamadas.
  Prioridad de estados: COMPLETA > RESPONDIENDO_ENLACE > CITA > SOLICITA_CITA (una solicitud de
  cita no pisa a quien ya está respondiendo). Abrir la encuesta tampoco cambia el estado: solo
  la firma del consentimiento o una respuesta nueva.
- Twenty: `urlEncuesta` (URL de la encuesta) y `contactosCampana` (nombre · cargo · correo ·
  celular de los contactos de la base; sin cédula).

## Carta del Decanato y menú «Enviar» — 14/12/2026

Las empresas pedían un respaldo institucional antes de responder. La carta de presentación del
Decanato FEGE-PUCE (DFEGE-1200-2026, PDF escaneado, documento dirigido a las empresas) está en
`tenants/documentos/` y la app la sirve tal cual en `https://encuestas-puce.aiagentrevenue.online/carta`.

- **Menú «Enviar ▾»** en la pantalla del encuestador (reemplaza «Compartir enlace»): Encuesta ·
  Carta del decanato · Encuesta + carta. Por correo (institucional, vía n8n «Antroforms PUCE >
  Envío de enlaces por correo») con el PDF **adjunto** y el enlace en el texto; y por **WhatsApp**
  (16/12) con plantillas de Meta con encabezado **DOCUMENTO** (ver abajo).
- Enviar la carta **no** es una gestión (tabla `envios`, tipos `carta` y `encuesta_carta`,
  migración 0023), pero la empresa pasa al estado **`CARTA_ENVIADA`** («Carta del decanato
  enviada», 4.º en la lista de Twenty): queda registrado que se cumplió con enviarla. Sigue en la
  lista de llamadas y no pisa `RESPONDIENDO_ENLACE` ni `COMPLETA`. «Encuesta + carta» necesita el
  enlace de la encuesta.
- Diseño del correo (n8n): el mismo del masivo de SendGrid (09/12): encuesta y encuesta + carta con
  los botones «Responder encuesta» y «Agendar cita»; la carta sola con «Ver carta del Decanato».
- **Empresas de prueba**: código `EMP-TEST-…` (`prefijoPrueba`) no cuentan en el reporte diario,
  el Excel de gestión, la exportación de respuestas ni las métricas de la campaña.

## Carta del Decanato por WhatsApp — 16/12/2026

- Plantilla **`puce_carta_utilidad`** (Utilidad, Spanish (ECU), aprobada 17/12, cuenta Strattos
  095 879 4736): encabezado **Documento** (la carta), {{1}} nombre y botón «Responder a la
  encuesta» → `…/e/{{1}}` (la app manda solo el código del enlace). Se usa solo para
  «Encuesta + carta»; la carta sola sigue por correo. Config en `tenants/puce.js`
  (`plantillas.encuesta_carta`, `documento: "carta"`, `boton: "token"`).
- La app manda a n8n `encabezado_documento = { link: …/carta, filename }`; el flujo
  «Antroforms PUCE > Envío de enlaces por WhatsApp» lo pone como `header` `document` (Meta
  descarga el PDF de la URL pública en cada envío; el PDF no se modifica). `campana_puce` y
  `consentimiento_puce` no cambian; la etiqueta `template_dna` de Chatwoot se pone igual.
- Mismo registro que por correo: envío en la tabla `envios` (no es gestión) y estado
  `CARTA_ENVIADA`. En la pantalla aparece WhatsApp para la carta solo si su plantilla tiene el PDF.

## Límite de 6 intentos por empresa — 14/12/2026

Pedido de la PUCE: máximo **6 intentos** por empresa, cada uno registrado con fecha y hora.

- Intento = cada gestión que registra una encuestadora (llamada, WhatsApp, correo, enlace). No
  cuenta la encuesta que el encuestado envía por su enlace (esa siempre se recibe).
- Registro: en la base (tabla `encuestas`: fecha, hora, resultado, encuestadora) y en Twenty, campos
  **«Intento 1» … «Intento 6»** («14/12/2026, 4:18 p. m. · No contesta · Ambar Arauz»), además de
  «Intentos de contacto».
- Al 6.º intento sin encuesta completa la empresa pasa a **`LIMITE_INTENTOS`** («Límite de 6
  intentos alcanzado»): sale de la lista de llamadas y el sistema rechaza un 7.º intento. No pisa
  una encuesta completa ni un resultado que ya saca de la lista (rechazo, no interesado…).
- Configuración: `limiteIntentos` en tenants/puce.js; lógica en lib/intentos.js.

## Estados de gestión

PENDIENTE · PRIMERA_LLAMADA · CORREO_ENVIADO · ESPERANDO_CORREO · WHATSAPP_ENVIADO ·
CITA (cita agendada) · COMPLETA · PARCIAL · NO_CONTACTO · NO_CONTESTA · RECHAZO ·
NO_INTERESADO · NUMERO_INCORRECTO (incluye correo incorrecto) · INFORMANTE_NO_AUTORIZADO ·
FUERA_UNIVERSO. Salen del buscador: RECHAZO, NO_INTERESADO, NUMERO_INCORRECTO,
FUERA_UNIVERSO y COMPLETA.

## Guion de contacto

`documentos/Guion_de_contacto.docx` (Strattos) es la referencia del equipo. En la app el guion
de apertura es **un solo párrafo breve** (pedido del usuario): presentación de Strattos, proyecto
de la PUCE, voluntario y confidencial. Preguntas frecuentes, cierre y mensaje de seguimiento
quedan para la guía de encuestadores. Del documento salen: universo = manufactureras medianas
y grandes de Pichincha; informante = gerente de producción/operaciones u otro informante
clave; carta del Decanato y consentimiento antes de iniciar (CI1); hasta 3 recordatorios cada
7–10 días; no recontactar a quien rechaza. Sin modalidad presencial (PMO, 25/11/2026): canales llamada, WhatsApp y correo.

## Pantallas para el encuestador

- Recuadro amarillo «Léalo al encuestado» = speech; recuadro gris «Nota (no se lee)» = solo para el encuestador.
- GESTION (registro, no se lee): responde ahora · deriva a otra persona · pide agendar.
- IND_GENERAL es el speech de cómo responder la escala 1–7; S6/S5/S4/S2 son frases de transición
  con la definición que el encuestado necesita (equipo directivo, cultura de planta, innovación de
  proceso, tecnologías digitales).
- Duración estimada por teléfono: 50–60 min (233 afirmaciones de escala + abiertas opcionales).

## Reglas

- **CANAL** (primera pregunta): llamada, WhatsApp o correo. Solo se registra; no hay
  envíos automáticos ni integración con WhatsApp/correo (no es parte del alcance).
- **CI1** consentimiento: «No acepta» termina la encuesta como RECHAZO.
- **Cerradas: obligatorias con NS/NR** (exigencia legal), excepto canal y consentimiento.
  NS/NR se registran aparte, nunca como número; no se avanza sin responder.
- **Abiertas: opcionales** (PMO): se pueden dejar en blanco y no llevan NS/NR.
- **Una sola persona** de la empresa responde toda la encuesta (PMO): nombre y cargo al inicio (INF).
- **Gestión por canal**: el encuestador cierra sin empezar o a medias con Primera llamada,
  Correo enviado, Esperando respuesta de correo, WhatsApp enviado, Cita agendada, Parcial,
  No contesta, No contacto, No interesado, Número incorrecto, Informante no autorizado o
  Fuera del universo. Cada gestión cuenta como un intento.
- **Tablas 1–7**: cada enunciado (LM01, FC01…) se muestra en una pantalla con todas sus
  afirmaciones; cada afirmación es una columna en la exportación (`LM01_01`…).
- **Participación de departamentos** (FC10, IN19, SC15): 1–5 de menor a mayor aporte;
  **0 = sin información** (el «en blanco» del papel). «Otros» con 1–5 pide especificar.
- **IN02 «Otros motivos»**: si la frecuencia es mayor que 1 (Nunca), pide especificar.
- **Retoma**: cualquier cierre sin terminar guarda lo respondido; al abrir de nuevo la
  empresa (cualquier encuestador, cualquier dispositivo) se carga y sigue donde quedó.

## Decisiones tomadas

1. Las dos últimas afirmaciones de LM01 («Organizar sus oficinas…», «Utilizar métodos
   electrónicos…») venían sin escala en el Word (formato dañado): van con 1–7 (OK del usuario).
2. Una sola persona responde toda la encuesta (PMO); se registra una vez al inicio (INF).
6. Abiertas opcionales; cerradas obligatorias con NS/NR (PMO).
7. «Primera llamada» se interpretó como resultado de gestión: se presentó el estudio y queda
   pendiente responder (junto con los estados de llamada existentes).
3. FC09 (forma de pago) y SC12 (invierno/verano) se preguntan tal cual el documento.
4. Erratas corregidas: «Always» → «Siempre» (IN10), «Alredor» → «Alrededor» (IN12),
   «Nivel moderada» → «Nivel moderado» (FC05).
5. Muestra en el objeto `person` de Twenty (contacto de la empresa), no en `company`:
   reutiliza toda la integración existente.

## Consentimiento firmado con cédula (requisito CEISH-PUCE)

Texto: información del estudio + **declaratoria oficial** (Parte II del consentimiento de la PUCE),
`tenants/puce.js → consentimientoFirmado` (versión `2026-12-01`; si cambia el texto, subir la versión).
- **Llamada/WhatsApp/correo (encuesta bloqueada hasta la firma, `bloquearEncuesta`):** al llegar
  a CI1 se genera solo el enlace `/c/<token>` (vence en 15 días) con el aviso «Por favor, comparta
  este enlace con el encuestado» y botones WhatsApp/Correo/SMS/Copiar. La pantalla revisa cada 3 s:
  muestra cuándo lo abre y, apenas firma, marca CI1 sola («Autorizo» → Sí + su nombre;
  «No autorizo» → No = rechazo). No hay botones manuales de CI1, y el servidor rechaza «Sí» sin
  firma «Autorizo» (código CONSENTIMIENTO_PENDIENTE). El encuestado lee, escribe nombre y cédula
  (validada con dígito verificador; o pasaporte), marca «He leído» y elige Autorizo / No autorizo.
- **Encuesta por enlace:** la firma es el primer paso obligatorio; CI1 se responde con ella.
- Evidencia guardada: fecha, decisión, nombre, cédula (cifrada AES-256-GCM), IP, navegador,
  ubicación del dispositivo (si la permite), datos de red de Cloudflare, versión y huella SHA-256
  del texto. Comprobante imprimible para el encuestado (su «copia»). En Twenty: campo
  «Consentimiento firmado».
- Además se guardan la casilla «He leído», la **copia íntegra del texto** y un **sello de
  integridad** SHA-256 encadenado a la firma anterior (como un libro foliado): si alguien cambia
  cualquier dato en la base, la verificación lo marca como «alterada».
- Registro para el comité (solo administradores): Admin → **Consentimientos** (lista con
  verificación + **constancia imprimible/PDF** de cada firma: recorrido, IP, ubicación con mapa,
  navegador, texto firmado, sello) y Admin → Reportes → «Consentimientos firmados (Excel)».

## Nombre del encuestado

La base no trae nombre de contacto; el único nombre de persona es REPRESENTANTE_LEGAL. ENC_NOMBRE
se propone con él (en formato de nombre propio; no si es una empresa) y el encuestador lo confirma o
cambia. Si el encuestado firmó el consentimiento, se usa el nombre con el que firmó.

## Enlace para el encuestado (encuesta autoadministrada)

Para quien no tiene tiempo en la llamada: en la empresa abierta, el encuestador pulsa
**«Compartir enlace»** → se genera un enlace único (vence en 30 días) y la gestión queda como
**ENLACE_ENVIADO** (también en Twenty y en su kanban). Se comparte por WhatsApp (al número de
la empresa), correo, SMS o copiando el mensaje. El encuestado abre `/e/<token>` sin contraseña:
lee el consentimiento (texto `CONSENTIMIENTO` en el cuestionario, **por validar con la PMO**),
llena la encuesta sin las pantallas del encuestador y su avance se guarda solo en el servidor
(puede seguir otro día). Al enviarla queda **COMPLETA, canal ENLACE, a nombre del encuestador**
que compartió el enlace; el enlace se cierra. «No acepto» la registra como RECHAZO.
Código: `lib/enlaces.js`, `app/e/[token]`, `components/CompartirEnlace.js`, migración 0017.

## Revisión del instrumento (GMRG) — 28/11/2026

El revisor de la PUCE validó estructura, secuencia, contenido y escalas de los 4 módulos. Atendido:
- Introducciones de cada módulo con el texto original (S6, S5, S4, S2), incluidas las definiciones de
  tecnologías digitales novedosas e innovación de procesos.
- NS y NR se guardan como `{ "especial": "NS" | "NR" }` y se exportan con los códigos `NS`/`NR`
  (nunca como número). El 0 de FC10, IN19 y SC15 tiene su propia fila en el Diccionario:
  ausencia de información, no un valor de la escala 1–5.
- Consentimiento (CI1) obligatorio antes de cualquier pregunta del instrumento; queda guardado con
  fecha, hora y encuestador. Si no acepta, la encuesta termina (RECHAZO) y no se recontacta.

## Protección de datos (para el protocolo CEISH-PUCE)

Hechos verificados:
- Plataforma y base propias (no servicios de terceros para las respuestas): PostgreSQL 17 en un
  servidor de Strattos (VM 104), base exclusiva `af_puce` con usuario propio. Acceso público solo
  por HTTPS a través de Cloudflare Tunnel (sin puertos abiertos).
- Respaldo diario a las 03:00 (7 diarios, 4 semanales, 6 mensuales) **en el mismo servidor**.
- Administradores: cuenta individual (correo + contraseña con hash scrypt), sesión de 12 h.
  Encuestadores: contraseña compartida + selección de su nombre (trazabilidad por encuestador,
  sin cuenta individual).
- CRM (Twenty, `puce.aiagentrevenue.online`): solo datos de contacto de las empresas y de la
  gestión; las respuestas no van al CRM.
- Excel de análisis: sin nombre ni teléfono del encuestado ni del otro contacto
  (`config.exportar: false`). Sí incluye código de empresa (EMP-RUC), razón social y RUC.

Por completar con Strattos: proveedor y país del servidor, cifrado del disco, quién tiene acceso al
servidor, respaldo fuera del servidor y plazo de conservación/eliminación de los datos.

## Preguntas abiertas

- El guion dice 30–45 min; con 258 preguntas la estimación es 50–70 min. Revisar con la PMO.
- El guion ofrece responder «en línea» y «remitirle el enlace»: hoy la encuesta la registra
  siempre el encuestador (no hay enlace para que la empresa la llene sola).

- Carga de la base real en Twenty (simulada: 831 empresas sin errores; falta el OK).
- 259 empresas «Por validar» (CIIU fuera de manufactura): el encuestador confirma; si no aplica → «Fuera del universo».
- Borrar los registros de ejemplo de fábrica del Twenty.
- ¿Cuotas por ciudad o sector? (por ahora la cuota del reporte = tamaño de la muestra).
- Destinatarios y hora del reporte, si se envía por correo.

## Envío por los canales oficiales de Strattos (protección de datos)

Los encuestadores **no** usan su WhatsApp ni su correo personal. En «Compartir enlace» y en el
cuadro del consentimiento: «Enviar por WhatsApp de Strattos» y «Enviar desde
info@aiagentrevenue.online», con el celular y el correo de la base (editables). Cada botón aparece
solo cuando su canal está configurado en el stack.
- Al enviar se listan los celulares (WhatsApp confirmado, Teléfono 1, Teléfono 2, Otros teléfonos)
  y correos (correo confirmado, correo de la empresa) de la ficha; el encuestador pregunta
  «¿me confirma si su número es el 09…?» y elige, o escribe otro. El contacto elegido/nuevo queda
  como **confirmado** en la app y en Twenty (WhatsApp → «WhatsApp confirmado», el anterior pasa a
  «Otros teléfonos» con fecha y encuestador; correo → «Correo 2»). Para pruebas, desmarcar «Guardar».
- La app arma el enlace en el servidor y lo entrega a n8n (`lib/envios.js`; registro en la tabla
  `envios`: quién, cuándo, destino enmascarado y si salió). Máximo 6 envíos por empresa por hora.
- n8n «Antroforms PUCE > Envío de enlaces por correo» (`/webhook/antroforms-puce-correo`, activo):
  SMTP Strattos, remitente info@aiagentrevenue.online, botón con el enlace.
- n8n «Antroforms PUCE > Envío de enlaces por WhatsApp» (`/webhook/antroforms-puce-whatsapp`,
  activo): credencial WhatsApp Strattos, número 1204064976132168, llamada directa a la API de Meta con la plantilla, idioma y variables
  que manda la app (`tenants/puce.js → enviosOficiales.whatsapp.plantillas`: nombre y orden de
  variables). Encuesta: `campana_puce` (Spanish ECU, {{1}} nombre, {{2}} enlace). Consentimiento:
  `consentimiento_puce` (texto fijo + botón «Ir a Enlace» → `/c/{{1}}`, {{1}} = código del enlace).
  Tras enviar, el contacto de Chatwoot (cuenta 5, bandeja 21) recibe la etiqueta `template_dna`
  (se crea el contacto si no existe) para que Tera Strattos no lo atienda como lead.
- Ambos flujos verifican `Authorization: Bearer <ENVIOS_WEBHOOK_TOKEN>`.
- Stack `antroforms-puce`: `ENVIOS_CORREO_URL`, `ENVIOS_WHATSAPP_URL` (cuando haya plantilla) y
  `ENVIOS_WEBHOOK_TOKEN`.

## Estado «Contacto derivado» y operadoras en Chatwoot — 17/12/2026

- Nuevo estado **`CONTACTO_DERIVADO`** («Nos dieron otro contacto (llamar)»): la empresa pidió
  que responda otra persona y dio su número. Es un cierre de llamada (`contacto_derivado`) y la
  empresa sigue en la lista de llamadas. Primer caso: Pinturas Produtekn (Santiago Vasconez).
- Tera Strattos ya no responde a contactos con la etiqueta `template_dna`. El flujo de envío
  por WhatsApp agrega `puce` y `op-<operadora>` al contacto y guarda `operador_puce`; cuando el
  contacto responde, la conversación se etiqueta y se asigna a esa operadora.
- Chatwoot: Ambar Arauz, Adriana Paccha y Mishell Andrade (rol personalizado «Operador PUCE»,
  solo conversaciones asignadas o en las que participan; bandeja WhatsApp Strattos).
