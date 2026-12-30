import { TEXTO_OPCION_ECONOMICA } from "@/lib/presupuestos/opcion-economica";

/** El botón a la página del paquete con QR, apenas el cliente vio los precios de su cotización. */
export function AvisoOpcionEconomica({ href }: { href: string }) {
  return (
    <aside className="no-imprimir flex flex-col gap-4 rounded-2xl border-2 border-dashed border-[var(--fo-accent)] bg-[var(--fo-accent-soft)] p-6 md:flex-row md:items-center md:justify-between md:p-8">
      <div>
        <p className="text-xl font-semibold tracking-tight">¿Se te va de presupuesto?</p>
        <p className="mt-1 text-sm">Tenemos otra forma de trabajar, con un QR en el salón, que te sale bastante menos. Te la explicamos en dos minutos.</p>
      </div>
      <a href={href} className="fo-btn fo-btn-primary shrink-0 justify-center px-5 py-3 text-center text-base font-semibold">
        {TEXTO_OPCION_ECONOMICA}
      </a>
    </aside>
  );
}
