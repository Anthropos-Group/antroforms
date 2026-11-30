/** @type {import('next').NextConfig} */
const nextConfig = {
  // Genera un build autocontenido (server.js + node_modules mínimos) —
  // hace que la imagen de Docker sea mucho más chica y rápida de levantar.
  output: "standalone",
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Nadie puede embeber la app en un iframe (clickjacking).
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
      {
        // Respuestas de API con datos de clientes: nunca en caché intermedia (Cloudflare).
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
      // Firma del consentimiento y encuesta por enlace: la ubicación del dispositivo se
      // pide (con permiso del encuestado) como evidencia para el comité de ética. En el
      // resto de la app sigue bloqueada. Al coincidir la misma cabecera, gana la última.
      {
        source: "/c/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" }],
      },
      {
        source: "/e/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" }],
      },
    ];
  },
};

module.exports = nextConfig;
