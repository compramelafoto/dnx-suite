import type { SelectHTMLAttributes } from "react";

/** Menú desplegable nativo: ancho completo en celular y compacto (220–320 px) desde sm. */
export function Selector({ className = "", ...resto }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`min-h-10 w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-2.5 py-1.5 text-[13px] text-[var(--doc-texto-boton)] sm:min-h-0 sm:w-auto sm:min-w-[220px] sm:max-w-[320px] ${className}`}
      {...resto}
    />
  );
}
