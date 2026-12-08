import { ClipboardCheck, GraduationCap, Headphones } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { puedeGestionarCapacitaciones, requireCapacitaciones } from "@/lib/capacitaciones/acceso";
import { materialesDelEspacio } from "@/lib/capacitaciones/almacen";

export const dynamic = "force-dynamic";

function fecha(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

/** Los materiales de estudio del espacio. Cada uno se abre en una pestaña aparte, a pantalla completa. */
export default async function CapacitacionesPage() {
  const ctx = await requireCapacitaciones();
  const [materiales, gestiona] = await Promise.all([materialesDelEspacio(ctx.workspaceId), puedeGestionarCapacitaciones(ctx)]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Capacitaciones"
        description="Los materiales de estudio del equipo. Se pueden leer o escuchar, y cada persona ve su propio avance."
      />
      {materiales.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Todavía no hay materiales de estudio en este espacio.
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {materiales.map((m) => (
            <li key={m.slug} className="flex flex-col gap-3 rounded-lg border bg-card p-5">
              <div className="flex items-start gap-3">
                <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 space-y-1">
                  <h2 className="text-base font-semibold leading-snug">{m.titulo}</h2>
                  {m.descripcion ? <p className="text-sm text-muted-foreground">{m.descripcion}</p> : null}
                  {m.actualizado ? <p className="text-xs text-muted-foreground">Actualizado el {fecha(m.actualizado)}</p> : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
              <a
                href={`/capacitaciones/ver/${m.slug}/index.html`}
                target="_blank"
                rel="noopener"
                className="inline-flex w-fit items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                <Headphones className="h-4 w-4" aria-hidden />
                Abrir para estudiar
              </a>
              {gestiona ? (
                <a href={`/capacitaciones/avance/${m.slug}`} className="inline-flex w-fit items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted">
                  <ClipboardCheck className="h-4 w-4" aria-hidden />
                  Avance del equipo
                </a>
              ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
