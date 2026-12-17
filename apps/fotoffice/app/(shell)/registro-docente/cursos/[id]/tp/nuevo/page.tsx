import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { fechaArgentina } from "@/lib/registro-docente/asistencia";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { FormularioTp } from "../formulario-tp";

export const dynamic = "force-dynamic";

export default async function NuevoTpPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspace } = await requireRegistro("MANAGE");
  const { id } = await params;
  const curso = await obtenerCurso(workspace.id, id);
  if (!curso) notFound();
  const periodos = curso.reglas.valores.periodos;
  // Arranca en el período de hoy si tiene fechas; si no, en el primero.
  const hoy = fechaArgentina();
  const actual = periodos.find((p) => p.desde && p.hasta && p.desde <= hoy && hoy <= p.hasta) ?? periodos[0];

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/cursos/${curso.id}`} className="text-sm text-[var(--fo-muted)]">
        ← {curso.nombre}
      </Link>
      <PageHeader
        title="Nuevo trabajo práctico"
        description="Escribí las consignas y cuánto vale cada una. Se guarda sin publicar: los estudiantes lo ven recién cuando tocás «Publicar»."
      />
      <FormularioTp
        cursoId={curso.id}
        periodos={periodos.map((p) => ({ clave: p.clave, nombre: p.nombre }))}
        valores={{ titulo: "", periodo: actual?.clave ?? "", entregaHasta: null, consignaGeneral: null, consignas: [] }}
      />
    </div>
  );
}
