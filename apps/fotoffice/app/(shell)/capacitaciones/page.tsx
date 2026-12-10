import Link from "next/link";
import { ClipboardCheck, GraduationCap, Headphones, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { puedeGestionarCapacitaciones, requireCapacitaciones } from "@/lib/capacitaciones/acceso";
import { materialesDelEspacio } from "@/lib/capacitaciones/almacen";
import { agruparPorCategoria, etiquetasUsadas, tieneEtiqueta } from "@/lib/capacitaciones/catalogo";

export const dynamic = "force-dynamic";

function fecha(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function enlaceDeEtiqueta(etiqueta: string | null): string {
  return etiqueta ? `/capacitaciones?etiqueta=${encodeURIComponent(etiqueta)}` : "/capacitaciones";
}

/**
 * Los materiales de estudio del espacio, agrupados por categoría y con etiquetas para filtrar.
 * Cada uno se abre en una pestaña aparte, a pantalla completa.
 */
export default async function CapacitacionesPage({ searchParams }: { searchParams: Promise<{ etiqueta?: string | string[] }> }) {
  const ctx = await requireCapacitaciones();
  const [materiales, gestiona, sp] = await Promise.all([materialesDelEspacio(ctx.workspaceId), puedeGestionarCapacitaciones(ctx), searchParams]);

  const todas = etiquetasUsadas(materiales);
  const pedida = typeof sp.etiqueta === "string" ? sp.etiqueta.trim().toLocaleLowerCase("es") : "";
  const elegida = todas.find((e) => e.toLocaleLowerCase("es") === pedida) ?? null;
  const visibles = elegida ? materiales.filter((m) => tieneEtiqueta(m, elegida)) : materiales;
  const grupos = agruparPorCategoria(visibles);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Capacitaciones"
        description="Los cursos del equipo, ordenados por tema. Se pueden leer o escuchar, y cada persona ve su propio avance."
      />
      {materiales.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Todavía no hay materiales de estudio en este espacio.
        </div>
      ) : (
        <>
          {todas.length > 0 ? (
            <nav aria-label="Filtrar por etiqueta" className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Filtrar:</span>
              <Link
                href={enlaceDeEtiqueta(null)}
                aria-current={elegida ? undefined : "page"}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${elegida ? "hover:bg-muted" : "border-primary bg-primary text-primary-foreground"}`}
              >
                Todos ({materiales.length})
              </Link>
              {todas.map((e) => {
                const activa = e === elegida;
                return (
                  <Link
                    key={e}
                    href={enlaceDeEtiqueta(activa ? null : e)}
                    aria-current={activa ? "page" : undefined}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium ${activa ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                  >
                    {e}
                    {activa ? <X className="h-3 w-3" aria-label="Quitar filtro" /> : null}
                  </Link>
                );
              })}
            </nav>
          ) : null}

          {grupos.map((g) => (
            <section key={g.categoria} className="space-y-3">
              <h2 className="flex items-baseline gap-2 text-lg font-semibold">
                {g.categoria}
                <span className="text-sm font-normal text-muted-foreground">
                  {g.materiales.length === 1 ? "1 curso" : `${g.materiales.length} cursos`}
                </span>
              </h2>
              <ul className="grid gap-4 sm:grid-cols-2">
                {g.materiales.map((m) => (
                  <li key={m.slug} className="flex flex-col gap-3 rounded-lg border bg-card p-5">
                    <div className="flex items-start gap-3">
                      <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-base font-semibold leading-snug">{m.titulo}</h3>
                        {m.descripcion ? <p className="text-sm text-muted-foreground">{m.descripcion}</p> : null}
                        {m.actualizado ? <p className="text-xs text-muted-foreground">Actualizado el {fecha(m.actualizado)}</p> : null}
                      </div>
                    </div>
                    {m.etiquetas.length > 0 ? (
                      <ul className="flex flex-wrap gap-1.5" aria-label="Etiquetas">
                        {m.etiquetas.map((e) => (
                          <li key={e}>
                            <Link href={enlaceDeEtiqueta(e)} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground">
                              {e}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-auto flex flex-wrap items-center gap-3">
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
            </section>
          ))}
        </>
      )}
    </div>
  );
}
