import Link from "next/link";
import { notFound } from "next/navigation";
import { Save } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Boton } from "@/components/docente/boton";
import { Selector } from "@/components/docente/selector";
import { Tarjeta } from "@/components/docente/tarjeta";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerEscuela } from "@/lib/registro-docente/servidor";
import { MODELOS } from "@/lib/registro-docente/reglas";
import { editarEscuelaAction } from "../../actions";
import { Avisos } from "../../_componentes/avisos";
import { ReglasEditor } from "../../_componentes/reglas-editor";
import { CAMPO, ETIQUETA_CAMPO } from "../../_componentes/campos";

export const dynamic = "force-dynamic";

export default async function EscuelaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id } = await params;
  const { error, ok } = await searchParams;
  const e = await obtenerEscuela(workspace.id, id);
  if (!e) notFound();
  const ruta = `/registro-docente/escuelas/${e.id}`;

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← Registro docente
      </Link>
      <PageHeader title={`${e.nombre}${e.numero ? ` N.° ${e.numero}` : ""}`} />
      <Ayuda resumen="Las reglas de la escuela valen para todos sus cursos.">
        Si un curso o un estudiante necesita otra cosa, se cambia ahí y queda marcado.
      </Ayuda>
      <Avisos error={error} ok={ok} />

      <section className="space-y-3">
        <h2 className="text-[16px] font-bold text-[var(--doc-texto)]">Reglas de la escuela</h2>
        <ReglasEditor nivel="escuela" id={e.id} cadena={{ modelo: e.modelo, escuela: e.reglas }} volver={ruta} puedeEditar={puedeEditar} />
      </section>

      {puedeEditar ? (
        <Tarjeta titulo="Datos de la escuela" punto="celeste">
          <form action={editarEscuelaAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="escuelaId" value={e.id} />
            <label className="md:col-span-2">
              <span className={ETIQUETA_CAMPO}>Nombre</span>
              <input name="nombre" required maxLength={120} defaultValue={e.nombre} className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Número</span>
              <input name="numero" maxLength={20} defaultValue={e.numero ?? ""} className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Localidad</span>
              <input name="localidad" maxLength={80} defaultValue={e.localidad ?? ""} className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>CUE</span>
              <input name="cue" maxLength={20} defaultValue={e.cue ?? ""} className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Modelo de reglas</span>
              <Selector name="modelo" defaultValue={e.modelo}>
                {MODELOS.map((m) => (
                  <option key={m.clave} value={m.clave}>
                    {m.nombre}
                  </option>
                ))}
              </Selector>
            </label>
            <div className="md:col-span-2">
              <Boton type="submit" variante="primario" icono={Save}>
                Guardar
              </Boton>
            </div>
          </form>
        </Tarjeta>
      ) : null}
    </div>
  );
}
