import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { asistenciaDelCurso, obtenerCurso, reglasDeEstudiante } from "@/lib/registro-docente/servidor";
import { fechaArgentina, resumirAsistencia } from "@/lib/registro-docente/asistencia";
import { tpsDelCurso } from "@/lib/registro-docente/tp-servidor";
import { claseDelDia } from "@/lib/registro-docente/avance-servidor";
import { listarPlanificaciones } from "@/lib/registro-docente/plan-servidor";
import { Avisos } from "../../_componentes/avisos";
import { CursoNav } from "../../_componentes/curso-nav";
import { PegarPadron } from "../../_componentes/pegar-padron";
import { ElegirPlanificacion, type OpcionPlan } from "../../planificaciones/_componentes/elegir-planificacion";

export const dynamic = "force-dynamic";

export default async function CursoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id } = await params;
  const { error, ok } = await searchParams;
  const curso = await obtenerCurso(workspace.id, id);
  if (!curso) notFound();
  const [asistencia, tps, planes, hoy] = await Promise.all([
    asistenciaDelCurso(curso.id),
    tpsDelCurso(workspace.id, curso.id),
    listarPlanificaciones(workspace.id),
    claseDelDia(workspace.id, curso.id, fechaArgentina()),
  ]);
  const nombrePeriodo = new Map(curso.reglas.valores.periodos.map((p) => [p.clave, p.nombre]));
  const activos = curso.estudiantes.filter((e) => !e.bajaAt).length;

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--fo-muted)]">← {curso.escuela.nombre}{curso.escuela.numero ? ` N.° ${curso.escuela.numero}` : ""}</Link>
      <PageHeader
        title={curso.nombre}
        description={`Ciclo ${curso.cicloLectivo} · ${activos} ${activos === 1 ? "estudiante" : "estudiantes"} · ${asistencia.clases} ${asistencia.clases === 1 ? "clase con asistencia" : "clases con asistencia"}`}
      />
      <CursoNav cursoId={curso.id} activa="padron" periodos={curso.reglas.valores.periodos} />
      <Avisos error={error} ok={ok} />
      <SeccionPlanificacion
        cursoId={curso.id}
        curso={{ materia: curso.materia, anio: curso.anio }}
        actual={curso.planificacionId}
        planes={planes}
        avance={hoy ? { proxima: hoy.proxima?.numero ?? null, ...hoy.avance } : null}
        puedeEditar={puedeEditar}
      />

      {curso.estudiantes.length ? (
        <div className="overflow-x-auto rounded border border-[var(--fo-border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--fo-surface-muted)] text-left">
              <tr>
                <th className="p-2">#</th>
                <th className="p-2">Estudiante</th>
                <th className="p-2">DNI</th>
                <th className="p-2">Cond.</th>
                <th className="p-2 text-right">Faltas</th>
                <th className="p-2 text-right">Asistencia</th>
              </tr>
            </thead>
            <tbody>
              {curso.estudiantes.map((e) => {
                const reglas = reglasDeEstudiante(curso, e);
                const r = resumirAsistencia(asistencia.porEstudiante.get(e.id) ?? [], reglas);
                const baja = Boolean(e.bajaAt);
                return (
                  <tr key={e.id} className={`border-t border-[var(--fo-border)] ${baja ? "bg-[var(--fo-surface-muted)] text-[var(--fo-muted)]" : ""}`}>
                    <td className="p-2">{e.orden}</td>
                    <td className="p-2">
                      <Link href={`/registro-docente/cursos/${curso.id}/estudiantes/${e.id}`} className="hover:underline">
                        {e.apellido}
                        {e.nombre ? `, ${e.nombre}` : ""}
                      </Link>
                      {reglas.ppi ? <span className="ml-2 rounded bg-[var(--fo-accent-soft)] px-1.5 py-0.5 text-xs">PPI</span> : null}
                      {baja ? <span className="ml-2 text-xs">(baja{e.bajaMotivo ? `: ${e.bajaMotivo}` : ""})</span> : null}
                    </td>
                    <td className="p-2">{e.dni ?? "—"}</td>
                    <td className="p-2">{e.condicion}</td>
                    <td className={`p-2 text-right ${r.superaLimite ? "font-semibold text-[var(--fo-danger)]" : r.cercaDelLimite ? "text-[var(--fo-warning)]" : ""}`}>
                      {String(r.faltas).replace(".", ",")}
                      {reglas.limiteFaltas !== null ? ` / ${reglas.limiteFaltas}` : ""}
                    </td>
                    <td className="p-2 text-right">{r.porcentaje === null ? "—" : `${String(r.porcentaje).replace(".", ",")} %`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">El curso todavía no tiene estudiantes. Pegá el padrón acá abajo.</div>
      )}

      <section className="fo-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Trabajos prácticos</h2>
          {puedeEditar ? (
            <Link href={`/registro-docente/cursos/${curso.id}/tp/nuevo`} className="fo-btn fo-btn-primary">
              Nuevo TP
            </Link>
          ) : null}
        </div>
        {tps.length ? (
          <ul className="divide-y divide-[var(--fo-border)]">
            {tps.map((tp) => (
              <li key={tp.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <Link href={`/registro-docente/cursos/${curso.id}/tp/${tp.id}`} className="font-medium hover:underline">
                    {tp.titulo}
                  </Link>
                  <p className="fo-helper">
                    {nombrePeriodo.get(tp.periodo) ?? tp.periodo}
                    {tp.entregaHasta ? ` · entrega ${tp.entregaHasta.slice(8, 10)}/${tp.entregaHasta.slice(5, 7)}` : ""}
                    {" · "}
                    {!tp.publicadoAt ? "sin publicar" : tp.cerradoAt ? "entregas cerradas" : "publicado"}
                  </p>
                </div>
                <p className="text-sm text-[var(--fo-muted)]">
                  Entregaron {tp.entregadas} · faltan {tp.faltan} ·{" "}
                  <span className={tp.porCorregir ? "font-medium text-[var(--fo-warning)]" : ""}>por corregir {tp.porCorregir}</span> · aprobadas{" "}
                  {tp.aprobadas}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--fo-muted)]">
            Todavía no hay trabajos prácticos. Con «Nuevo TP» escribís las consignas y los estudiantes entregan sacando fotos desde el celular.
          </p>
        )}
      </section>

      {puedeEditar ? <PegarPadron cursoId={curso.id} abierto={curso.estudiantes.length === 0} /> : null}
    </div>
  );
}

const normal = (v: string) => v.trim().toLocaleLowerCase("es");

/**
 * Qué planificación sigue el curso y por dónde va. En el selector van primero las de la misma
 * materia y año que el curso.
 */
function SeccionPlanificacion({
  cursoId,
  curso,
  actual,
  planes,
  avance,
  puedeEditar,
}: {
  cursoId: string;
  curso: { materia: string; anio: string };
  actual: string | null;
  planes: { id: string; titulo: string; materia: string; anio: string; cantidadClases: number }[];
  avance: { proxima: number | null; dadas: number; total: number } | null;
  puedeEditar: boolean;
}) {
  const plan = planes.find((p) => p.id === actual) ?? null;
  const parecida = (p: { materia: string; anio: string }) => normal(p.materia) === normal(curso.materia) && normal(p.anio) === normal(curso.anio);
  const opcion = (p: (typeof planes)[number]): OpcionPlan => ({
    id: p.id,
    titulo: p.titulo,
    detalle: [p.materia, p.anio, `${p.cantidadClases} ${p.cantidadClases === 1 ? "clase" : "clases"}`].filter(Boolean).join(" · "),
  });
  const base = `/registro-docente/cursos/${cursoId}`;
  let progreso = "";
  if (plan && avance) {
    if (avance.total === 0) progreso = "La planificación todavía no tiene clases.";
    else if (avance.proxima === null) progreso = `Ya dio las ${avance.total} clases.`;
    else progreso = `Va por la clase ${avance.proxima} de ${avance.total}.`;
  }

  return (
    <section className="fo-card space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Planificación</h2>
          {plan ? (
            <p className="text-sm">
              {/* Planificación, clase de hoy y libro de temas piden permiso de edición. */}
              {puedeEditar ? (
                <Link href={`/registro-docente/planificaciones/${plan.id}`} className="font-medium hover:underline">
                  {plan.titulo}
                </Link>
              ) : (
                <span className="font-medium">{plan.titulo}</span>
              )}
              {progreso ? <span className="text-[var(--fo-muted)]"> · {progreso}</span> : null}
            </p>
          ) : (
            <p className="text-sm text-[var(--fo-muted)]">
              Este curso no sigue ninguna planificación.{" "}
              {puedeEditar && planes.length === 0 ? (
                <Link href="/registro-docente/planificaciones" className="text-[var(--fo-accent)] hover:underline">
                  Armá la primera
                </Link>
              ) : null}
            </p>
          )}
        </div>
        {puedeEditar ? (
          <div className="flex flex-wrap gap-2">
            {plan ? (
              <Link href={`${base}/clase`} className="fo-btn fo-btn-primary text-sm">
                Clase de hoy
              </Link>
            ) : null}
            <Link href={`${base}/libro-de-temas`} className="fo-btn fo-btn-secondary text-sm">
              Libro de temas
            </Link>
          </div>
        ) : null}
      </div>
      {puedeEditar && planes.length ? (
        <ElegirPlanificacion
          cursoId={cursoId}
          actual={actual}
          parecidas={planes.filter(parecida).map(opcion)}
          otras={planes.filter((p) => !parecida(p)).map(opcion)}
        />
      ) : null}
    </section>
  );
}
