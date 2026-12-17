import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { libroDeTemas } from "@/lib/registro-docente/avance-servidor";
import { ESTADO_AVANCE_ETIQUETA } from "@/lib/registro-docente/planificacion";
import { BotonImprimir } from "./imprimir";

export const dynamic = "force-dynamic";

const fechaCorta = (iso: string) => iso.split("-").reverse().join("/");

function porcentaje(dadas: number, total: number): string {
  return total ? ` (${Math.round((dadas / total) * 100)} %)` : "";
}

/**
 * Libro de temas del curso: qué se dio cada día, con el número, título y temas que tenía la clase
 * del plan al momento de marcarla. Se imprime sin el menú del panel (ver `.libro-de-temas` en
 * globals.css).
 */
export default async function LibroDeTemasPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspace } = await requireRegistro("MANAGE");
  const { id } = await params;
  const libro = await libroDeTemas(workspace.id, id);
  if (!libro) notFound();
  const { curso, filas, avance } = libro;
  const base = `/registro-docente/cursos/${curso.id}`;

  return (
    <div className="libro-de-temas space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={base} className="text-sm text-[var(--fo-muted)]">
          ← {curso.nombre}
        </Link>
        <div className="flex gap-2">
          <Link href={`${base}/clase`} className="fo-btn fo-btn-secondary text-sm">
            Clase de hoy
          </Link>
          <BotonImprimir />
        </div>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Libro de temas</h1>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div>
            <dt className="inline text-[var(--fo-muted)]">Escuela: </dt>
            <dd className="inline">{curso.escuela || "—"}</dd>
          </div>
          <div>
            <dt className="inline text-[var(--fo-muted)]">Curso: </dt>
            <dd className="inline">{curso.nombre}</dd>
          </div>
          <div>
            <dt className="inline text-[var(--fo-muted)]">Ciclo lectivo: </dt>
            <dd className="inline">{curso.cicloLectivo}</dd>
          </div>
          <div>
            <dt className="inline text-[var(--fo-muted)]">Planificación: </dt>
            <dd className="inline">{curso.planificacion ?? "Sin planificación"}</dd>
          </div>
        </dl>
      </div>

      {curso.planificacion ? (
        <section className="fo-card space-y-2 p-5 text-sm">
          <h2 className="text-lg font-semibold">Avance</h2>
          <p>
            Dadas <strong>{avance.dadas}</strong> de {avance.total} clases{porcentaje(avance.dadas, avance.total)}.
          </p>
          {avance.porUnidad.length ? (
            <ul className="space-y-1">
              {avance.porUnidad.map((u, i) => (
                <li key={i}>
                  Unidad {i + 1}: {u.titulo} — {u.dadas} de {u.total}
                  {porcentaje(u.dadas, u.total)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {filas.length ? (
        <div className="overflow-x-auto rounded border border-[var(--fo-border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--fo-surface-muted)] text-left">
              <tr>
                <th className="p-2">Fecha</th>
                <th className="p-2">Clase</th>
                <th className="p-2">Temas</th>
                <th className="p-2">Observaciones</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) =>
                f.sinClase ? (
                  <tr key={f.fecha} className="border-t border-[var(--fo-border)] bg-[var(--fo-surface-muted)] text-[var(--fo-muted)]">
                    <td className="p-2 align-top whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                    <td className="p-2 align-top" colSpan={3}>
                      Sin clase{f.sinClase.motivo ? `: ${f.sinClase.motivo}` : ""}
                    </td>
                  </tr>
                ) : f.marcas.length === 0 ? (
                  <tr key={f.fecha} className="border-t border-[var(--fo-border)]">
                    <td className="p-2 align-top whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                    <td className="p-2 align-top text-[var(--fo-muted)]" colSpan={3}>
                      Hubo clase; no se marcó qué se dio.
                    </td>
                  </tr>
                ) : (
                  f.marcas.map((m, i) => (
                    <tr key={`${f.fecha}-${i}`} className={i === 0 ? "border-t border-[var(--fo-border)]" : ""}>
                      <td className="p-2 align-top whitespace-nowrap">{i === 0 ? fechaCorta(f.fecha) : ""}</td>
                      <td className="p-2 align-top">
                        {m.numero}. {m.titulo}
                      </td>
                      <td className="p-2 align-top whitespace-pre-wrap">{m.temas}</td>
                      <td className="p-2 align-top">
                        {m.estado === "COMPLETA" ? "" : ESTADO_AVANCE_ETIQUETA[m.estado]}
                        {m.nota ? `${m.estado === "COMPLETA" ? "" : ". "}Faltó: ${m.nota}` : ""}
                      </td>
                    </tr>
                  ))
                ),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">Todavía no hay clases registradas en este curso.</div>
      )}
    </div>
  );
}
