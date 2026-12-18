import Link from "next/link";
import { BookOpen, CalendarCheck, ChevronRight, Library, Plus, School, Settings2, Sparkles, Users } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Boton, claseBoton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Selector } from "@/components/docente/selector";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { listarEscuelas } from "@/lib/registro-docente/servidor";
import { MODELOS, modeloDe } from "@/lib/registro-docente/reglas";
import { crearCursoAction, crearEscuelaAction } from "./actions";
import { Avisos, type ConAvisos } from "./_componentes/avisos";
import { AYUDA_CAMPO, CAMPO, ETIQUETA_CAMPO } from "./_componentes/campos";

export const dynamic = "force-dynamic";

export default async function RegistroDocentePage({ searchParams }: ConAvisos) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { error, ok } = await searchParams;
  const escuelas = await listarEscuelas(workspace.id);
  const anio = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Registro docente"
        actions={
          <div className="flex flex-wrap gap-2">
            {/* Planificaciones, biblioteca y corrección piden permiso de edición: a quien sólo ve no se le ofrecen. */}
            {puedeEditar ? (
              <>
                <Link href="/registro-docente/correccion-automatica" className={claseBoton("secundario")}>
                  <Sparkles aria-hidden className="size-4 shrink-0" />
                  Corrección automática
                </Link>
                <Link href="/registro-docente/planificaciones" className={claseBoton("secundario")}>
                  <BookOpen aria-hidden className="size-4 shrink-0" />
                  Planificaciones
                </Link>
                <Link href="/registro-docente/biblioteca" className={claseBoton("secundario")}>
                  <Library aria-hidden className="size-4 shrink-0" />
                  Biblioteca
                </Link>
              </>
            ) : null}
            <Link href="/registro-docente/asistencia" className={claseBoton("primario")}>
              <CalendarCheck aria-hidden className="size-4 shrink-0" />
              Pasar lista
            </Link>
          </div>
        }
      />
      <Ayuda resumen="Tus escuelas, cursos y estudiantes.">
        Cada escuela tiene sus reglas (períodos, escala, faltas) y los cursos las heredan; se pueden cambiar en un curso o para un estudiante. Es
        privado: no se mezcla con clientes, socios ni el sitio.
      </Ayuda>
      <Avisos error={error} ok={ok} />

      {escuelas.length === 0 ? (
        <Vacio
          icono={School}
          titulo="Todavía no cargaste ninguna escuela."
          texto={puedeEditar ? "Empezá por la escuela (acá abajo) y después sus cursos." : "Empezá por la escuela y después sus cursos."}
        />
      ) : null}

      {escuelas.map((e) => (
        <Tarjeta key={e.id} titulo={`${e.nombre}${e.numero ? ` N.° ${e.numero}` : ""}`}>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-[var(--doc-texto-2)]">Reglas: {modeloDe(e.modelo).nombre}</p>
              <Link href={`/registro-docente/escuelas/${e.id}`} className={claseBoton("secundario")}>
                <Settings2 aria-hidden className="size-4 shrink-0" />
                Datos y reglas de la escuela
              </Link>
            </div>
            {e.cursos.length ? (
              <ul>
                {e.cursos.map((c) => (
                  <li key={c.id} className="border-t border-dashed border-[var(--doc-borde)] first:border-t-0">
                    <Link
                      href={`/registro-docente/cursos/${c.id}`}
                      className="flex min-h-11 items-center gap-2 rounded-[var(--doc-radio-campo)] px-2 py-2 transition-colors duration-200 hover:bg-[var(--doc-barra)] motion-reduce:transition-none"
                    >
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--doc-texto)]" title={c.nombre}>
                        {c.nombre}
                      </span>
                      <Etiqueta tono="piedra" className="shrink-0">
                        {c.cicloLectivo}
                      </Etiqueta>
                      <Etiqueta tono="verde" className="shrink-0 gap-1">
                        <Users aria-hidden className="size-3" />
                        {c.estudiantes} <span className="sr-only sm:not-sr-only">{c.estudiantes === 1 ? "estudiante" : "estudiantes"}</span>
                      </Etiqueta>
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-[var(--doc-tenue)]" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Vacio icono={Users} titulo="Sin cursos todavía." texto={puedeEditar ? "Agregá el primero con «Agregar un curso»." : "Todavía no se cargó ningún curso."} />
            )}
            {puedeEditar ? (
              <details>
                <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-[13px] font-semibold text-[var(--doc-primario)] hover:underline sm:min-h-0 [&::-webkit-details-marker]:hidden">
                  <Plus aria-hidden className="size-4 shrink-0" />
                  Agregar un curso
                </summary>
                <form action={crearCursoAction} className="mt-3 grid gap-3 sm:grid-cols-5">
                  <input type="hidden" name="escuelaId" value={e.id} />
                  <input type="hidden" name="volver" value="/registro-docente" />
                  <label>
                    <span className={ETIQUETA_CAMPO}>Año</span>
                    <input name="anio" required maxLength={20} placeholder="3°" className={CAMPO} />
                  </label>
                  <label>
                    <span className={ETIQUETA_CAMPO}>División</span>
                    <input name="division" maxLength={20} placeholder="B" className={CAMPO} />
                  </label>
                  <label>
                    <span className={ETIQUETA_CAMPO}>Materia</span>
                    <input name="materia" required maxLength={80} placeholder="Historia" className={CAMPO} />
                  </label>
                  <label>
                    <span className={ETIQUETA_CAMPO}>Turno</span>
                    <input name="turno" maxLength={30} placeholder="Mañana" className={CAMPO} />
                  </label>
                  <label>
                    <span className={ETIQUETA_CAMPO}>Ciclo lectivo</span>
                    <input name="cicloLectivo" inputMode="numeric" defaultValue={anio} className={CAMPO} />
                  </label>
                  <div className="sm:col-span-5">
                    <Boton type="submit" variante="primario" icono={Plus}>
                      Crear curso
                    </Boton>
                  </div>
                </form>
              </details>
            ) : null}
          </div>
        </Tarjeta>
      ))}

      {puedeEditar ? (
        <Tarjeta titulo="Nueva escuela" punto="celeste">
          <form action={crearEscuelaAction} className="grid gap-3 md:grid-cols-2">
            <label className="md:col-span-2">
              <span className={ETIQUETA_CAMPO}>Nombre</span>
              <input name="nombre" required maxLength={120} className={CAMPO} placeholder="Escuela de Enseñanza Media" />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Número</span>
              <input name="numero" maxLength={20} className={CAMPO} placeholder="123" />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Localidad</span>
              <input name="localidad" maxLength={80} className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>CUE (opcional)</span>
              <input name="cue" maxLength={20} className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Reglas de partida</span>
              <Selector name="modelo" defaultValue={MODELOS[0].clave}>
                {MODELOS.map((m) => (
                  <option key={m.clave} value={m.clave}>
                    {m.nombre}
                  </option>
                ))}
              </Selector>
            </label>
            <p className={`${AYUDA_CAMPO} md:col-span-2`}>El modelo trae los valores de partida; después cambiás lo que tu escuela haga distinto.</p>
            <div className="md:col-span-2">
              <Boton type="submit" variante="primario" icono={Plus}>
                Crear escuela
              </Boton>
            </div>
          </form>
        </Tarjeta>
      ) : null}
    </div>
  );
}
