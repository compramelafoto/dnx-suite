import Link from "next/link";
import { notFound } from "next/navigation";
import { claseBoton } from "@/components/docente";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { fechaArgentina } from "@/lib/registro-docente/asistencia";
import { claseDelDia } from "@/lib/registro-docente/avance-servidor";
import { ESTADO_AVANCE_ETIQUETA } from "@/lib/registro-docente/planificacion";
import { DeshacerMarca, MarcarClase } from "./marcar-clase";

export const dynamic = "force-dynamic";

/** `AAAA-MM-DD` de un día que existe (descarta, por ejemplo, 2027-02-30). */
function fechaValida(v: string | undefined): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function fechaLarga(iso: string): string {
  const t = new Date(`${iso}T12:00:00.000Z`).toLocaleDateString("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export default async function ClaseDeHoyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fecha?: string }>;
}) {
  const { workspace } = await requireRegistro("MANAGE");
  const { id } = await params;
  const hoy = fechaArgentina();
  const fecha = fechaValida((await searchParams).fecha) ?? hoy;
  const dia = await claseDelDia(workspace.id, id, fecha);
  if (!dia) notFound();
  const { curso, proxima, sinClase, marcadasHoy, avance } = dia;
  const base = `/registro-docente/cursos/${curso.id}`;
  const puedeMarcar = !curso.archivado && !sinClase;

  return (
    <div className="space-y-6">
      <Link href={base} className="text-sm text-[var(--doc-texto-2)]">
        ← {curso.nombre}
      </Link>
      <PageHeader
        title={fecha === hoy ? "Clase de hoy" : "Clase del día"}
        description={fechaLarga(fecha)}
        actions={
          <Link href={`${base}/libro-de-temas`} className={claseBoton("secundario")}>
            Libro de temas
          </Link>
        }
      />

      <nav aria-label="Elegir el día" className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={`${base}/clase?fecha=${sumarDias(fecha, -1)}`} className={claseBoton("secundario")}>
          ‹ Día anterior
        </Link>
        {fecha !== hoy ? (
          <Link href={`${base}/clase`} className={claseBoton("secundario")}>
            Hoy
          </Link>
        ) : null}
        <Link href={`${base}/clase?fecha=${sumarDias(fecha, 1)}`} className={claseBoton("secundario")}>
          Día siguiente ›
        </Link>
      </nav>

      {curso.archivado ? (
        <p className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-peligro-suave)] p-3 text-sm text-[var(--doc-peligro)]">El curso está archivado: se puede ver lo que se dio, pero no marcar ni deshacer.</p>
      ) : null}

      {!curso.planificacionId ? (
        <div className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] space-y-2 p-5 text-sm">
          <p>Este curso no sigue ninguna planificación, así que no hay clase preparada para mostrar.</p>
          <Link href={base} className="text-[var(--doc-primario)] hover:underline">
            Elegí una planificación para el curso
          </Link>
        </div>
      ) : sinClase ? (
        <div className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-5 text-sm">
          Este día está cargado sin clase{sinClase.motivo ? ` (${sinClase.motivo})` : ""}. No hay nada para marcar.
        </div>
      ) : !proxima ? (
        <div className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-5 text-sm">
          {avance.total === 0 ? "La planificación todavía no tiene clases." : `Ya se dieron las ${avance.total} clases de la planificación.`}
        </div>
      ) : (
        <section className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] space-y-5 p-5">
          <div>
            <p className="text-sm text-[var(--doc-texto-2)]">
              Próxima clase · {proxima.numero} de {avance.total} · llevás {avance.dadas} {avance.dadas === 1 ? "dada" : "dadas"}
            </p>
            <h2 className="text-xl font-semibold">{proxima.titulo}</h2>
          </div>

          {proxima.temas.trim() ? (
            <Bloque titulo="Temas">
              <p className="whitespace-pre-wrap">{proxima.temas}</p>
            </Bloque>
          ) : null}

          {proxima.materiales.length ? (
            <Bloque titulo="Material">
              <ul className="space-y-2">
                {proxima.materiales.map((m) => {
                  const href = m.tipo === "ARCHIVO" ? `/registro-docente/planificaciones/material/${m.id}` : m.tipo === "ENLACE" ? m.url : null;
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="font-medium">{m.titulo}</span>
                        {m.tipo === "REFERENCIA" && m.referencia ? <span className="text-[var(--doc-texto-2)]"> · {m.referencia}</span> : null}
                      </span>
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className={claseBoton("secundario")}>
                          Ver
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Bloque>
          ) : null}

          {proxima.tarea ? (
            <Bloque titulo="Tarea">
              <p className="whitespace-pre-wrap">{proxima.tarea}</p>
            </Bloque>
          ) : null}

          {proxima.tpModelo ? (
            <Bloque titulo={`TP modelo: ${proxima.tpModelo.titulo}`}>
              <ol className="list-decimal space-y-1 pl-5">
                {proxima.tpModelo.consignas.map((c, i) => (
                  <li key={i}>
                    {c.texto} <span className="text-[var(--doc-texto-2)]">({c.peso} %)</span>
                  </li>
                ))}
              </ol>
            </Bloque>
          ) : null}

          {proxima.notasPrivadas ? (
            <Bloque titulo="Notas privadas (sólo las ves vos)">
              <p className="whitespace-pre-wrap">{proxima.notasPrivadas}</p>
            </Bloque>
          ) : null}

          {puedeMarcar ? <MarcarClase cursoId={curso.id} planClaseId={proxima.id} fecha={fecha} /> : null}
        </section>
      )}

      {marcadasHoy.length ? (
        <section className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] space-y-3 p-5">
          <h2 className="text-lg font-semibold">Marcado este día</h2>
          <ul className="space-y-2 text-sm">
            {marcadasHoy.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-[var(--doc-borde)] pt-2 first:border-t-0 first:pt-0">
                <span className="min-w-0">
                  Clase {m.numero} · {m.titulo} — <strong>{ESTADO_AVANCE_ETIQUETA[m.estado]}</strong>
                  {m.nota ? <span className="block text-[var(--doc-texto-2)]">Faltó: {m.nota}</span> : null}
                </span>
                {curso.archivado ? null : <DeshacerMarca cursoId={curso.id} avanceId={m.id} />}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 text-sm">
      <h3 className="font-semibold">{titulo}</h3>
      {children}
    </div>
  );
}
