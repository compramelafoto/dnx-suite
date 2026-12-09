import Link from "next/link";
import type { AvisoPendiente } from "@/lib/labs-compartidos/avisos";

/** Los avisos de «tu laboratorio cambió la lista» que esperan respuesta. Sin avisos, no muestra nada. */
export function AvisosListaLab({ avisos }: { avisos: AvisoPendiente[] }) {
  if (avisos.length === 0) return null;
  return (
    <section
      className="space-y-2"
      aria-label="Avisos de listas de laboratorios"
    >
      {avisos.map((a) => (
        <div
          key={a.id}
          className="fo-card flex flex-wrap items-center justify-between gap-3 !p-4"
          role="status"
        >
          <p className="text-sm font-medium text-[var(--fo-text)]">{a.texto}</p>
          <Link
            href={`/ventas/costos/avisos/${a.id}`}
            className="fo-btn fo-btn-primary text-sm"
          >
            Revisar
          </Link>
        </div>
      ))}
    </section>
  );
}
