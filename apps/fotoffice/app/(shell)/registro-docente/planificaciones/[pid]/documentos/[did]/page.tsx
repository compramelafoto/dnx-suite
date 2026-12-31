import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { NOMBRE_TIPO_DOCUMENTO } from "@/lib/registro-docente/banco";
import { gruposDeMateriales } from "@/lib/registro-docente/banco-pantalla";
import { documentoParaImprimir, listarConsignas, obtenerDocumento } from "@/lib/registro-docente/banco-servidor";
import { listarPlanificaciones, obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { EditorDocumento } from "../../../_componentes/editor-documento";

export const dynamic = "force-dynamic";

export default async function DocumentoPage({ params }: { params: Promise<{ pid: string; did: string }> }) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid, did } = await params;
  const recursos = `/registro-docente/planificaciones/${pid}/recursos`;
  const [plan, doc] = await Promise.all([obtenerPlanificacion(workspace.id, pid), obtenerDocumento(workspace.id, did)]);
  if (!plan) redirect("/registro-docente/planificaciones");
  // Un documento borrado (o de otra planificación) vuelve a «Recursos».
  if (!doc || doc.planificacionId !== plan.id) redirect(recursos);

  const [activas, archivadas, impresion, planes] = await Promise.all([
    listarConsignas(workspace.id, pid),
    listarConsignas(workspace.id, pid, { archivadas: true }),
    documentoParaImprimir(workspace.id, did),
    listarPlanificaciones(workspace.id),
  ]);
  // Las archivadas sólo hacen falta si el documento ya las usa (para mostrarlas y sumar sus puntos).
  const usadas = new Set(doc.items.flatMap((i) => (i.consignaId ? [i.consignaId] : [])));
  const banco = [...activas, ...archivadas.filter((c) => usadas.has(c.id))].map((c) => ({
    id: c.id,
    unidadId: c.unidadId,
    tipo: c.tipo,
    enunciado: c.enunciado,
    temas: c.temas,
    puntaje: c.puntaje,
    puntosJustificacion: c.puntosJustificacion,
    archivada: c.archivada,
  }));
  const cursos = planes.find((p) => p.id === pid)?.cursos ?? [];
  const unidad = plan.unidades.findIndex((u) => u.id === doc.unidadId);

  return (
    <div className="space-y-6">
      <Link href={recursos} className="text-sm text-[var(--fo-muted)]">
        ← Recursos de {plan.titulo}
      </Link>
      <PageHeader
        title={doc.titulo}
        description={`${NOMBRE_TIPO_DOCUMENTO[doc.tipo]} · ${unidad >= 0 ? `Unidad ${unidad + 1}: ${plan.unidades[unidad].titulo}` : "De toda la planificación"}`}
      />
      <EditorDocumento
        key={doc.id}
        pid={plan.id}
        puedeEditar={puedeEditar}
        documento={{
          id: doc.id,
          unidadId: doc.unidadId,
          tipo: doc.tipo,
          titulo: doc.titulo,
          instrucciones: doc.instrucciones,
          versiones: doc.versiones,
          items: doc.items,
        }}
        banco={banco}
        unidades={plan.unidades.map((u, i) => ({ id: u.id, numero: i + 1, titulo: u.titulo, clases: u.clases.map((c) => ({ id: c.id, numero: c.numero, titulo: c.titulo })) }))}
        grupos={gruposDeMateriales(plan.unidades)}
        cursos={cursos}
        materiales={impresion?.materiales ?? []}
      />
    </div>
  );
}
