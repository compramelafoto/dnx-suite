import Link from "next/link";
import { notFound } from "next/navigation";
import { School } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { claseBoton } from "@/components/docente/boton";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { Avisos } from "../../../_componentes/avisos";
import { CursoNav } from "../../../_componentes/curso-nav";
import { ReglasEditor } from "../../../_componentes/reglas-editor";

export const dynamic = "force-dynamic";

export default async function ReglasCursoPage({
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
      <PageHeader
        title={`Reglas de ${c.nombre}`}
        actions={
          <Link href={`/registro-docente/escuelas/${c.escuela.id}`} className={claseBoton("secundario")}>
            <School aria-hidden className="size-4 shrink-0" />
            Ver las reglas de la escuela
          </Link>
        }
      />
      <CursoNav cursoId={c.id} activa="reglas" periodos={c.reglas.valores.periodos} />
      <Ayuda resumen="Este curso usa las reglas de la escuela.">
        Si cambiás una acá, vale sólo para este curso y queda marcada; con «Volver a la regla de la escuela» se deshace.
      </Ayuda>
      <Avisos error={error} ok={ok} />
      <ReglasEditor nivel="curso" id={c.id} cadena={c.cadena} volver={`/registro-docente/cursos/${c.id}/reglas`} puedeEditar={puedeEditar} />
    </div>
  );
}
