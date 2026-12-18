import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { claseBoton } from "@/components/docente/boton";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { BotonCuadernillo } from "@/components/registro-docente/boton-cuadernillo";
import { EditorClase } from "../../../_componentes/editor-clase";
import { Materiales } from "../../../_componentes/materiales";

export const dynamic = "force-dynamic";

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
              <Link href={`${base}/clases/${anterior.id}`} className={claseBoton("secundario")}>
                <ChevronLeft aria-hidden className="size-4 shrink-0" />
                Clase {anterior.numero}
              </Link>
            ) : null}
            {siguiente ? (
              <Link href={`${base}/clases/${siguiente.id}`} className={claseBoton("secundario")}>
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
          paraTraer: clase.paraTraer,
          tpModelo: clase.tpModelo,
          notasPrivadas: clase.notasPrivadas,
        }}
      />

      <div>
        <BotonCuadernillo href={`${base}/cuadernillo?clase=${clase.id}`} texto="Descargar esta clase (PDF)" className={claseBoton("secundario")} />
      </div>

      <Materiales
        pid={plan.id}
        destino={{ claseId: clase.id }}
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
