# Varios clientes (multi-tenant)

Antroforms atiende a varios clientes con **un solo código** y **un despliegue por
cliente**. Cada cliente tiene:

| | EDIMCA | Cooperativa 23 de Julio |
|---|---|---|
| `TENANT` | `edimca` (por defecto) | `coop23dejulio` |
| Twenty CRM | instancia de EDIMCA | `cooperativa-23-de-julio.aiagentrevenue.online` |
| Base de datos | su proyecto de Supabase | base propia (Supabase u otro Postgres) |
| Contenedor | `antroforms-web-strattos` | p. ej. `antroforms-web-23dejulio` |
| Gestión | mes de gestión + meta por PDV | levantamiento único, por oficina, con rutas A/B/C/U |

Las bases van separadas a propósito: los datos de un cliente nunca comparten
tablas con los de otro, y cada uno puede respaldarse o borrarse por su cuenta.

## Dónde vive cada cosa

- `tenants/<id>.js` — configuración del cliente: campos de Twenty que alimentan la
  copia local, datos precargados que usan las reglas (`twenty.datos`), estados que
  se escriben al cerrar una encuesta, estados excluidos del buscador, campos de la
  limpieza nocturna, etiquetas ("PDV" / "Oficina"), si hay mes de gestión y meta, y
  migraciones que no se aplican (p. ej. el cuestionario de EDIMCA).
- `tenants/<id>.cuestionario.js` — cuestionario como datos (opcional; EDIMCA lo
  tiene en la migración 0002). Se carga con `scripts/cargar-cuestionario.js`.
- `lib/tenant.js` — lee `TENANT` en cada solicitud (no al compilar): la misma
  imagen de Docker sirve a cualquier cliente.

## Motor de rutas (cuestionarios con saltos)

Cada pregunta puede tener (ver `lib/encuesta-logica.js`):

- `codigo` (CI1, A2, SM3…) y `bloque` — para referirse a ella y para reportar el
  último bloque contestado.
- `tipo`: además de los de EDIMCA, `opcion_unica`, `opcion_multiple` (con opciones
  `excluyente` como "Ninguna"), `numero`, `escala` (0–10, Likert 1–5…) e
  `informativa` (indicación que solo se lee).
- `config.especiales: ["NS", "NR"]` — "No sabe" y "Prefiere no responder" se
  guardan como `{ "especial": "NS" }`, nunca como cero.
- `mostrar_si` — regla; si no se cumple, la pregunta queda "No aplica por ruta"
  (`N/A`) y la navegación la salta.
- `termina_si` — regla; si se cumple tras responderla, la encuesta termina ahí con
  `config.resultado` (p. ej. CI1 = No → `rechazo`).
- `config.calculo` — pregunta calculada (tipo de persona confirmado, ruta A/B/C/U).
- `{{dato}}` en el texto se reemplaza por el dato precargado del socio (A1).
- `config.grupo` (+ `config.grupo_texto`) — **tabla de afirmaciones**: las preguntas
  consecutivas de escala con el mismo grupo se muestran juntas en una pantalla (una
  fila por afirmación, con NS/NR). Cada afirmación sigue siendo su propia pregunta y
  su propia columna en la exportación. Ej.: LM01 del estudio de plantas (PUCE).

Reglas: `{ "pregunta": "RUTA", "op": "en", "valor": ["A","C"] }`,
`{ "cliente": "edad", "op": "vacio" }`, combinadas con `todas` / `alguna` / `no`.

El encuestador además puede **cerrar la llamada sin terminar** (parcial, cita, no
contacto, número incorrecto, informante no autorizado, fuera del universo) si el
cliente lo tiene configurado (`twenty.estadosCierre`). Se guarda lo respondido,
`encuestas.resultado` y `encuestas.ultimo_bloque`, y el estado va a Twenty.
Con `retomarParciales: true` en la configuración del cliente, al volver a abrir a
alguien cerrado como «parcial» o «cita» se cargan sus respuestas y se sigue donde
quedó, desde cualquier dispositivo (`GET /api/clientes/<id>/retomar`).

`exportacion` en la configuración del cliente elige el nombre de la columna de código
y los datos del listado que acompañan a cada encuesta en el Excel
(`{ codigo: "CODIGO_EMPRESA", datos: [{ header: "RUC", dato: "ruc" }] }`); sin ella
quedan las columnas de 23 de Julio.

## Levantar un cliente nuevo (ej. Cooperativa 23 de Julio)

1. **Base de datos**: basta con crear el proyecto de Supabase vacío. Al arrancar,
   el contenedor (`scripts/arranque.js`) aplica las migraciones con su `TENANT`
   (omite las de otros clientes), carga `tenants/<TENANT>.cuestionario.js` si aún
   no está, crea el administrador de `ADMIN_EMAIL`/`ADMIN_PASSWORD` si no existe y
   un "Encuestador de prueba" si no hay encuestadores. Se puede repetir sin riesgo.

