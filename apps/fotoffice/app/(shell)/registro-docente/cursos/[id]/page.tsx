import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, CalendarCheck, Plus, Users } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { BarraAvance } from "@/components/docente/barra-avance";
import { claseBoton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Resumen } from "@/components/docente/resumen";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { asistenciaDelCurso, obtenerCurso, reglasDeEstudiante, resumenCurso, ultimasAsistencias } from "@/lib/registro-docente/servidor";
import { fechaArgentina, resumirAsistencia } from "@/lib/registro-docente/asistencia";
import { claseDelDia } from "@/lib/registro-docente/avance-servidor";
import { listarPlanificaciones } from "@/lib/registro-docente/plan-servidor";
import { tpsDelCurso } from "@/lib/registro-docente/tp-servidor";
import { Avisos } from "../../_componentes/avisos";
import { CursoNav } from "../../_componentes/curso-nav";
import { PegarPadron } from "../../_componentes/pegar-padron";
import { ElegirPlanificacion, type OpcionPlan } from "../../planificaciones/_componentes/elegir-planificacion";
import { FilaPadron, type DatosFilaPadron } from "./fila-padron";

export const dynamic = "force-dynamic";

/** Cuántas de las últimas clases se ven como cuadraditos en el padrón. */
const ULTIMAS = 6;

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
  const [asistencia, planes, hoy, resumen, ultimas, tps] = await Promise.all([
    asistenciaDelCurso(curso.id),
    listarPlanificaciones(workspace.id),
    claseDelDia(workspace.id, curso.id, fechaArgentina()),
    resumenCurso(workspace.id, curso.id),
    ultimasAsistencias(workspace.id, curso.id, ULTIMAS),
    tpsDelCurso(workspace.id, curso.id),
  ]);
  const nombrePeriodo = new Map(curso.reglas.valores.periodos.map((p) => [p.clave, p.nombre]));
  const activos = curso.estudiantes.filter((e) => !e.bajaAt).length;
  const base = `/registro-docente/cursos/${curso.id}`;

  const filas: DatosFilaPadron[] = curso.estudiantes.map((e) => {
    const reglas = reglasDeEstudiante(curso, e);
    const r = resumirAsistencia(asistencia.porEstudiante.get(e.id) ?? [], reglas);
    return {
      id: e.id,
      orden: e.orden,
      nombre: `${e.apellido}${e.nombre ? `, ${e.nombre}` : ""}`,
      dni: e.dni ?? null,
      condicion: e.condicion,
      ppi: reglas.ppi,
      baja: Boolean(e.bajaAt),
      bajaMotivo: e.bajaMotivo ?? null,
      faltas: r.faltas,
      limiteFaltas: reglas.limiteFaltas,
      porcentaje: r.porcentaje,
      ultimas: ultimas.get(e.id) ?? [],
    };
  });
  // Las columnas que en todo el curso saldrían con «—» no se muestran.
  const columnas = { dni: filas.some((f) => f.dni), asistencia: filas.some((f) => f.porcentaje !== null) };
  const th = "px-2 py-2 text-left text-xs font-semibold text-[var(--doc-texto-2)]";
  const thSecundaria = `hidden sm:table-cell ${th}`;

  return (
    <div className="space-y-5">
      <Link href="/registro-docente" className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← {curso.escuela.nombre}
        {curso.escuela.numero ? ` N.° ${curso.escuela.numero}` : ""}
      </Link>
      <PageHeader
        title={curso.nombre}
        description={`Ciclo ${curso.cicloLectivo} · ${activos} ${activos === 1 ? "estudiante" : "estudiantes"} · ${asistencia.clases} ${asistencia.clases === 1 ? "clase con asistencia" : "clases con asistencia"}`}
        actions={
          <>
            {/* El libro de temas pide permiso de edición, como hoy. */}
            {puedeEditar ? (
              <Link href={`${base}/libro-de-temas`} className={claseBoton("secundario")}>
                <BookOpen aria-hidden className="size-4 shrink-0" />
                Libro de temas
              </Link>
            ) : null}
            <Link href="/registro-docente/asistencia" className={claseBoton("primario")}>
              <CalendarCheck aria-hidden className="size-4 shrink-0" />
              Pasar lista
            </Link>
          </>
        }
      />
      <CursoNav cursoId={curso.id} activa="padron" periodos={curso.reglas.valores.periodos} />
      <Avisos error={error} ok={ok} />

      <Resumen
        items={[
          { valor: resumen.asistenciaPct === null ? "—" : `${resumen.asistenciaPct} %`, leyenda: "Asistencia del curso", tono: "verde" },
          { valor: String(resumen.cercaDelLimite), leyenda: "En riesgo por faltas", tono: "ambar" },
        ]}
      />

      <SeccionPlanificacion
        cursoId={curso.id}
        curso={{ materia: curso.materia, anio: curso.anio }}
        actual={curso.planificacionId}
        planes={planes}
        avance={hoy ? { proxima: hoy.proxima?.numero ?? null, ...hoy.avance } : null}
        puedeEditar={puedeEditar}
      />

      {filas.length ? (
        <Tarjeta titulo="Padrón" punto="coral">
          <table className="w-full text-[13px]">
            <thead>
              <tr>
                <th className={thSecundaria}>#</th>
                <th className={th}>Estudiante</th>
                {columnas.dni ? <th className={thSecundaria}>DNI</th> : null}
                <th className={thSecundaria}>Cond.</th>
                <th className={`${th} text-right`}>Faltas</th>
                {columnas.asistencia ? <th className={`${thSecundaria} text-right`}>Asistencia</th> : null}
                <th className={thSecundaria}>Últimas</th>
                {puedeEditar ? (
                  <th className={th}>
                    <span className="sr-only">Acciones</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <FilaPadron key={f.id} cursoId={curso.id} datos={f} columnas={columnas} puedeEditar={puedeEditar} />
              ))}
            </tbody>
          </table>
        </Tarjeta>
      ) : (
        <Vacio
          icono={Users}
          titulo="El curso todavía no tiene estudiantes"
          texto={puedeEditar ? "Pegá el padrón acá abajo." : "Todavía no se cargó el padrón."}
        />
      )}

      <Tarjeta
        titulo="Trabajos prácticos"
        punto="coral"
        acciones={
          puedeEditar ? (
            <Link href={`${base}/tp/nuevo`} className={claseBoton("primario")}>
              <Plus aria-hidden className="size-4 shrink-0" />
              Nuevo TP
            </Link>
          ) : null
        }
      >
        {tps.length ? (
          <ul className="divide-y divide-[var(--doc-separador)] text-[13px]">
            {tps.map((tp) => (
              <li key={tp.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 space-y-0.5">
                  <Link href={`${base}/tp/${tp.id}`} className="font-semibold text-[var(--doc-texto)] hover:underline">
                    {tp.titulo}
                  </Link>
                  <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--doc-texto-2)]">
                    <span>
                      {nombrePeriodo.get(tp.periodo) ?? tp.periodo}
                      {tp.entregaHasta ? ` · entrega ${tp.entregaHasta.slice(8, 10)}/${tp.entregaHasta.slice(5, 7)}` : ""}
                    </span>
                    {!tp.publicadoAt ? (
                      <Etiqueta tono="piedra">sin publicar</Etiqueta>
                    ) : tp.cerradoAt ? (
                      <Etiqueta tono="celeste">entregas cerradas</Etiqueta>
                    ) : (
                      <Etiqueta tono="verde">publicado</Etiqueta>
                    )}
                  </p>
                </div>
                <p className="text-xs text-[var(--doc-texto-2)]">
                  Entregaron {tp.entregadas} · faltan {tp.faltan} ·{" "}
                  <span className={tp.porCorregir ? "font-semibold text-[var(--doc-aviso)]" : ""}>por corregir {tp.porCorregir}</span> · aprobadas{" "}
                  {tp.aprobadas}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-[var(--doc-texto-2)]">
            Todavía no hay trabajos prácticos. Con «Nuevo TP» escribís las consignas y los estudiantes entregan sacando fotos desde el celular.
          </p>
        )}
      </Tarjeta>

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
  const conAvance = plan && avance && avance.total > 0 ? avance : null;

  return (
    <Tarjeta
      titulo="Planificación que sigue el curso"
      acciones={
        // Planificación, clase de hoy y libro de temas piden permiso de edición.
        puedeEditar && plan ? (
          <Link href={`${base}/clase`} className={claseBoton("secundario")}>
            Clase de hoy
          </Link>
        ) : null
      }
    >
      <div className="space-y-3 text-[13px]">
        {plan ? (
          <p>
            {puedeEditar ? (
              <Link href={`/registro-docente/planificaciones/${plan.id}`} className="font-semibold hover:underline">
                {plan.titulo}
              </Link>
            ) : (
              <span className="font-semibold">{plan.titulo}</span>
            )}
            {avance && avance.total === 0 ? <span className="text-[var(--doc-texto-2)]"> · La planificación todavía no tiene clases.</span> : null}
          </p>
        ) : (
          <p className="text-[var(--doc-texto-2)]">
            Este curso no sigue ninguna planificación.{" "}
            {puedeEditar && planes.length === 0 ? (
              <Link href="/registro-docente/planificaciones" className="font-semibold text-[var(--doc-primario)] hover:underline">
                Armá la primera
              </Link>
            ) : null}
          </p>
        )}
        {conAvance ? (
          <BarraAvance
            actual={conAvance.proxima === null ? conAvance.total : conAvance.dadas}
            total={conAvance.total}
            leyenda={conAvance.proxima === null ? `Ya dio las ${conAvance.total} clases.` : `Va por la clase ${conAvance.proxima} de ${conAvance.total}`}
          />
        ) : null}
        {puedeEditar && planes.length ? (
          <ElegirPlanificacion
            cursoId={cursoId}
            actual={actual}
            parecidas={planes.filter(parecida).map(opcion)}
            otras={planes.filter((p) => !parecida(p)).map(opcion)}
          />
        ) : null}
      </div>
    </Tarjeta>
  );
}
