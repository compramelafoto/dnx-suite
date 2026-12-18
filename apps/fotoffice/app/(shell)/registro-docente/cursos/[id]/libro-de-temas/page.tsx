import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, CalendarDays } from "lucide-react";
import { claseBoton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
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
        <Link href={base} className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
          ← {curso.nombre}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/clase`} className={claseBoton("secundario")}>
            <CalendarDays aria-hidden className="size-4 shrink-0" />
            Clase de hoy
          </Link>
          <BotonImprimir />
        </div>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-[var(--doc-texto)]">Libro de temas</h1>
        <dl className="grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="inline text-[var(--doc-texto-2)]">Escuela: </dt>
            <dd className="inline">{curso.escuela || "—"}</dd>
          </div>
          <div>
            <dt className="inline text-[var(--doc-texto-2)]">Curso: </dt>
            <dd className="inline">{curso.nombre}</dd>
          </div>
          <div>
            <dt className="inline text-[var(--doc-texto-2)]">Ciclo lectivo: </dt>
            <dd className="inline">{curso.cicloLectivo}</dd>
          </div>
          <div>
            <dt className="inline text-[var(--doc-texto-2)]">Planificación: </dt>
            <dd className="inline">{curso.planificacion ?? "Sin planificación"}</dd>
          </div>
        </dl>
      </div>

      {curso.planificacion ? (
        <Tarjeta titulo="Avance">
          <div className="space-y-2 text-[13px]">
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
          </div>
        </Tarjeta>
      ) : null}

      {filas.length ? (
        <div className="overflow-x-auto rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)]">
          <table className="w-full text-[13px]">
            <thead className="bg-[var(--doc-barra)] text-left text-xs text-[var(--doc-texto-2)]">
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
                  <tr key={f.fecha} className="border-t border-[var(--doc-borde)] bg-[var(--doc-fondo)] text-[var(--doc-texto-2)]">
                    <td className="p-2 align-top whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                    <td className="p-2 align-top" colSpan={3}>
                      Sin clase{f.sinClase.motivo ? `: ${f.sinClase.motivo}` : ""}
                    </td>
                  </tr>
                ) : f.marcas.length === 0 ? (
                  <tr key={f.fecha} className="border-t border-[var(--doc-borde)]">
                    <td className="p-2 align-top whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                    <td className="p-2 align-top text-[var(--doc-texto-2)]" colSpan={3}>
                      Hubo clase; no se marcó qué se dio.
                    </td>
                  </tr>
                ) : (
                  f.marcas.map((m, i) => (
                    <tr key={`${f.fecha}-${i}`} className={i === 0 ? "border-t border-[var(--doc-borde)]" : ""}>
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
        <Vacio icono={BookOpen} titulo="Todavía no hay clases registradas en este curso." texto="Cuando marques qué se dio en «Clase de hoy», aparece acá." />
      )}
    </div>
  );
}
