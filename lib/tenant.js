// Cliente (tenant) de este despliegue. Cada cliente corre en su propio contenedor
// con su propia base de datos y su propio Twenty; la variable TENANT elige cuál de
// las configuraciones de `tenants/` aplica. Sin TENANT se asume EDIMCA, para que
// el despliegue que ya está en producción siga igual sin tocar sus variables.

const TENANTS = {
  edimca: require("../tenants/edimca"),
  coop23dejulio: require("../tenants/coop23dejulio"),
  puce: require("../tenants/puce"),
};

const TENANT_DEFAULT = "edimca";

// Tipos de envío oficial con plantilla de WhatsApp. La carta («carta», «encuesta_carta»)
// solo cuando su plantilla lleva el PDF (documento: "carta"); si no, va solo por correo.
function tiposWhatsApp(envios) {
  const plantillas = envios?.whatsapp?.plantillas || {};
  return ["encuesta", "consentimiento", "carta", "encuesta_carta"].filter((t) => {
    const p = plantillas[t];
    if (!p) return false;
    if (t === "carta" || t === "encuesta_carta") return typeof p === "object" && p.documento === "carta";
    return true;
  });
}

function idTenant() {
  return (process.env.TENANT || TENANT_DEFAULT).trim().toLowerCase();
}

function tenant(id = idTenant()) {
  const config = TENANTS[id];
  if (!config) {
    throw new Error(`TENANT desconocido: "${id}". Valores válidos: ${Object.keys(TENANTS).join(", ")}`);
  }
  return config;
}

// Lo que el navegador necesita saber del cliente (sin nombres de campos internos).
function tenantPublico(config = tenant()) {
  return {
    id: config.id,
    nombre: config.nombre,
    marca: config.marca,
    etiquetas: config.etiquetas,
    gestionMensual: config.gestionMensual,
    avanceObligatorio: Boolean(config.avanceObligatorio),
    retomarParciales: Boolean(config.retomarParciales),
    enlace: Boolean(config.enlaceAutoadministrado),
    enlaceDias: config.enlaceAutoadministrado?.diasVigencia || 30,
    enlaceMensaje: config.enlaceAutoadministrado?.mensaje || null,
    enlaceAsunto: config.enlaceAutoadministrado?.asunto || null,
    // Envío por los canales oficiales (lib/envios.js): sin WhatsApp/correo personales.
    // Cada canal se activa recién cuando el stack tiene su webhook de n8n.
    envios:
      config.enviosOficiales && (process.env.ENVIOS_WHATSAPP_URL || process.env.ENVIOS_CORREO_URL)
        ? {
            whatsapp: !!(config.enviosOficiales.whatsapp && process.env.ENVIOS_WHATSAPP_URL),
            // Tipos que salen por WhatsApp (tienen plantilla); los demás, solo por correo.
            whatsappTipos: tiposWhatsApp(config.enviosOficiales),
            correo: !!(config.enviosOficiales.correo && process.env.ENVIOS_CORREO_URL),
            remitente: config.enviosOficiales.correo?.remitente || null,
          }
        : null,
    // Carta de presentación (PDF en /carta) que se envía desde el menú «Enviar».
    carta: Boolean(config.cartaPresentacion),
    consentimiento: config.consentimientoFirmado
      ? { pregunta: config.consentimientoFirmado.pregunta, preguntaNombre: config.consentimientoFirmado.preguntaNombre || null, dias: config.consentimientoFirmado.diasVigencia || 15, bloquear: !!config.consentimientoFirmado.bloquearEncuesta }
      : null,
    metaPorGrupo: config.metaPorGrupo,
    estados: config.twenty.estados,
    cierres: Object.keys(config.twenty.estadosCierre || {}),
    estadosExcluidos: config.twenty.estadosExcluidos,
  };
}

// Valor de un campo de Twenty, admitiendo rutas con punto ("name.firstName") y los
// campos compuestos de Twenty (teléfonos, montos) que llegan como objeto.
function leerCampo(person, campo) {
  if (!campo || !person) return null;
  let valor = campo.split(".").reduce((obj, k) => (obj == null ? undefined : obj[k]), person);
  if (valor && typeof valor === "object") {
    valor = valor.primaryPhoneNumber ?? valor.amountMicros ?? valor.primaryEmail ?? null;
  }
  return valor === undefined ? null : valor;
}

module.exports = { tiposWhatsApp, TENANTS, tenant, tenantPublico, idTenant, leerCampo };
