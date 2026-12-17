import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { materiasDelEspacio } from "@/lib/registro-docente/servidor";
import { CRITERIOS_FOTO, CRITERIOS_TP, MAX_CARACTERES_REGLA, MAX_REGLAS, type ClaveCriterio } from "@/lib/registro-docente/tp-ia";
import { preferenciasDe, reglasDe } from "@/lib/registro-docente/tp-ia-aprendizaje";
import { Avisos, type ConAvisos } from "../_componentes/avisos";
import { agregarReglaAction, borrarReglaAction, editarReglaAction, guardarPreferenciasAction } from "./actions";

export const dynamic = "force-dynamic";

type Datos = {
  criterios: Record<ClaveCriterio, boolean>;
  criteriosGenerales: string;
  materias: { materia: string; reglas: { id: string; texto: string }[] }[];
  /** Los TP de fotografía: criterios y reglas por tipo, sin materia. */
  fotografia: { criterios: Record<string, boolean>; criteriosGenerales: string; reglas: { id: string; texto: string }[] };
};

/** Lee todo; si las tablas de la etapa 3 todavía no existen, null y la pantalla lo explica. */
async function leer(workspaceId: string, userId: number): Promise<Datos | null> {
  try {
    const [pref, materias, prefFoto, reglasFoto] = await Promise.all([
      preferenciasDe(workspaceId, userId),
      materiasDelEspacio(workspaceId),
      preferenciasDe(workspaceId, userId, "FOTOGRAFIA"),
      reglasDe(workspaceId, userId, "", "FOTOGRAFIA"),
    ]);
    const reglas = await Promise.all(materias.map((m) => reglasDe(workspaceId, userId, m)));
    return {
      ...pref,
      materias: materias.map((materia, i) => ({ materia, reglas: reglas[i] ?? [] })),
      fotografia: { ...prefFoto, reglas: reglasFoto },
    };
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code !== "P2021") console.error("[registro-docente] no se pudo leer «Corrección automática»", e);
    return null;
  }
}

