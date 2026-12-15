import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { bandejaTp } from "@/lib/registro-docente/tp-servidor";
import { FormularioTp } from "../../formulario-tp";

export const dynamic = "force-dynamic";

export default async function EditarTpPage({ params }: { params: Promise<{ id: string; tpId: string }> }) {
  const { workspace } = await requireRegistro("MANAGE");
  const { id, tpId } = await params;
  const curso = await obtenerCurso(workspace.id, id);
  if (!curso) notFound();
  const bandeja = await bandejaTp(workspace.id, tpId).catch(() => null);
  if (!bandeja || bandeja.tp.cursoId !== curso.id) notFound();
  const { tp, consignas, filas } = bandeja;
  // La bandeja sólo trae nota de las correcciones aprobadas: con alguna, los % quedan fijos.
  const hayAprobadas = filas.some((f) => f.nota !== null);

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/cursos/${curso.id}/tp/${tp.id}`} className="text-sm text-[var(--fo-muted)]">
        ← {tp.titulo}
      </Link>
      <PageHeader title="Editar trabajo práctico" description={curso.nombre} />
      <FormularioTp
        cursoId={curso.id}
        tpId={tp.id}
        periodos={curso.reglas.valores.periodos.map((p) => ({ clave: p.clave, nombre: p.nombre }))}
        valores={{
          titulo: tp.titulo,
          periodo: tp.periodo,
          entregaHasta: tp.entregaHasta,
          consignaGeneral: tp.consignaGeneral,
          consignas: consignas.map((c) => ({ id: c.id, texto: c.texto, peso: c.peso, respuestaEsperada: c.respuestaEsperada })),
        }}
        bloquearPesos={hayAprobadas}
      />
    </div>
  );
}
