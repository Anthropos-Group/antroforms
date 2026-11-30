// Firma pública del consentimiento: no se indexa en buscadores.
export const metadata = { robots: { index: false, follow: false } };

export default function ConsentimientoLayout({ children }) {
  return children;
}
