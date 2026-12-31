import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { gruposDeMateriales } from "@/lib/registro-docente/banco-pantalla";
import { EditorConsigna } from "../../../_componentes/editor-consigna";

export const dynamic = "force-dynamic";

const uno = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

export default async function NuevaConsignaPage({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid } = await params;
  const q = await searchParams;
  const plan = await obtenerPlanificacion(workspace.id, pid);
  if (!plan) redirect("/registro-docente/planificaciones");
  const recursos = `/registro-docente/planificaciones/${pid}/recursos`;
  if (!puedeEditar) redirect(recursos);

  return (
    <div className="space-y-6">
      <Link href={`${recursos}#banco`} className="text-sm text-[var(--fo-muted)]">
        ← Banco de consignas
      </Link>
      <PageHeader title="Nueva consigna" description={plan.titulo} />
      <section className="fo-card p-5">
        <EditorConsigna
          pid={plan.id}
          unidades={plan.unidades.map((u, i) => ({ id: u.id, numero: i + 1, titulo: u.titulo, clases: u.clases.map((c) => ({ id: c.id, numero: c.numero, titulo: c.titulo })) }))}
          grupos={gruposDeMateriales(plan.unidades)}
          unidadInicial={uno(q.unidad)}
          claseInicial={uno(q.clase)}
        />
      </section>
    </div>
  );
}