export default async function CorreccionAutomaticaPage({ searchParams }: ConAvisos) {
  const { user, workspace } = await requireRegistro("MANAGE");
  const { error, ok } = await searchParams;
  const datos = await leer(workspace.id, user.id);

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--fo-muted)]">
        ← Registro docente
      </Link>
      <PageHeader
        title="Corrección automática"
        description="Cómo querés que se corrijan tus trabajos prácticos. La corrección automática te deja una propuesta para cada entrega; nada le llega al estudiante sin tu aprobación."
      />
      <Avisos error={error} ok={ok} />

      {!datos ? (
        <p className="fo-alert-warning">La corrección automática no está disponible por ahora.</p>
      ) : (
        <>
          <form action={guardarPreferenciasAction} className="fo-card space-y-4 p-5">
            <div>
              <h2 className="font-semibold">Tus criterios de siempre</h2>
              <p className="fo-helper">Cada TP nuevo arranca con estas respuestas. En cada TP las podés cambiar.</p>
            </div>
            <ul className="space-y-2">
              {CRITERIOS_TP.map((c) => (
                <li key={c.clave}>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name={`criterio_${c.clave}`} value="1" defaultChecked={datos.criterios[c.clave]} className="mt-1" />
                    <span>{c.pregunta}</span>
                  </label>
                </li>
              ))}
            </ul>
            <label className="block">
              <span className="fo-label">Cómo corregís en general</span>
              <textarea name="criteriosGenerales" rows={6} maxLength={4000} defaultValue={datos.criteriosGenerales} className="fo-input w-full" />
              <span className="fo-helper">Contalo con tus palabras, como se lo explicarías a una colega.</span>
            </label>
            <button className="fo-btn fo-btn-primary">Guardar</button>
          </form>

          <section className="fo-card space-y-4 p-5">
            <div>
              <h2 className="font-semibold">Tus reglas por materia</h2>
              <p className="fo-helper">
                Estas reglas sólo las usa la corrección de tus trabajos. Por ejemplo: «Si nombra la fecha sin el siglo, igual vale». Hasta {MAX_REGLAS} por materia.
              </p>
            </div>
            {datos.materias.length === 0 ? (
              <p className="text-sm text-[var(--fo-muted)]">Todavía no tenés cursos. Cuando cargues uno, acá vas a ver su materia.</p>
            ) : null}
            {datos.materias.map(({ materia, reglas }) => (
              <div key={materia} className="space-y-3 rounded border border-[var(--fo-border)] p-4">
                <h3 className="font-semibold">{materia}</h3>
                {reglas.length === 0 ? <p className="text-sm text-[var(--fo-muted)]">Sin reglas todavía.</p> : null}
                <ul className="space-y-2">
                  {reglas.map((r) => (
                    <li key={r.id}>
                      <form action={editarReglaAction} className="flex flex-wrap items-start gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <label className="min-w-64 flex-1">
                          <span className="sr-only">Regla</span>
                          <textarea name="texto" rows={2} maxLength={MAX_CARACTERES_REGLA} defaultValue={r.texto} className="fo-input w-full" />
                        </label>
                        <button className="fo-btn fo-btn-secondary text-sm">Guardar</button>
                        <button formAction={borrarReglaAction} className="fo-btn fo-btn-ghost text-sm">
                          Borrar
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
                {reglas.length < MAX_REGLAS ? (
                  <form action={agregarReglaAction} className="flex flex-wrap items-start gap-2">
                    <input type="hidden" name="materia" value={materia} />
                    <label className="min-w-64 flex-1">
                      <span className="sr-only">Nueva regla para {materia}</span>
                      <textarea name="texto" rows={2} required maxLength={MAX_CARACTERES_REGLA} placeholder="Escribí una regla nueva" className="fo-input w-full" />
                    </label>
                    <button className="fo-btn fo-btn-primary text-sm">Agregar</button>
                  </form>
                ) : null}
              </div>
            ))}
          </section>

          <section className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold">Para los TP de fotografía</h2>
              <p className="fo-helper">
                Los TP de fotografía se corrigen aparte, con sus propios criterios y sus propias reglas. No dependen de la materia.
              </p>
            </div>

            <form action={guardarPreferenciasAction} className="fo-card space-y-4 p-5">
              <input type="hidden" name="tipo" value="FOTOGRAFIA" />
              <div>
                <h3 className="font-semibold">Tus criterios de siempre</h3>
                <p className="fo-helper">Cada TP de fotografía nuevo arranca con estas respuestas. En cada TP las podés cambiar.</p>
              </div>
              <ul className="space-y-2">
                {CRITERIOS_FOTO.map((c) => (
                  <li key={c.clave}>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" name={`criterio_${c.clave}`} value="1" defaultChecked={datos.fotografia.criterios[c.clave]} className="mt-1" />
                      <span>{c.pregunta}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <label className="block">
                <span className="fo-label">Cómo corregís las fotos en general</span>
                <textarea
                  name="criteriosGenerales"
                  rows={6}
                  maxLength={4000}
                  defaultValue={datos.fotografia.criteriosGenerales}
                  className="fo-input w-full"
                />
                <span className="fo-helper">Contalo con tus palabras, como se lo explicarías a una colega.</span>
              </label>
              <button className="fo-btn fo-btn-primary">Guardar</button>
            </form>

            <div className="fo-card space-y-4 p-5">
              <div>
                <h3 className="font-semibold">Tus reglas para fotografía</h3>
                <p className="fo-helper">
                  Estas reglas sólo las usa la corrección de tus TP de fotografía. Por ejemplo: «Una foto movida no es un error si se buscó el efecto». Hasta {MAX_REGLAS}.
                </p>
              </div>
              {datos.fotografia.reglas.length === 0 ? <p className="text-sm text-[var(--fo-muted)]">Sin reglas todavía.</p> : null}
              <ul className="space-y-2">
                {datos.fotografia.reglas.map((r) => (
                  <li key={r.id}>
                    <form action={editarReglaAction} className="flex flex-wrap items-start gap-2">
                      <input type="hidden" name="tipo" value="FOTOGRAFIA" />
                      <input type="hidden" name="id" value={r.id} />
                      <label className="min-w-64 flex-1">
                        <span className="sr-only">Regla</span>
                        <textarea name="texto" rows={2} maxLength={MAX_CARACTERES_REGLA} defaultValue={r.texto} className="fo-input w-full" />
                      </label>
                      <button className="fo-btn fo-btn-secondary text-sm">Guardar</button>
                      <button formAction={borrarReglaAction} className="fo-btn fo-btn-ghost text-sm">
                        Borrar
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
              {datos.fotografia.reglas.length < MAX_REGLAS ? (
                <form action={agregarReglaAction} className="flex flex-wrap items-start gap-2">
                  <input type="hidden" name="tipo" value="FOTOGRAFIA" />
                  <label className="min-w-64 flex-1">
                    <span className="sr-only">Nueva regla para los TP de fotografía</span>
                    <textarea name="texto" rows={2} required maxLength={MAX_CARACTERES_REGLA} placeholder="Escribí una regla nueva" className="fo-input w-full" />
                  </label>
                  <button className="fo-btn fo-btn-primary text-sm">Agregar</button>
                </form>
              ) : null}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
