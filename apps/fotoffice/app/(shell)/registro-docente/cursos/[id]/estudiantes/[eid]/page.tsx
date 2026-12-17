import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCircle, Save } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Boton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Selector } from "@/components/docente/selector";
import { Tarjeta } from "@/components/docente/tarjeta";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { asistenciaDelCurso, obtenerCurso } from "@/lib/registro-docente/servidor";
import { resumirAsistencia, ESTADOS_ASISTENCIA, ESTADO_ETIQUETA } from "@/lib/registro-docente/asistencia";
import { resolverReglas } from "@/lib/registro-docente/reglas";
import { editarEstudianteAction } from "../../../../actions";
import { Avisos } from "../../../../_componentes/avisos";
import { ReglasEditor } from "../../../../_componentes/reglas-editor";
import { CAMPO, ETIQUETA_CAMPO } from "../../../../_componentes/campos";
import { BorrarDelPadron } from "../../fila-padron";

export const dynamic = "force-dynamic";

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export default async function EstudiantePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; eid: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id, eid } = await params;
  const { error, ok } = await searchParams;
  const curso = await obtenerCurso(workspace.id, id);
  const e = curso?.estudiantes.find((x) => x.id === eid);
  if (!curso || !e) notFound();
  const cadena = { ...curso.cadena, estudiante: e.reglas };
  const reglas = resolverReglas(cadena).valores;
  const asis = await asistenciaDelCurso(curso.id);
  const r = resumirAsistencia(asis.porEstudiante.get(e.id) ?? [], reglas);
  const ruta = `/registro-docente/cursos/${curso.id}/estudiantes/${e.id}`;

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/cursos/${curso.id}`} className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← {curso.nombre}
      </Link>
      <PageHeader title={`${e.apellido}${e.nombre ? `, ${e.nombre}` : ""}`} description={e.bajaAt ? `Dado de baja el ${iso(e.bajaAt).split("-").reverse().join("/")}` : `N.° ${e.orden} del padrón`} />
      <Avisos error={error} ok={ok} />

      <Tarjeta titulo="Asistencia" punto={r.superaLimite ? "coral" : r.cercaDelLimite ? "ambar" : "verde"}>
        <div className="space-y-2 text-[13px]">
          <p className="text-[var(--doc-texto)]">
            {r.clases} {r.clases === 1 ? "clase" : "clases"} · {String(r.faltas).replace(".", ",")} faltas
            {reglas.limiteFaltas !== null ? ` de ${reglas.limiteFaltas} permitidas` : ""}
            {r.porcentaje !== null ? ` · ${String(r.porcentaje).replace(".", ",")} % de asistencia` : ""}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ESTADOS_ASISTENCIA.map((estado) => (
              <Etiqueta key={estado} tono="piedra">
                {ESTADO_ETIQUETA[estado]}: {r.conteo[estado]}
              </Etiqueta>
            ))}
          </div>
          {r.superaLimite ? (
            <p role="alert" className="flex items-start gap-2 rounded-[var(--doc-radio-campo)] bg-[var(--doc-peligro-suave)] px-3 py-2 font-medium text-[var(--doc-tp)]">
              <AlertCircle aria-hidden className="mt-px size-4 shrink-0" />
              Pasó el límite de faltas.
            </p>
          ) : r.cercaDelLimite ? (
            <p className="flex items-start gap-2 rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 font-medium text-[var(--doc-aviso)]">
              <AlertCircle aria-hidden className="mt-px size-4 shrink-0" />
              Está cerca del límite de faltas.
            </p>
          ) : null}
        </div>
      </Tarjeta>

      <Tarjeta titulo="Datos" punto="celeste">
        <form action={editarEstudianteAction} className="grid gap-3 sm:grid-cols-4">
          <input type="hidden" name="estudianteId" value={e.id} />
          <input type="hidden" name="volver" value={ruta} />
          <label className="sm:col-span-2">
            <span className={ETIQUETA_CAMPO}>Apellido</span>
            <input name="apellido" required maxLength={80} defaultValue={e.apellido} className={CAMPO} />
          </label>
          <label className="sm:col-span-2">
            <span className={ETIQUETA_CAMPO}>Nombre</span>
            <input name="nombre" maxLength={80} defaultValue={e.nombre} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>DNI</span>
            <input name="dni" inputMode="numeric" maxLength={12} defaultValue={e.dni ?? ""} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>N.° de orden</span>
            <input name="orden" inputMode="numeric" defaultValue={e.orden} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>Condición</span>
            {/* Columna angosta: en el celular ocupa el ancho; desde sm, sólo lo que mide la opción. */}
            <select name="condicion" defaultValue={e.condicion} className={`${CAMPO} sm:w-auto`}>
              <option value="R">Regular (R)</option>
              <option value="NR">No regular (NR)</option>
            </select>
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>Alta</span>
            <input type="date" name="altaAt" defaultValue={iso(e.altaAt)} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>Baja</span>
            <input type="date" name="bajaAt" defaultValue={iso(e.bajaAt)} className={CAMPO} />
          </label>
          <label className="sm:col-span-3">
            <span className={ETIQUETA_CAMPO}>Motivo de la baja</span>
            <input name="bajaMotivo" maxLength={120} defaultValue={e.bajaMotivo ?? ""} placeholder="Pase a otra escuela, cambio de sección, abandono…" className={CAMPO} />
          </label>
          <label className="sm:col-span-4">
            <span className={ETIQUETA_CAMPO}>Nota privada (sólo la ves vos)</span>
            <textarea name="notaPrivada" rows={3} maxLength={2000} defaultValue={e.notaPrivada ?? ""} className={CAMPO} />
          </label>
          {puedeEditar ? (
            <div className="sm:col-span-4">
              <Boton type="submit" variante="primario" icono={Save}>
                Guardar
              </Boton>
            </div>
          ) : null}
        </form>
      </Tarjeta>

      <section className="space-y-3">
        <h2 className="text-[16px] font-bold text-[var(--doc-texto)]">Reglas para este estudiante</h2>
        <Ayuda resumen="Usa las del curso.">Cambiá acá sólo lo que sea distinto para él o ella (por ejemplo, PPI u otra nota de aprobación).</Ayuda>
        <ReglasEditor nivel="estudiante" id={e.id} cadena={cadena} volver={ruta} puedeEditar={puedeEditar} />
      </section>

      {puedeEditar ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <BorrarDelPadron cursoId={curso.id} estudianteId={e.id} nombre={`${e.apellido}${e.nombre ? `, ${e.nombre}` : ""}`} />
          <span className="text-[var(--doc-texto-2)]">Sólo si se cargó por error.</span>
        </div>
      ) : null}
    </div>
  );
}
