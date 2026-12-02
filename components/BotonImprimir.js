"use client";

export default function BotonImprimir({ texto = "Imprimir o guardar como PDF" }) {
  return (
    <button type="button" className="btn btn-primary no-imprimir" style={{ marginTop: 16 }} onClick={() => window.print()}>
      {texto}
    </button>
  );
}
