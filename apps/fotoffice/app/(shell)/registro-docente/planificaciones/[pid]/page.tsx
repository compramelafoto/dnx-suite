import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { listarPlanificaciones, obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { NOMBRE_NIVEL, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { BotonCuadernillo } from "../_componentes/boton-cuadernillo";
import { BorrarPlanificacion } from "../_componentes/borrar-planificacion";
import { CopiarPlanificacion } from "../_componentes/copiar-planificacion";
import { DatosPlanificacion } from "../_componentes/datos-planificacion";
import { EditorUnidades, type UnidadResumen } from "../_componentes/editor-unidades";

export const dynamic = "force-dynamic";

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
    materiales: u.materiales.map((m) => ({
      id: m.id,
      tipo: m.tipo,
      titulo: m.titulo,
      nombreArchivo: m.nombreArchivo,
      mime: m.mime,
      tamano: m.tamano,
      url: m.url,
      referencia: m.referencia,
    })),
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
      <Link href="/registro-docente/planificaciones" className="text-sm text-[var(--fo-muted)]">
        ← Planificaciones
      </Link>
      <PageHeader
        title={plan.titulo}
        description={`${[plan.materia, plan.anio, NOMBRE_NIVEL[plan.nivel as NivelEducativo] ?? plan.nivel].filter(Boolean).join(" · ")} · ${plan.unidades.length} ${plan.unidades.length === 1 ? "unidad" : "unidades"} · ${totalClases} ${totalClases === 1 ? "clase" : "clases"}`}
        actions={
          <>
            <Link href={`/registro-docente/planificaciones/${plan.id}/recursos`} className="fo-btn fo-btn-secondary text-sm">
              Recursos
            </Link>
            <Link href={`/registro-docente/planificaciones/${plan.id}/recursos#banco`} className="fo-btn fo-btn-secondary text-sm">
              Banco de consignas
            </Link>
            <BotonCuadernillo href={`/registro-docente/planificaciones/${plan.id}/cuadernillo`} texto="Descargar cuadernillo completo (PDF)" />
            {puedeEditar ? (
              <>
                <Link href={`/registro-docente/planificaciones/${plan.id}/publicar`} className="fo-btn fo-btn-secondary text-sm">
                  Publicar en la biblioteca
                </Link>
                <CopiarPlanificacion pid={plan.id} titulo={plan.titulo} />
              </>
            ) : null}
          </>
        }
      />

      {cursos.length ? (
        <p className="text-sm">
          <span className="text-[var(--fo-muted)]">La siguen: </span>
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
        <details className="fo-card p-5">
          <summary className="cursor-pointer font-semibold">Datos de la planificación</summary>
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
