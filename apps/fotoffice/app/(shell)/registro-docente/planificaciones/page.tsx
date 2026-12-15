import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { listarPlanificaciones } from "@/lib/registro-docente/plan-servidor";
import { NOMBRE_NIVEL, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { CopiarPlanificacion } from "./_componentes/copiar-planificacion";
import { DatosPlanificacion } from "./_componentes/datos-planificacion";

export const dynamic = "force-dynamic";

export default async function PlanificacionesPage() {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const planes = await listarPlanificaciones(workspace.id);

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--fo-muted)]">
        ← Registro docente
      </Link>
      <PageHeader
        title="Planificaciones"
        description="Tu planificación clase por clase, agrupada en unidades. Una misma planificación la pueden seguir varios cursos, y cada curso avanza a su ritmo."
        actions={
          <Link href="/registro-docente/biblioteca" className="fo-btn fo-btn-secondary">
            Biblioteca
          </Link>
        }
      />

      {planes.length === 0 ? (
        <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">
          Todavía no armaste ninguna planificación. Creá una acá abajo o copiá una de la biblioteca.
        </div>
      ) : (
        <ul className="space-y-3">
          {planes.map((p) => (
            <li key={p.id} className="fo-card space-y-3 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <Link href={`/registro-docente/planificaciones/${p.id}`} className="min-w-0 hover:underline">
                  <h2 className="text-lg font-semibold">{p.titulo}</h2>
                  <p className="text-sm text-[var(--fo-muted)]">
                    {[p.materia, p.anio, NOMBRE_NIVEL[p.nivel as NivelEducativo] ?? p.nivel].filter(Boolean).join(" · ")} · {p.cantidadClases}{" "}
                    {p.cantidadClases === 1 ? "clase" : "clases"}
                  </p>
                </Link>
                {puedeEditar ? <CopiarPlanificacion pid={p.id} titulo={p.titulo} /> : null}
              </div>
              <p className="text-sm">
                {p.cursos.length ? (
                  <>
                    <span className="text-[var(--fo-muted)]">La siguen: </span>
                    {p.cursos.map((c, i) => (
                      <span key={c.id}>
                        {i ? ", " : ""}
                        <Link href={`/registro-docente/cursos/${c.id}`} className="hover:underline">
                          {c.nombre}
                        </Link>
                      </span>
                    ))}
                  </>
                ) : (
                  <span className="text-[var(--fo-muted)]">Ningún curso la sigue todavía (se elige desde la pantalla del curso).</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}

      {puedeEditar ? (
        <section className="fo-card space-y-3 p-5">
          <h2 className="text-lg font-semibold">Nueva planificación</h2>
          <DatosPlanificacion />
        </section>
      ) : null}
    </div>
  );
}
