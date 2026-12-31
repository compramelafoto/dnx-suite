import Link from "next/link";
import { redirect } from "next/navigation";
import { ListPlus, Upload } from "lucide-react";
import { Ayuda } from "@/components/docente/ayuda";
import { PageHeader } from "@/components/page-header";
import { claseBoton } from "@/components/docente/boton";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { listarPlanificaciones, obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { NOMBRE_NIVEL, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { ExportarPdf } from "../_componentes/exportar-pdf";
import { BorrarPlanificacion } from "../_componentes/borrar-planificacion";
import { CopiarPlanificacion } from "../_componentes/copiar-planificacion";
import { DatosPlanificacion } from "../_componentes/datos-planificacion";
import { EditorUnidades, type UnidadResumen } from "../_componentes/editor-unidades";

export const dynamic = "force-dynamic";

export default async function PlanificacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ cargadas?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid } = await params;
  const cargadas = Number((await searchParams).cargadas) || 0;
  const plan = await obtenerPlanificacion(workspace.id, pid);
  // Si se borró (o no es de este espacio), se vuelve a la lista en vez de mostrar un error.
  if (!plan) redirect("/registro-docente/planificaciones");
  const cursos = (await listarPlanificaciones(workspace.id)).find((p) => p.id === pid)?.cursos ?? [];
  const totalClases = plan.unidades.reduce((s, u) => s + u.clases.length, 0);
  const todas = plan.unidades.flatMap((u) => u.clases);
  // Sólo si cada sección tiene algo (nunca el texto): el diálogo avisa cuáles están vacías.
  const conContenido = {
    descripcionPlan: Boolean(plan.descripcion?.trim()),
    descripcionUnidad: plan.unidades.some((u) => Boolean(u.descripcion?.trim())),
    temas: todas.some((c) => Boolean(c.temas.trim())),
    tarea: todas.some((c) => Boolean(c.tarea?.trim())),
    paraTraer: todas.some((c) => Boolean(c.paraTraer?.trim())),
    tpModelo: todas.some((c) => c.tpModelo !== null),
    materiales: todas.some((c) => c.materiales.length > 0),
    archivos: todas.some((c) => c.materiales.some((m) => m.tipo === "ARCHIVO")),
    notasPrivadas: todas.some((c) => Boolean(c.notasPrivadas?.trim())),
  };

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
      <Link href="/registro-docente/planificaciones" className="text-sm text-[var(--doc-texto-2)]">
        ← Planificaciones
      </Link>
      <PageHeader
        title={plan.titulo}
        description={`${[plan.materia, plan.anio, NOMBRE_NIVEL[plan.nivel as NivelEducativo] ?? plan.nivel].filter(Boolean).join(" · ")} · ${plan.unidades.length} ${plan.unidades.length === 1 ? "unidad" : "unidades"} · ${totalClases} ${totalClases === 1 ? "clase" : "clases"}`}
        actions={
          <>
            <Link href={`/registro-docente/planificaciones/${plan.id}/recursos`} className={claseBoton("secundario")}>
              Recursos
            </Link>
            <Link href={`/registro-docente/planificaciones/${plan.id}/recursos#banco`} className={claseBoton("secundario")}>
              Banco de consignas
            </Link>
            <ExportarPdf href={`/registro-docente/planificaciones/${plan.id}/cuadernillo`} conContenido={conContenido} />
            {puedeEditar ? (
              <>
                <Link href={`/registro-docente/planificaciones/${plan.id}/cargar`} className={claseBoton("primario")}>
                  <ListPlus aria-hidden className="size-4 shrink-0" />
                  Cargar muchas clases
                </Link>
                <Link href={`/registro-docente/planificaciones/${plan.id}/publicar`} className={claseBoton("secundario")}>
                  <Upload aria-hidden className="size-4 shrink-0" />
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

      {cargadas > 0 ? (
        <p role="status" className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-primario-claro)] px-3 py-2 text-sm">
          ¡Listo! Se {cargadas === 1 ? "creó 1 clase" : `crearon ${cargadas} clases`}. Tocá cualquiera para completar sus temas, la tarea o el
          material.
        </p>
      ) : null}

      {puedeEditar && totalClases < 3 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[var(--doc-radio-tarjeta)] border border-dashed border-[var(--doc-primario)] bg-[var(--doc-superficie)] p-4">
          <p className="min-w-0 flex-[1_1_18rem] text-sm">
            <strong>¿Tenés muchas clases para cargar?</strong> Escribilas todas juntas, una por renglón, o subí tu planificación en PDF y que
            la IA las ordene. Se crean de una vez.
          </p>
          <Link href={`/registro-docente/planificaciones/${plan.id}/cargar`} className={claseBoton("primario")}>
            <ListPlus aria-hidden className="size-4 shrink-0" />
            Cargar muchas clases
          </Link>
        </div>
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
