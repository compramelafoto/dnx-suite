import type { Metadata } from "next";
import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { avisosParaTraer, cursosConPlanificacion } from "@/lib/registro-docente/material-estudiante";
import { formatearNota } from "@/lib/registro-docente/notas";
import { tpsDeLaCuenta, type EstadoTpParaEstudiante } from "@/lib/registro-docente/tp-estudiante";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mis cursos",
  robots: { index: false, follow: false },
};

const ESTADO_TP: Record<EstadoTpParaEstudiante, { texto: string; clase: string }> = {
  PENDIENTE: { texto: "Sin entregar", clase: "text-[var(--fo-warning)]" },
  BORRADOR: { texto: "Empezado, sin entregar", clase: "text-[var(--fo-warning)]" },
  ENTREGADO: { texto: "Entregado", clase: "text-[var(--fo-success)]" },
  CORREGIDO: { texto: "Corregido", clase: "text-[var(--fo-success)]" },
  CERRADO_SIN_ENTREGA: { texto: "Cerrado sin entrega", clase: "text-[var(--fo-muted)]" },
};

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Los cursos de secundaria en los que la cuenta fue vinculada por su docente.
 *
 * Es lo único que ve un estudiante, y es menor de edad: la lista sale de `tpsDeLaCuenta`, que
 * filtra por la cuenta de la sesión y nunca devuelve notas privadas, DNI ni reglas. No hay
 * ningún id en la URL: no hay forma de pedir los cursos de otra persona.
 *
 * Debajo de cada curso, sus trabajos prácticos publicados con la fecha, el estado de la entrega y
 * la nota (sólo si la docente ya aprobó la corrección).
 */
export default async function MisCursosEstudiantePage() {
  const user = await requireAuth();
  const [estudiantes, avisos, conPlanificacion] = await Promise.all([
    tpsDeLaCuenta(user.id),
    avisosParaTraer(user.id),
    cursosConPlanificacion(user.id),
  ]);

  // Del ciclo lectivo más reciente al más viejo (ya vienen ordenados).
  const ciclos = new Map<number, typeof estudiantes>();
  for (const e of estudiantes) ciclos.set(e.cicloLectivo, [...(ciclos.get(e.cicloLectivo) ?? []), e]);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Mis cursos</h1>
      </header>

      {estudiantes.length === 0 ? (
        <section className="fo-card text-sm text-[var(--fo-muted)]">Todavía no estás en ningún curso.</section>
      ) : (
        [...ciclos.entries()].map(([ciclo, cursos]) => (
          <section key={ciclo} className="space-y-3">
            <h2 className="text-lg font-semibold">Ciclo lectivo {ciclo}</h2>
            <ul className="grid gap-3 md:grid-cols-2">
              {cursos.map((c) => (
                <li key={c.estudianteId} className="fo-card space-y-1">
                  <p className="font-medium">{c.curso}</p>
                  <p className="text-sm text-[var(--fo-muted)]">{c.escuela}</p>
                  <p className="text-xs text-[var(--fo-muted)]">Docente: {c.docente}</p>
                  {avisos.get(c.cursoId) ? (
                    <p className="mt-2 whitespace-pre-line rounded-lg border border-[var(--fo-warning)] p-3 text-sm">
                      {`📌 Para la próxima clase (Clase ${avisos.get(c.cursoId)!.numero} · ${avisos.get(c.cursoId)!.titulo}) traé: ${avisos.get(c.cursoId)!.paraTraer}`}
                    </p>
                  ) : null}
                  {conPlanificacion.has(c.cursoId) ? (
                    <p className="pt-1 text-sm">
                      <Link href={`/portal/mis-cursos/${c.cursoId}`} className="font-medium underline">
                        Material de estudio
                      </Link>
                    </p>
                  ) : null}
                  {c.tps.length === 0 ? (
                    <p className="pt-2 text-sm text-[var(--fo-muted)]">Todavía no hay trabajos prácticos publicados</p>
                  ) : (
                    <ul className="space-y-2 pt-2">
                      {c.tps.map((tp) => {
                        const estado = ESTADO_TP[tp.estadoParaEstudiante];
                        return (
                          <li key={tp.codigo}>
                            <Link
                              href={`/estudiantes/tp/${tp.codigo}`}
                              className="block rounded-lg border border-[var(--fo-border)] p-3 text-sm hover:bg-[var(--fo-muted-soft)]"
                            >
                              <span className="block font-medium">{tp.titulo}</span>
                              <span className="block text-xs text-[var(--fo-muted)]">
                                {tp.entregaHasta ? `Entrega: ${dia(tp.entregaHasta)}` : "Sin fecha de entrega"}
                              </span>
                              <span className={`block text-xs font-medium ${estado.clase}`}>
                                {estado.texto}
                                {tp.estadoParaEstudiante === "CORREGIDO" && tp.nota !== null ? ` · Nota ${formatearNota(tp.nota)}` : ""}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
