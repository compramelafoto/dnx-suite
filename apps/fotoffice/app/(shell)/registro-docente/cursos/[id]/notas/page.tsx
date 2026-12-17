import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Boton, Tarjeta } from "@/components/docente";
import { Pestanas } from "@/components/docente/pestanas";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { evaluacionesDelCurso, obtenerCurso, reglasDeEstudiante } from "@/lib/registro-docente/servidor";
import { CATEGORIA_DE_TIPO, TIPOS_EVALUACION, TIPO_ETIQUETA, formatearNota, textoDeCelda } from "@/lib/registro-docente/notas";
import { CATEGORIA_ETIQUETA } from "@/lib/registro-docente/reglas";
import { crearEvaluacionAction, editarEvaluacionAction } from "../../../actions";
import { Avisos } from "../../../_componentes/avisos";
import { CursoNav } from "../../../_componentes/curso-nav";
import { Planilla, type ColumnaPlanilla, type FilaPlanilla } from "./planilla";

export const dynamic = "force-dynamic";

const CAMPO = "min-h-10 w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-2.5 py-1.5 text-[13px] text-[var(--doc-texto)] sm:min-h-0";
const ETIQUETA = "mb-1 block text-xs font-semibold text-[var(--doc-texto-2)]";

const corta = (iso: string | null) => (iso ? iso.slice(5).split("-").reverse().join("/") : "");