2. **Cuestionario**: para cambiarlo después, editar el archivo y correr a mano

   ```bash
   TENANT=coop23dejulio SUPABASE_DB_URL=... node scripts/cargar-cuestionario.js
   ```

   Con `--dry-run` solo valida. Si el cuestionario ya tiene encuestas, crea una
   versión nueva en lugar de pisarlo.

3. **Administrador**: con `ADMIN_EMAIL` y `ADMIN_PASSWORD` en el stack (ver 5), o
   a mano con `node scripts/create-admin.js ...`.

4. **Twenty**: crear en `person` los campos personalizados de `tenants/coop23dejulio.js`
   (`codigoCliente`, `nombreOficina`, `ciudadOficina`, `codigoMuestra`, `celular`,
   `estadoGestion`, `tipoPersona`, `actividadEconomica`, `profesion`, `edad`, `sexo`,
   `cantonDomicilio`, `cantonActividad`, `antiguedadActividad`, `tieneRuc`) y cargar
   los socios. `tipoPersona` va normalizado a `NATURAL` / `JURIDICA`.

5. **Stack en Portainer**: el mismo repositorio con estas variables propias:

   ```
   TENANT=coop23dejulio
   CONTAINER_NAME=antroforms-web-23dejulio
   SUPABASE_DB_URL=<base de 23 de Julio>
   TWENTY_API_URL=https://cooperativa-23-de-julio.aiagentrevenue.online/rest
   TWENTY_API_KEY=<clave de ese Twenty>
   ENCUESTADOR_ACCESS_PASSWORD=<propia>
   ADMIN_SESSION_SECRET=<propio>
   CRON_SECRET=<propio>
   ADMIN_EMAIL=<usuario del administrador>
   ADMIN_PASSWORD=<contraseña temporal; cambiarla desde el panel>
   ```

   Y en Cloudflare Tunnel, un subdominio propio que apunte a
   `http://antroforms-web-23dejulio:3000`.

## Twenty y carga de socios (23 de Julio)

```bash
# Campos personalizados en el Twenty del cliente (sin --aplicar solo muestra el plan)
TENANT=coop23dejulio node scripts/twenty-esquema.js --aplicar

# Socios: simula por defecto; --aplicar carga los que falten (se puede repetir)
TENANT=coop23dejulio node scripts/cargar-socios.js --base=BASE_SOCIOS.xlsx \
  --oficinas=base_de_oficinas.xlsx [--muestra=muestra.xlsx] --aplicar
```

No se cargan cédula, datos financieros ni `TIPO PERSONA` (incluye la marca PEP).
El tipo de persona sale de `TIPO` (P = natural, C = jurídica).

Twenty de 23 de Julio trae registros de ejemplo de fábrica (personas sin código de
socio). La app los ignora (`twenty.requiereCodigo`), pero conviene borrarlos desde
Twenty antes de salir a campo.

**Excel para análisis** (Admin → Reportes → Exportar): hoja «Respuestas» con una
fila por llamada y una columna por código (CI1…L8; selección múltiple en columnas
1/0 como `A3_EMPLEO`; `NA` = no aplica por ruta, `NS`/`NR`; vacío = no se llegó a
preguntar) y hoja «Diccionario» con la etiqueta de cada valor. No incluye nombre ni
teléfono: el socio se identifica por su código.

El monitoreo de 23 de Julio muestra el avance por oficina y por resultado de la
llamada (`lib/avance.js`), en lugar del tablero por mes de EDIMCA.

## Base de empresas (PUCE, estudio de plantas)

```bash
TENANT=puce node scripts/cargar-empresas.js --base=base_empresas.xlsx [--aplicar]
```

Una fila por empresa (plantilla en `clientes/puce/documentos/`): código (o RUC),
nombre de la empresa, razón social, RUC, tipo de empresa, teléfonos y correo. Cada
empresa es un registro `person` en Twenty (nombre = nombre de la empresa).

`twenty.respuestasACampos` (`{ CODIGO_PREGUNTA: "campoTwenty" }`) copia respuestas
de la última gestión a campos de Twenty en el mismo PATCH del estado (otro contacto,
cita, encuestado). Solo escribe valores con contenido; los campos deben existir en
Twenty antes de desplegar (`scripts/twenty-esquema.js`).

`enlaceAutoadministrado` (PUCE): botón «Compartir enlace» en la pantalla del encuestador y
página pública `/e/<token>` donde el encuestado llena la encuesta por su cuenta (borrador en
la tabla `enlaces`, por código de pregunta). Al enviarla se registra con
`lib/registrar-encuesta.js`, igual que una encuesta del encuestador, a su nombre. Textos para
el encuestado en la pregunta: `config.texto_encuestado`, `ayuda_encuestado`,
`speech_encuestado`, `etiqueta_encuestado` (opciones) y `solo_encuestador` (se oculta).
Sin esa opción, nada cambia: la tabla queda vacía y el botón no aparece.

## Pendiente para 23 de Julio

- Datos que el instrumento deja en blanco: teléfono de verificación y correo del
  responsable (guion de apertura), lista de cooperativas de SM0 por ciudad y
  catálogo de productos de SM5.
- Cuotas por oficina/ciudad (`metaPorGrupo`), cuando llegue el diseño muestral.
