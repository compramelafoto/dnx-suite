import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { CargarClases } from "./cargar-clases";

export const dynamic = "force-dynamic";
/** La IA puede tardar en leer una planificación larga: la acción corre dentro de esta página. */
export const maxDuration = 300;

export default async function CargarClasesPage({ params }: { params: Promise<{ pid: string }> }) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid } = await params;
  const plan = await obtenerPlanificacion(workspace.id, pid);
  if (!plan) redirect("/registro-docente/planificaciones");
  if (!puedeEditar) redirect(`/registro-docente/planificaciones/${pid}`);
  const total = plan.unidades.reduce((s, u) => s + u.clases.length, 0);

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/planificaciones/${pid}`} className="text-sm text-[var(--doc-texto-2)]">
        ← {plan.titulo}
      </Link>
      <PageHeader
        title="Cargar muchas clases"
        description={`Escribí o pegá todas las clases juntas y se crean de una vez. Ahora la planificación tiene ${total} ${total === 1 ? "clase" : "clases"}: las nuevas se suman al final.`}
      />
      <CargarClases pid={pid} unidades={plan.unidades.map((u) => u.titulo)} />
    </div>
  );
}