export default async function NotasPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string; periodo?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id } = await params;
  const sp = await searchParams;
  const curso = await obtenerCurso(workspace.id, id);
  if (!curso) notFound();
  const periodos = curso.reglas.valores.periodos;
  const periodo = periodos.find((p) => p.clave === sp.periodo)?.clave ?? periodos[0].clave;
  const todas = await evaluacionesDelCurso(curso.id);
  const delPeriodo = todas.filter((e) => e.periodo === periodo);
  const titulos = new Map(todas.map((e) => [e.id, e.titulo]));
  const ruta = `/registro-docente/cursos/${curso.id}/notas?periodo=${periodo}`;

  const columnas: ColumnaPlanilla[] = delPeriodo.map((e) => ({
    id: e.id,
    titulo: e.titulo,
    subtitulo: [e.recuperaAId ? `Recupera «${titulos.get(e.recuperaAId) ?? "—"}»` : TIPO_ETIQUETA[e.tipo], corta(e.fecha), e.notaMaxima !== 10 ? `sobre ${formatearNota(e.notaMaxima)}` : ""].filter(Boolean).join(" · "),
    notaMaxima: e.notaMaxima,
    esRecuperatorio: Boolean(e.recuperaAId),
  }));
  const filas: FilaPlanilla[] = curso.estudiantes.map((s) => {
    const reglas = reglasDeEstudiante(curso, s);
    return {
      id: s.id,
      nombre: `${s.apellido}${s.nombre ? `, ${s.nombre}` : ""}`,
      baja: Boolean(s.bajaAt),
      ppi: reglas.ppi,
      aprobacion: reglas.notaAprobacion,
      notaMaximaCurso: reglas.notaMaxima,
      celdas: Object.fromEntries(delPeriodo.map((e) => [e.id, textoDeCelda(e.notas.get(s.id))])),
    };
  });
  const originales = delPeriodo.filter((e) => !e.recuperaAId);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Notas de ${curso.nombre}`}
        description="Escribí la nota y pasá a la siguiente con Enter: se guarda sola. También: A = ausente (queda pendiente), NE = no entregó, EX = exceptuado, y una «t» al final si entregó tarde (8t)."
      />
      <CursoNav cursoId={curso.id} activa="notas" periodos={periodos} />
      <Avisos error={sp.error} ok={sp.ok} />

      <Pestanas
        etiqueta="Período"
        items={periodos.map((p) => ({ href: `/registro-docente/cursos/${curso.id}/notas?periodo=${p.clave}`, texto: p.nombre, activa: p.clave === periodo }))}
      />

      <Planilla columnas={columnas} filas={filas} puedeEditar={puedeEditar} />

      {puedeEditar ? (
        <form action={crearEvaluacionAction}>
          <Tarjeta titulo="Nueva evaluación">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(15rem,1.6fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.4fr)]">
          <input type="hidden" name="cursoId" value={curso.id} />
          <input type="hidden" name="volver" value={ruta} />
          <input type="hidden" name="periodo" value={periodo} />
          <label className="sm:col-span-2 lg:col-span-1">
            <span className={ETIQUETA}>Nombre</span>
            <input name="titulo" required maxLength={120} placeholder="Escrito: Revolución de Mayo" className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA}>Tipo</span>
            <select name="tipo" className={CAMPO} defaultValue="escrito">
              {TIPOS_EVALUACION.map((t) => (
                <option key={t} value={t}>
                  {TIPO_ETIQUETA[t]} ({CATEGORIA_ETIQUETA[CATEGORIA_DE_TIPO[t]]})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={ETIQUETA}>Fecha</span>
            <input type="date" name="fecha" className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA}>Nota sobre</span>
            <input name="notaMaxima" inputMode="decimal" defaultValue="10" className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA}>¿Es recuperatorio de…?</span>
            <select name="recuperaAId" className={CAMPO} defaultValue="">
              <option value="">No</option>
              {originales.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.titulo}
                </option>
              ))}
            </select>
          </label>
          <div className="sm:col-span-2 lg:col-span-5">
            <Boton type="submit" variante="primario">Crear evaluación</Boton>
          </div>
          </div>
          </Tarjeta>
        </form>
      ) : null}

      {puedeEditar && delPeriodo.length ? (
        <details className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4">
          <summary className="min-h-10 cursor-pointer text-[14.5px] font-bold text-[var(--doc-texto)] sm:min-h-0">Editar o borrar evaluaciones de este período</summary>
          <div className="mt-3 space-y-3">
            {delPeriodo.map((e) => (
              <form key={e.id} action={editarEvaluacionAction} className="grid gap-2 border-t border-dashed border-[var(--doc-borde)] pt-3 sm:grid-cols-7">
                <input type="hidden" name="evaluacionId" value={e.id} />
                <input type="hidden" name="volver" value={ruta} />
                <input name="titulo" required maxLength={120} defaultValue={e.titulo} className={`${CAMPO} sm:col-span-2`} aria-label="Nombre" />
                <select name="tipo" defaultValue={e.tipo} className={CAMPO} aria-label="Tipo">
                  {TIPOS_EVALUACION.map((t) => (
                    <option key={t} value={t}>
                      {TIPO_ETIQUETA[t]}
                    </option>
                  ))}
                </select>
                <input type="date" name="fecha" defaultValue={e.fecha ?? ""} className={CAMPO} aria-label="Fecha" />
                <select name="periodo" defaultValue={e.periodo} className={CAMPO} aria-label="Período">
                  {periodos.map((p) => (
                    <option key={p.clave} value={p.clave}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
                <input name="notaMaxima" inputMode="decimal" defaultValue={formatearNota(e.notaMaxima)} className={CAMPO} aria-label="Nota sobre" />
                <select name="recuperaAId" defaultValue={e.recuperaAId ?? ""} className={CAMPO} aria-label="Recuperatorio de">
                  <option value="">No es recuperatorio</option>
                  {originales
                    .filter((o) => o.id !== e.id)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        Recupera: {o.titulo}
                      </option>
                    ))}
                </select>
                <div className="flex gap-2 sm:col-span-7">
                  <Boton type="submit" variante="secundario">Guardar</Boton>
                  <label className="flex min-h-10 items-center gap-1.5 text-xs text-[var(--doc-texto-2)] sm:min-h-0">
                    <input type="checkbox" name="confirmarBorrado" /> Sí, borrarla
                  </label>
                  <Boton type="submit" name="borrar" value="1" variante="peligro">
                    Borrar (con sus notas)
                  </Boton>
                </div>
              </form>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
