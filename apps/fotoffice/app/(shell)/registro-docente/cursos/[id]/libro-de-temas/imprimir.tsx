"use client";

/** Abre el diálogo de impresión del navegador; ahí también se puede guardar como PDF. */
export function BotonImprimir() {
  return (
    <button type="button" onClick={() => window.print()} className="fo-btn fo-btn-primary text-sm print:hidden">
      Imprimir
    </button>
  );
}
