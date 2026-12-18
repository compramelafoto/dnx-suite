import Link from "next/link";
import { BookOpen, Library } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { claseBoton } from "@/components/docente/boton";
import { Ayuda } from "@/components/docente/ayuda";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { listarPlanificaciones } from "@/lib/registro-docente/plan-servidor";
import { NOMBRE_NIVEL, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { CopiarPlanificacion } from "./_componentes/copiar-planificacion";
import { NuevaPlanificacionDesplegable } from "./_componentes/datos-planificacion";

export const dynamic = "force-dynamic";

export default async function PlanificacionesPage() {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const planes = await listarPlanificaciones(workspace.id);

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--doc-texto-2)]">
        ← Registro docente
      </Link>
      <PageHeader
        title="Planificaciones"
        actions={
          <Link href="/registro-docente/biblioteca" className={claseBoton("secundario")}>
            <Library aria-hidden className="size-4 shrink-0" />
            Biblioteca
          </Link>
        }
      />
      <Ayuda resumen="Tu planificación clase por clase, agrupada en unidades.">
        Una misma planificación la pueden seguir varios cursos, y cada curso avanza a su ritmo. El curso elige qué
        planificación sigue desde su propia pantalla.
      </Ayuda>

      {puedeEditar ? <NuevaPlanificacionDesplegable /> : null}

      {planes.length === 0 ? (
        <Vacio icono={BookOpen} titulo="Todavía no hay planificaciones" texto="Armá la primera o copiá una de la biblioteca." />
      ) : (
        <ul className="space-y-3">
          {planes.map((p) => {
            const datos = [p.materia, p.anio, NOMBRE_NIVEL[p.nivel as NivelEducativo] ?? p.nivel].filter(Boolean).join(" · ");
            return (
              <li key={p.id}>
                <Tarjeta>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <Link href={`/registro-docente/planificaciones/${p.id}`} className="min-w-0 flex-1 hover:underline">
                      <h2 title={p.titulo} className="truncate text-[16px] font-bold text-[var(--doc-texto)]">
                        {p.titulo}
                      </h2>
                      {datos ? <p className="truncate text-[13px] text-[var(--doc-texto-2)]">{datos}</p> : null}
                    </Link>
                    {puedeEditar ? <CopiarPlanificacion pid={p.id} titulo={p.titulo} /> : null}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px]">
                    <Etiqueta tono="verde">
                      {p.cantidadClases} {p.cantidadClases === 1 ? "clase" : "clases"}
                    </Etiqueta>
                    {p.cursos.length ? (
                      <span className="min-w-0">
                        <span className="text-[var(--doc-texto-2)]">La siguen: </span>
                        {p.cursos.map((c, i) => (
                          <span key={c.id}>
                            {i ? ", " : ""}
                            <Link href={`/registro-docente/cursos/${c.id}`} className="font-medium text-[var(--doc-primario)] hover:underline">
                              {c.nombre}
                            </Link>
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-[var(--doc-texto-2)]">Ningún curso la sigue todavía (se elige desde la pantalla del curso).</span>
                    )}
                  </div>
                </Tarjeta>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
