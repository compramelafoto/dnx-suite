import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { fechaArgentina } from "@/lib/registro-docente/asistencia";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { preferenciasDe } from "@/lib/registro-docente/tp-ia-aprendizaje";
import { resolverCriterios } from "@/lib/registro-docente/tp-ia";
import { correccionAutomaticaConClave } from "@/lib/registro-docente/tp-ia-vista";
import { FormularioTp, type IaInicial } from "../formulario-tp";

/** Un TP nuevo arranca con los criterios de la docente y la corrección automática prendida. */
async function iaInicial(workspaceId: string, userId: number): Promise<IaInicial> {
  const conClave = correccionAutomaticaConClave();
  try {
    const pref = await preferenciasDe(workspaceId, userId);
    return { disponible: true, conClave, corregirConIa: conClave, expectativas: "", criterios: pref.criterios };
  } catch (e) {
    // Sin el SQL de la etapa 3 (P2021) el TP se crea como en la etapa 2.
    if ((e as { code?: unknown } | null)?.code !== "P2021") console.error("[registro-docente] no se pudieron leer los criterios de la docente", e);
    return { disponible: false, conClave, corregirConIa: false, expectativas: "", criterios: resolverCriterios(null, null) };
  }
}

export const dynamic = "force-dynamic";

export default async function NuevoTpPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, workspace } = await requireRegistro("MANAGE");
  const { id } = await params;
  const curso = await obtenerCurso(workspace.id, id);
  if (!curso) notFound();
  const periodos = curso.reglas.valores.periodos;
  const ia = await iaInicial(workspace.id, user.id);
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
        ia={ia}
      />
    </div>
  );
}
