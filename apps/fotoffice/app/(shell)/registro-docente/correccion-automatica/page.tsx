import Link from "next/link";
import { BookOpen, Plus, Save } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { materiasDelEspacio } from "@/lib/registro-docente/servidor";
import { CRITERIOS_FOTO, CRITERIOS_TP, MAX_CARACTERES_REGLA, MAX_REGLAS, type ClaveCriterio } from "@/lib/registro-docente/tp-ia";
import { preferenciasDe, reglasDe } from "@/lib/registro-docente/tp-ia-aprendizaje";
import { BorrarRegla } from "./borrar-regla";
import { Avisos, type ConAvisos } from "../_componentes/avisos";
import { AYUDA_CAMPO, CAMPO, CASILLA, ETIQUETA_CAMPO } from "../_componentes/campos";
import { agregarReglaAction, editarReglaAction, guardarPreferenciasAction } from "./actions";

export const dynamic = "force-dynamic";

/** Aviso ámbar del módulo docente: algo para tener en cuenta, no un error. */
const AVISO = "rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]";
/** Una casilla con su pregunta: la fila entera se toca (40 px en el celular). */
const FILA_CRITERIO = "flex min-h-10 items-start gap-2 py-1 sm:min-h-0";

/** Una regla guardada: se corrige el texto y «Guardar», o se borra con el cesto. */
function FilaRegla({ regla, tipo }: { regla: { id: string; texto: string }; tipo?: "FOTOGRAFIA" }) {
  // El cesto va fuera del formulario de edición: su formulario escondido no puede anidarse en él.
  return (
    <div className="flex flex-wrap items-start gap-2">
      <form action={editarReglaAction} className="flex min-w-0 flex-1 basis-56 flex-wrap items-start gap-2">
        {tipo ? <input type="hidden" name="tipo" value={tipo} /> : null}
        <input type="hidden" name="id" value={regla.id} />
        <label className="min-w-0 flex-1 basis-56">
          <span className="sr-only">Regla</span>
          <textarea name="texto" rows={2} maxLength={MAX_CARACTERES_REGLA} defaultValue={regla.texto} className={CAMPO} />
        </label>
        <Boton type="submit" variante="secundario" icono={Save}>
          Guardar
        </Boton>
      </form>
      <BorrarRegla id={regla.id} tipo={tipo} />
    </div>
  );
}

