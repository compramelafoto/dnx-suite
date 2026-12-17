import { notFound } from "next/navigation";
import { Save } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { editarCursoAction } from "../../../actions";
import { Avisos } from "../../../_componentes/avisos";
import { CursoNav } from "../../../_componentes/curso-nav";
import { CAMPO, CASILLA, ETIQUETA_CAMPO, FILA_CASILLA } from "../../../_componentes/campos";

export const dynamic = "force-dynamic";

export default async function DatosCursoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id } = await params;
  const { error, ok } = await searchParams;
  const c = await obtenerCurso(workspace.id, id);
  if (!c) notFound();
  return (
    <div className="space-y-6">
      <PageHeader title={c.nombre} description="Año, división, materia, turno y ciclo lectivo." />
      <CursoNav cursoId={c.id} activa="datos" periodos={c.reglas.valores.periodos} />
      <Avisos error={error} ok={ok} />
      <Tarjeta>
        <form action={editarCursoAction} className="grid gap-3 sm:grid-cols-5">
          <input type="hidden" name="cursoId" value={c.id} />
          <label>
            <span className={ETIQUETA_CAMPO}>Año</span>
            <input name="anio" required maxLength={20} defaultValue={c.anio} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>División</span>
            <input name="division" maxLength={20} defaultValue={c.division ?? ""} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>Materia</span>
            <input name="materia" required maxLength={80} defaultValue={c.materia} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>Turno</span>
            <input name="turno" maxLength={30} defaultValue={c.turno ?? ""} className={CAMPO} />
          </label>
          <label>
            <span className={ETIQUETA_CAMPO}>Ciclo lectivo</span>
            <input name="cicloLectivo" inputMode="numeric" defaultValue={c.cicloLectivo} className={CAMPO} />
          </label>
          <label className={`${FILA_CASILLA} text-[var(--doc-texto)] sm:col-span-5`}>
            <input type="checkbox" name="archivado" defaultChecked={Boolean(c.archivadoAt)} className={CASILLA} /> Archivar el curso (deja de aparecer en la lista y en «Pasar lista»; no se borra nada)
          </label>
          {puedeEditar ? (
            <div className="sm:col-span-5">
              <Boton type="submit" variante="primario" icono={Save}>
                Guardar
              </Boton>
            </div>
          ) : null}
        </form>
      </Tarjeta>
    </div>
  );
}
