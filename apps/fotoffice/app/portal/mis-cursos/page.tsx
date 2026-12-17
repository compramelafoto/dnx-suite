import type { Metadata } from "next";
import { requireAuth } from "@/lib/auth";
import { estudiantesDeLaCuenta } from "@/lib/registro-docente/cuentas-servidor";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mis cursos",
  robots: { index: false, follow: false },
};

/**
 * Los cursos de secundaria en los que la cuenta fue vinculada por su docente.
 *
 * Es lo único que ve un estudiante, y es menor de edad: la lista sale de `estudiantesDeLaCuenta`,
 * que filtra por la cuenta de la sesión y nunca devuelve notas privadas, DNI ni reglas. No hay
 * ningún id en la URL: no hay forma de pedir los cursos de otra persona.
 *
 * Las etapas 2 y 3 llenan cada curso con sus trabajos prácticos.
 */
export default async function MisCursosEstudiantePage() {
  const user = await requireAuth();
  const estudiantes = await estudiantesDeLaCuenta(user.id);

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
                  <p className="pt-2 text-sm text-[var(--fo-muted)]">Todavía no hay trabajos prácticos publicados</p>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
