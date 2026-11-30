// Página pública del encuestado (enlace): no se indexa en buscadores.
export const metadata = { robots: { index: false, follow: false } };

export default function EnlaceLayout({ children }) {
  return children;
}
