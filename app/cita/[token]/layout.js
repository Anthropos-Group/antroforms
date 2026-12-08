// Página pública de «Agendar cita» (correo de la campaña): no se indexa en buscadores.
export const metadata = { robots: { index: false, follow: false } };

export default function CitaLayout({ children }) {
  return children;
}
