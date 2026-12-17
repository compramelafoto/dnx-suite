import Link from "next/link";
import { redirect } from "next/navigation";
import { Upload } from "lucide-react";
import { Ayuda } from "@/components/docente/ayuda";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { listarPlanificaciones, obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { NOMBRE_NIVEL, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { BorrarPlanificacion } from "../_componentes/borrar-planificacion";
import { CopiarPlanificacion } from "../_componentes/copiar-planificacion";
import { DatosPlanificacion } from "../_componentes/datos-planificacion";
import { EditorUnidades, type UnidadResumen } from "../_componentes/editor-unidades";

export const dynamic = "force-dynamic";

// Un enlace con la forma del Boton secundario del kit (Boton es un <button> y acá se navega).
const ENLACE_SECUNDARIO =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3.5 py-2 text-[13px] font-semibold text-[var(--doc-texto-boton)] transition-colors duration-200 hover:bg-[var(--doc-barra)] motion-reduce:transition-none sm:min-h-0";

export default async function PlanificacionPage({ params }: { params: Promise<{ pid: string }> }) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid } = await params;
  const plan = await obtenerPlanificacion(workspace.id, pid);
  // Si se borró (o no es de este espacio), se vuelve a la lista en vez de mostrar un error.
  if (!plan) redirect("/registro-docente/planificaciones");
  const cursos = (await listarPlanificaciones(workspace.id)).find((p) => p.id === pid)?.cursos ?? [];
  const totalClases = plan.unidades.reduce((s, u) => s + u.clases.length, 0);

  // Al cliente va sólo lo que muestra la lista (sin notas privadas ni claves de archivos).
  const unidades: UnidadResumen[] = plan.unidades.map((u) => ({
    id: u.id,
    titulo: u.titulo,
    descripcion: u.descripcion,
    clases: u.clases.map((c) => ({
      id: c.id,
      numero: c.numero,
      titulo: c.titulo,
      temas: c.temas,
      materiales: c.materiales.length,
      tieneTp: c.tpModelo !== null,
      tieneTarea: Boolean(c.tarea),
    })),
  }));

  return (
    <div className="space-y-6">
      <Link href="/registro-docente/planificaciones" className="text-sm text-[var(--doc-texto-2)]">
        ← Planificaciones
      </Link>
      <PageHeader
        title={plan.titulo}
        description={`${[plan.materia, plan.anio, NOMBRE_NIVEL[plan.nivel as NivelEducativo] ?? plan.nivel].filter(Boolean).join(" · ")} · ${plan.unidades.length} ${plan.unidades.length === 1 ? "unidad" : "unidades"} · ${totalClases} ${totalClases === 1 ? "clase" : "clases"}`}
        actions={
          puedeEditar ? (
            <>
              <Link href={`/registro-docente/planificaciones/${plan.id}/publicar`} className={ENLACE_SECUNDARIO}>
                <Upload aria-hidden className="size-4 shrink-0" />
                Publicar en la biblioteca
              </Link>
              <CopiarPlanificacion pid={plan.id} titulo={plan.titulo} />
            </>
          ) : null
        }
      />

      {cursos.length ? (
        <p className="text-sm">
          <span className="text-[var(--doc-texto-2)]">La siguen: </span>
          {cursos.map((c, i) => (
            <span key={c.id}>
              {i ? ", " : ""}
              <Link href={`/registro-docente/cursos/${c.id}`} className="hover:underline">
                {c.nombre}
              </Link>
            </span>
          ))}
        </p>
      ) : null}

      {puedeEditar ? (
        <Ayuda resumen="Arrastrá desde la manija para reordenar unidades y clases. Todo se guarda solo.">
          Para pasar una clase a otra unidad, abrí el ⋯ de la clase y elegí «Mover a otra unidad…»: queda al final de esa
          unidad. Tocá el título de una clase para cargar sus temas, la tarea, el TP y el material.
        </Ayuda>
      ) : null}

      {puedeEditar ? (
        <details className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4">
          <summary className="flex min-h-10 cursor-pointer items-center text-[14.5px] font-bold text-[var(--doc-texto)] sm:min-h-0">Datos de la planificación</summary>
          <div className="mt-3">
            <DatosPlanificacion
              pid={plan.id}
              inicial={{
                titulo: plan.titulo,
                materia: plan.materia,
                anio: plan.anio,
                nivel: plan.nivel as NivelEducativo,
                descripcion: plan.descripcion,
              }}
            />
          </div>
        </details>
      ) : plan.descripcion ? (
        <p className="whitespace-pre-line text-sm">{plan.descripcion}</p>
      ) : null}

      <EditorUnidades pid={plan.id} unidades={unidades} puedeEditar={puedeEditar} />

      {puedeEditar ? <BorrarPlanificacion pid={plan.id} cursos={cursos.length} /> : null}
    </div>
  );
}
