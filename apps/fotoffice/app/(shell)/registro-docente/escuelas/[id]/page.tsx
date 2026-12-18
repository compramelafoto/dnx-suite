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
import { vistaLogoEscuela } from "@/lib/registro-docente/escuela-logo-servidor";
import { editarEscuelaAction, quitarLogoEscuelaAction, subirLogoEscuelaAction } from "../../actions";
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
  // El cliente de Prisma se regenera con la migración del banco: hasta entonces los tipos no traen estos campos.
  const logoClave = (e as unknown as { logoClave?: string | null }).logoClave ?? null;
  const logoUrl = await vistaLogoEscuela(logoClave);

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

      {puedeEditar ? (
        <Tarjeta titulo="Logo de la escuela" punto="celeste" className="space-y-3">
          <p className="text-[13px] text-[var(--doc-texto-2)]">
            Sale en el encabezado de las pruebas, trabajos prácticos y guías que imprimís para los cursos de esta escuela. Imagen PNG o JPG, de hasta 1 MB.
          </p>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={`Logo de ${e.nombre}`} className="h-24 w-auto rounded border border-[var(--doc-borde)] bg-white p-1" />
          ) : logoClave ? (
            <p className="text-sm">Hay un logo cargado, pero ahora no lo podemos mostrar.</p>
          ) : (
            <p className="text-sm">Todavía no cargaste un logo.</p>
          )}
          <form action={subirLogoEscuelaAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="escuelaId" value={e.id} />
            <label>
              <span className={ETIQUETA_CAMPO}>{logoClave ? "Cambiar el logo" : "Subir el logo"}</span>
              <input type="file" name="logo" accept="image/png,image/jpeg" required className={CAMPO} />
            </label>
            <Boton type="submit" variante="primario">
              Guardar logo
            </Boton>
          </form>
          {logoClave ? (
            <form action={quitarLogoEscuelaAction}>
              <input type="hidden" name="escuelaId" value={e.id} />
              <Boton type="submit" variante="secundario">
                Quitar el logo
              </Boton>
            </form>
          ) : null}
        </Tarjeta>
      ) : null}
    </div>
  );
}
