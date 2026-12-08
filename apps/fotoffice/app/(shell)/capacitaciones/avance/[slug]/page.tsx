import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireCapacitacionesGestion } from "@/lib/capacitaciones/acceso";
import { materialesDelEspacio } from "@/lib/capacitaciones/almacen";
import { esSlugValido } from "@/lib/capacitaciones/catalogo";
import { resumenPorModulo, type Correcciones, type EstadoAlumno } from "@/lib/capacitaciones/practica";
import { correccionesDe, estadoDe, personasDelEspacio, practicaDe } from "@/lib/capacitaciones/respuestas";
import { corregirTareaAction } from "./actions";

export const dynamic = "force-dynamic";

const ZONA = "America/Argentina/Buenos_Aires";

function cuando(iso: string): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  } catch {
    return "";
  }
}

function hayAlgo(e: EstadoAlumno): boolean {
  return Object.keys(e.tareas).length > 0 || Object.keys(e.evaluaciones).length > 0;
}

/**
 * «Avance del equipo» de un material: cuánto respondió cada persona, cómo le fue en las mini
 * evaluaciones y sus tareas para corregir. Solo dueño o administrador.
 */
export default async function AvancePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireCapacitacionesGestion();
  const { slug } = await params;
  if (!esSlugValido(slug)) notFound();
  const [materiales, practica, personas] = await Promise.all([
    materialesDelEspacio(ctx.workspaceId),
    practicaDe(ctx.workspaceId, slug),
    personasDelEspacio(ctx.workspaceId),
  ]);
  const material = materiales.find((m) => m.slug === slug);
  if (!material) notFound();

  const sp = await searchParams;
  const elegida = Number(Array.isArray(sp.persona) ? sp.persona[0] : sp.persona);

  if (!practica) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Avance · ${material.titulo}`} description="Este material todavía no tiene tareas ni evaluaciones." />
      </div>
    );
  }

  const filas = await Promise.all(
    personas.map(async (p) => {
      const [estado, correcciones] = await Promise.all([estadoDe(ctx.workspaceId, slug, p.userId), correccionesDe(ctx.workspaceId, slug, p.userId)]);
      return { ...p, estado, correcciones, resumen: resumenPorModulo(practica, estado, correcciones) };
    }),
  );
  const conAlgo = filas.filter((f) => hayAlgo(f.estado));
  const detalle = conAlgo.find((f) => f.userId === elegida) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Avance del equipo · ${material.titulo}`}
        description="Lo que respondió cada persona en las tareas y cómo le fue en las mini evaluaciones. Las tareas las corregís vos; las evaluaciones se corrigen solas."
        actions={
          <Link href="/capacitaciones" className="text-sm text-primary hover:underline">
            Volver a Capacitaciones
          </Link>
        }
      />

      {conAlgo.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">Todavía nadie respondió tareas ni evaluaciones.</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-3 font-semibold">Persona</th>
                {practica.orden.map((m) => (
                  <th key={m} className="p-3 font-semibold whitespace-nowrap" title={practica.modulos[m].titulo}>
                    {m === "f" ? "FOTOFFICE" : m === "dnx" ? "Reglas" : m.toUpperCase().replace("M", "Mód. ")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {conAlgo.map((f) => {
                const pendientes = f.resumen.reduce((n, r) => n + r.porCorregir, 0);
                return (
                  <tr key={f.userId} className={`border-b last:border-0 ${detalle?.userId === f.userId ? "bg-muted/50" : ""}`}>
                    <td className="p-3 align-top">
                      <Link href={`/capacitaciones/avance/${slug}?persona=${f.userId}`} className="font-medium text-primary hover:underline">
                        {f.nombre}
                      </Link>
                      {pendientes > 0 ? <div className="text-xs text-amber-700">{pendientes} por corregir</div> : null}
                    </td>
                    {f.resumen.map((r) => (
                      <td key={r.modulo} className="p-3 align-top whitespace-nowrap">
                        {r.tareas > 0 ? (
                          <div className={r.respondidas === r.tareas ? "text-emerald-700" : "text-muted-foreground"}>
                            Tareas {r.respondidas}/{r.tareas}
                          </div>
                        ) : null}
                        {r.evaluacion ? (
                          <div className={r.evaluacion.mejor / r.evaluacion.total >= 0.7 ? "text-emerald-700" : "text-amber-700"}>
                            Eval. {r.evaluacion.mejor}/{r.evaluacion.total}
                          </div>
                        ) : r.preguntas > 0 ? (
                          <div className="text-muted-foreground">Eval. —</div>
                        ) : null}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {detalle ? <DetallePersona slug={slug} practica={practica} persona={detalle} /> : conAlgo.length > 0 ? (
        <p className="text-sm text-muted-foreground">Tocá un nombre para ver sus respuestas y corregirlas.</p>
      ) : null}
    </div>
  );
}

function DetallePersona({
  slug,
  practica,
  persona,
}: {
  slug: string;
  practica: NonNullable<Awaited<ReturnType<typeof practicaDe>>>;
  persona: { userId: number; nombre: string; estado: EstadoAlumno; correcciones: Correcciones };
}) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Respuestas de {persona.nombre}</h2>
      {practica.orden.map((m) => {
        const mod = practica.modulos[m];
        const ev = persona.estado.evaluaciones[m];
        const respondidas = mod.tareas.filter((t) => persona.estado.tareas[t.id]);
        if (respondidas.length === 0 && !ev) return null;
        return (
          <div key={m} className="space-y-3 rounded-lg border bg-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">{mod.titulo}</h3>
              {ev ? (
                <span className="text-sm text-muted-foreground">
                  Mini evaluación: último intento {ev.aciertos}/{ev.total} · mejor {ev.mejor}/{ev.total} · {ev.intentos} {ev.intentos === 1 ? "intento" : "intentos"}
                </span>
              ) : null}
            </div>
            {ev ? <ErroresEvaluacion preguntas={mod.evaluacion} elegidas={ev.elegidas} /> : null}
            {mod.tareas.map((t) => {
              const r = persona.estado.tareas[t.id];
              const c = persona.correcciones[t.id];
              return (
                <div key={t.id} id={t.id} className="space-y-2 border-t pt-3">
                  <p className="text-sm font-medium">{t.consigna}</p>
                  {r ? (
                    <>
                      <p className="whitespace-pre-wrap rounded-md bg-muted/60 p-3 text-sm">{r.valor}</p>
                      <p className="text-xs text-muted-foreground">
                        Respondida el {cuando(r.en)}
                        {c && c.en < r.en ? " · la cambió después de tu corrección" : ""}
                      </p>
                      <form action={corregirTareaAction} className="space-y-2">
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="userId" value={persona.userId} />
                        <input type="hidden" name="tareaId" value={t.id} />
                        <div className="flex flex-wrap gap-4 text-sm">
                          <label className="flex items-center gap-1.5">
                            <input type="radio" name="estado" value="bien" defaultChecked={c?.estado === "bien"} required /> Bien
                          </label>
                          <label className="flex items-center gap-1.5">
                            <input type="radio" name="estado" value="mejorar" defaultChecked={c?.estado === "mejorar"} /> A mejorar
                          </label>
                        </div>
                        <textarea
                          name="comentario"
                          defaultValue={c?.comentario ?? ""}
                          rows={2}
                          maxLength={2000}
                          placeholder="Tu comentario (ella lo ve en el cuaderno)"
                          className="w-full rounded-md border bg-background p-2 text-sm"
                        />
                        <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90">
                          {c ? "Actualizar corrección" : "Guardar corrección"}
                        </button>
                        {c ? <span className="ml-3 text-xs text-muted-foreground">Corregida el {cuando(c.en)}</span> : null}
                      </form>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">Sin responder.</p>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

function ErroresEvaluacion({ preguntas, elegidas }: { preguntas: { pregunta: string; opciones: string[]; correcta: number }[]; elegidas: number[] }) {
  const errores = preguntas.map((p, i) => ({ p, e: elegidas[i] })).filter(({ p, e }) => e !== p.correcta);
  if (errores.length === 0) return <p className="text-sm text-emerald-700">En el último intento respondió todo bien.</p>;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-amber-700">En el último intento se equivocó en {errores.length}</summary>
      <ul className="mt-2 space-y-1 pl-4">
        {errores.map(({ p, e }) => (
          <li key={p.pregunta}>
            {p.pregunta} — eligió «{p.opciones[e] ?? "—"}»; era «{p.opciones[p.correcta]}».
          </li>
        ))}
      </ul>
    </details>
  );
}
