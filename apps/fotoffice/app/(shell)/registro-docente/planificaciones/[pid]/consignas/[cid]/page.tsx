import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerConsigna } from "@/lib/registro-docente/banco-servidor";
import { NOMBRE_TIPO_CONSIGNA } from "@/lib/registro-docente/banco";
import { gruposDeMateriales, textoUsos } from "@/lib/registro-docente/banco-pantalla";
import { obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { EditorConsigna } from "../../../_componentes/editor-consigna";

export const dynamic = "force-dynamic";

export default async function EditarConsignaPage({ params }: { params: Promise<{ pid: string; cid: string }> }) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid, cid } = await params;
  const recursos = `/registro-docente/planificaciones/${pid}/recursos`;
  const [plan, c] = await Promise.all([obtenerPlanificacion(workspace.id, pid), obtenerConsigna(workspace.id, cid)]);
  if (!plan) redirect("/registro-docente/planificaciones");
  // Una consigna borrada (o de otra planificación) vuelve al banco.
  if (!c || c.planificacionId !== plan.id) redirect(`${recursos}#banco`);

  return (
    <div className="space-y-6">
      <Link href={`${recursos}#banco`} className="text-sm text-[var(--fo-muted)]">
        ← Banco de consignas
      </Link>
      <PageHeader
        title={`Consigna de ${NOMBRE_TIPO_CONSIGNA[c.tipo].toLowerCase()}`}
        description={`${plan.titulo} · ${textoUsos(c.usos)}${c.archivada ? " · Archivada" : ""}`}
      />
      {c.usos > 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">
          Los cambios se ven en {c.usos === 1 ? "el documento que la usa" : `los ${c.usos} documentos que la usan`}.
        </p>
      ) : null}
      {puedeEditar ? (
        <section className="fo-card p-5">
          <EditorConsigna
            pid={plan.id}
            unidades={plan.unidades.map((u, i) => ({ id: u.id, numero: i + 1, titulo: u.titulo, clases: u.clases.map((k) => ({ id: k.id, numero: k.numero, titulo: k.titulo })) }))}
            grupos={gruposDeMateriales(plan.unidades)}
            inicial={{
              id: c.id,
              unidadId: c.unidadId,
              claseId: c.claseId,
              tipo: c.tipo,
              enunciado: c.enunciado,
              puntaje: c.puntaje,
              opciones: c.opciones,
              correcta: c.correcta,
              verdadera: c.verdadera,
              pideJustificacion: c.pideJustificacion,
              puntosJustificacion: c.puntosJustificacion,
              respuestaJustificacion: c.respuestaJustificacion,
              respuestaEsperada: c.respuestaEsperada,
              renglones: c.renglones,
              temas: c.temas,
              materiales: c.materiales.map((m) => ({ materialId: m.materialId, ubicacion: m.ubicacion })),
            }}
          />
        </section>
      ) : (
        <p className="whitespace-pre-line">{c.enunciado}</p>
      )}
    </div>
  );
}
