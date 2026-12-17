import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { EditorClase } from "../../../_componentes/editor-clase";
import { Materiales } from "../../../_componentes/materiales";

export const dynamic = "force-dynamic";

// Enlace con la forma del Boton secundario del kit (Boton es un <button> y acá se navega).
const ENLACE_SECUNDARIO =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3.5 py-2 text-[13px] font-semibold text-[var(--doc-texto-boton)] transition-colors duration-200 hover:bg-[var(--doc-barra)] motion-reduce:transition-none sm:min-h-0";

export default async function ClasePlanificadaPage({ params }: { params: Promise<{ pid: string; cid: string }> }) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid, cid } = await params;
  const plan = await obtenerPlanificacion(workspace.id, pid);
  if (!plan) redirect("/registro-docente/planificaciones");
  const clases = plan.unidades.flatMap((u, i) => u.clases.map((c) => ({ ...c, unidad: { numero: i + 1, titulo: u.titulo } })));
  const indice = clases.findIndex((c) => c.id === cid);
  // Una clase borrada (o de otra planificación) vuelve a la planificación.
  if (indice < 0) redirect(`/registro-docente/planificaciones/${pid}`);
  const clase = clases[indice];
  const anterior = clases[indice - 1];
  const siguiente = clases[indice + 1];
  const base = `/registro-docente/planificaciones/${pid}`;

  return (
    <div className="space-y-6">
      <Link href={base} className="text-sm text-[var(--doc-texto-2)]">
        ← {plan.titulo}
      </Link>
      <PageHeader
        title={`Clase ${clase.numero} de ${clases.length} · ${clase.titulo}`}
        description={`Unidad ${clase.unidad.numero}: ${clase.unidad.titulo}`}
        actions={
          <>
            {anterior ? (
              <Link href={`${base}/clases/${anterior.id}`} className={ENLACE_SECUNDARIO}>
                <ChevronLeft aria-hidden className="size-4 shrink-0" />
                Clase {anterior.numero}
              </Link>
            ) : null}
            {siguiente ? (
              <Link href={`${base}/clases/${siguiente.id}`} className={ENLACE_SECUNDARIO}>
                Clase {siguiente.numero}
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </Link>
            ) : null}
          </>
        }
      />

      <EditorClase
        // La `key` rehace el formulario al pasar a otra clase, así no arrastra lo escrito en la anterior.
        key={clase.id}
        pid={plan.id}
        puedeEditar={puedeEditar}
        clase={{
          id: clase.id,
          unidadId: clase.unidadId,
          titulo: clase.titulo,
          temas: clase.temas,
          tarea: clase.tarea,
          tpModelo: clase.tpModelo,
          notasPrivadas: clase.notasPrivadas,
        }}
      />

      <Materiales
        pid={plan.id}
        claseId={clase.id}
        puedeEditar={puedeEditar}
        materiales={clase.materiales.map((m) => ({
          id: m.id,
          tipo: m.tipo,
          titulo: m.titulo,
          nombreArchivo: m.nombreArchivo,
          mime: m.mime,
          tamano: m.tamano,
          url: m.url,
          referencia: m.referencia,
        }))}
      />
    </div>
  );
}
