import Link from "next/link";
import type { MeToca } from "@/lib/proyectos/me-toca";

function textoDias(dias: number | null): string {
  if (dias === null) return "Sin vencimiento";
  if (dias < 0) return dias === -1 ? "1 día atrasado" : `${-dias} días atrasado`;
  if (dias === 0) return "Vence hoy";
  return dias === 1 ? "Vence mañana" : `Vence en ${dias} días`;
}

/**
 * Bloque «Me toca ahora» del inicio: los trabajos que hoy están a mi cargo, con su etapa y cuándo
 * vence. Cada uno enlaza a su ficha.
 */
export function MeTocaAhora({ trabajos }: { trabajos: MeToca[] }) {
  const atrasados = trabajos.filter((t) => t.dias !== null && t.dias < 0).length;
  return (
    <section aria-labelledby="me-toca-titulo" className="fo-card space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="me-toca-titulo" className="text-base font-semibold text-[var(--fo-text)]">
          Me toca ahora
        </h2>
        <span className="text-xs text-[var(--fo-muted)]">
          {trabajos.length} {trabajos.length === 1 ? "trabajo" : "trabajos"}
          {atrasados > 0 ? <span className="font-medium text-[var(--fo-danger)]"> · {atrasados} atrasado{atrasados === 1 ? "" : "s"}</span> : null}
        </span>
      </div>
      <ul className="divide-y divide-[var(--fo-border)]">
        {trabajos.map((t) => (
          <li key={t.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <Link href={`/proyectos/${encodeURIComponent(t.id)}`} className="font-medium text-[var(--fo-accent)] hover:underline">
                {t.nombre}
              </Link>
              {t.etapa ? <span className="text-[var(--fo-muted)]"> · {t.etapa}</span> : null}
            </span>
            <span className={`text-xs ${t.dias !== null && t.dias < 0 ? "font-medium text-[var(--fo-danger)]" : "text-[var(--fo-muted)]"}`}>{textoDias(t.dias)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