/** Agregar una regla nueva (por materia o para fotografía). */
function NuevaRegla({ materia, tipo, etiqueta }: { materia?: string; tipo?: "FOTOGRAFIA"; etiqueta: string }) {
  return (
    <form action={agregarReglaAction} className="flex flex-wrap items-start gap-2">
      {materia !== undefined ? <input type="hidden" name="materia" value={materia} /> : null}
      {tipo ? <input type="hidden" name="tipo" value={tipo} /> : null}
      <label className="min-w-0 flex-1 basis-56">
        <span className="sr-only">{etiqueta}</span>
        <textarea name="texto" rows={2} required maxLength={MAX_CARACTERES_REGLA} placeholder="Escribí una regla nueva" className={CAMPO} />
      </label>
      <Boton type="submit" variante="primario" icono={Plus}>
        Agregar
      </Boton>
    </form>
  );
}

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
      <Link href="/registro-docente" className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← Registro docente
      </Link>
      <PageHeader
        title="Corrección automática"
        description="Cómo querés que se corrijan tus trabajos prácticos. La corrección automática te deja una propuesta para cada entrega; nada le llega al estudiante sin tu aprobación."
      />
      <Avisos error={error} ok={ok} />

      {!datos ? (
        <p className={AVISO}>La corrección automática no está disponible por ahora.</p>
      ) : (
        <>
          <Tarjeta titulo="Tus criterios de siempre">
            <form action={guardarPreferenciasAction} className="space-y-4 text-[13px] text-[var(--doc-texto)]">
              <p className={AYUDA_CAMPO}>Cada TP nuevo arranca con estas respuestas. En cada TP las podés cambiar.</p>
              <ul className="space-y-1">
                {CRITERIOS_TP.map((c) => (
                  <li key={c.clave}>
                    <label className={FILA_CRITERIO}>
                      <input type="checkbox" name={`criterio_${c.clave}`} value="1" defaultChecked={datos.criterios[c.clave]} className={`${CASILLA} mt-0.5`} />
                      <span>{c.pregunta}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <label className="block">
                <span className={ETIQUETA_CAMPO}>Cómo corregís en general</span>
                <textarea name="criteriosGenerales" rows={6} maxLength={4000} defaultValue={datos.criteriosGenerales} className={CAMPO} />
                <span className={AYUDA_CAMPO}>Contalo con tus palabras, como se lo explicarías a una colega.</span>
              </label>
              <Boton type="submit" variante="primario" icono={Save}>
                Guardar
              </Boton>
            </form>
          </Tarjeta>

          <Tarjeta titulo="Tus reglas por materia" punto="celeste">
            <div className="space-y-4 text-[13px] text-[var(--doc-texto)]">
              <p className={AYUDA_CAMPO}>
                Estas reglas sólo las usa la corrección de tus trabajos. Por ejemplo: «Si nombra la fecha sin el siglo, igual vale». Hasta {MAX_REGLAS} por materia.
              </p>
              {datos.materias.length === 0 ? (
                <Vacio icono={BookOpen} titulo="Todavía no tenés cursos." texto="Cuando cargues uno, acá vas a ver su materia." />
              ) : null}
              {datos.materias.map(({ materia, reglas }) => (
                <div key={materia} className="space-y-3 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] p-4">
                  <h3 className="break-words text-[14px] font-bold">{materia}</h3>
                  {reglas.length === 0 ? <p className="text-[var(--doc-texto-2)]">Sin reglas todavía.</p> : null}
                  <ul className="space-y-2">
                    {reglas.map((r) => (
                      <li key={r.id}>
                        <FilaRegla regla={r} />
                      </li>
                    ))}
                  </ul>
                  {reglas.length < MAX_REGLAS ? <NuevaRegla materia={materia} etiqueta={`Nueva regla para ${materia}`} /> : null}
                </div>
              ))}
            </div>
          </Tarjeta>

          <section className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[var(--doc-texto)]">Para los TP de fotografía</h2>
              <p className={AYUDA_CAMPO}>
                Los TP de fotografía se corrigen aparte, con sus propios criterios y sus propias reglas. No dependen de la materia.
              </p>
            </div>

            <Tarjeta titulo="Tus criterios de siempre" punto="coral">
              <form action={guardarPreferenciasAction} className="space-y-4 text-[13px] text-[var(--doc-texto)]">
                <input type="hidden" name="tipo" value="FOTOGRAFIA" />
                <p className={AYUDA_CAMPO}>Cada TP de fotografía nuevo arranca con estas respuestas. En cada TP las podés cambiar.</p>
                <ul className="space-y-1">
                  {CRITERIOS_FOTO.map((c) => (
                    <li key={c.clave}>
                      <label className={FILA_CRITERIO}>
                        <input type="checkbox" name={`criterio_${c.clave}`} value="1" defaultChecked={datos.fotografia.criterios[c.clave]} className={`${CASILLA} mt-0.5`} />
                        <span>{c.pregunta}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <label className="block">
                  <span className={ETIQUETA_CAMPO}>Cómo corregís las fotos en general</span>
                  <textarea
                    name="criteriosGenerales"
                    rows={6}
                    maxLength={4000}
                    defaultValue={datos.fotografia.criteriosGenerales}
                    className={CAMPO}
                  />
                  <span className={AYUDA_CAMPO}>Contalo con tus palabras, como se lo explicarías a una colega.</span>
                </label>
                <Boton type="submit" variante="primario" icono={Save}>
                  Guardar
                </Boton>
              </form>
            </Tarjeta>

            <Tarjeta titulo="Tus reglas para fotografía" punto="coral">
              <div className="space-y-4 text-[13px] text-[var(--doc-texto)]">
                <p className={AYUDA_CAMPO}>
                  Estas reglas sólo las usa la corrección de tus TP de fotografía. Por ejemplo: «Una foto movida no es un error si se buscó el efecto». Hasta {MAX_REGLAS}.
                </p>
                {datos.fotografia.reglas.length === 0 ? <p className="text-[var(--doc-texto-2)]">Sin reglas todavía.</p> : null}
                <ul className="space-y-2">
                  {datos.fotografia.reglas.map((r) => (
                    <li key={r.id}>
                      <FilaRegla regla={r} tipo="FOTOGRAFIA" />
                    </li>
                  ))}
                </ul>
                {datos.fotografia.reglas.length < MAX_REGLAS ? (
                  <NuevaRegla tipo="FOTOGRAFIA" etiqueta="Nueva regla para los TP de fotografía" />
                ) : null}
              </div>
            </Tarjeta>
          </section>
        </>
      )}
    </div>
  );
}
