import type { ReactNode } from "react";

/** Ayuda plegable nativa: el resumen siempre se ve y «Más info» abre el detalle. */
export function Ayuda({ resumen, children }: { resumen: string; children: ReactNode }) {
  return (
    <details className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-barra)] px-3 py-2 text-[12.5px] text-[var(--doc-texto-2)]">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 sm:min-h-0 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{resumen}</span>
        <span className="shrink-0 font-semibold text-[var(--doc-primario)] underline">Más info</span>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
