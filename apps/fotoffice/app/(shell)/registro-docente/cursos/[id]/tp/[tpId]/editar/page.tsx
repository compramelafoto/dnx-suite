import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { bandejaTp } from "@/lib/registro-docente/tp-servidor";
import { resolverCriterios } from "@/lib/registro-docente/tp-ia";
import { preferenciasDe } from "@/lib/registro-docente/tp-ia-aprendizaje";
import { ajustesIaDeTp, correccionAutomaticaConClave, type MaterialTp } from "@/lib/registro-docente/tp-ia-vista";
import { almacenTpConfigurado, urlVistaMaterial } from "@/lib/registro-docente/tp-almacen";
import { FormularioTp, type IaInicial } from "../../formulario-tp";
import { Materiales, type MaterialEnPantalla } from "./materiales";

export const dynamic = "force-dynamic";
/** «Sugerir respuestas desde el material» puede tardar hasta 2 minutos. */
export const maxDuration = 300;

async function conEnlaces(materiales: MaterialTp[]): Promise<MaterialEnPantalla[]> {
  const conAlmacen = almacenTpConfigurado();
  return Promise.all(
    materiales.map(async (m) => ({
      id: m.id,
      titulo: m.titulo,
      tipo: m.tipo,
      tamano: m.tamano,
      paginas: m.paginas,
      url: conAlmacen ? await urlVistaMaterial(m.clave).catch(() => null) : null,
    })),
  );
}

export default async function EditarTpPage({ params }: { params: Promise<{ id: string; tpId: string }> }) {
  const { user, workspace } = await requireRegistro("MANAGE");
  const { id, tpId } = await params;
  const curso = await obtenerCurso(workspace.id, id);
  if (!curso) notFound();
  const bandeja = await bandejaTp(workspace.id, tpId).catch(() => null);
  if (!bandeja || bandeja.tp.cursoId !== curso.id) notFound();
  const { tp, consignas, filas } = bandeja;
  // La bandeja sólo trae nota de las correcciones aprobadas: con alguna, los % quedan fijos.
  const hayAprobadas = filas.some((f) => f.nota !== null);

  // Corrección automática: criterios = los de la docente con lo que fija el TP encima (R18).
  const ajustes = await ajustesIaDeTp(workspace.id, tp.id);
  const pref = ajustes ? await preferenciasDe(workspace.id, ajustes.docenteUserId ?? user.id).catch(() => null) : null;
  const ia: IaInicial =
    ajustes && pref
      ? {
          disponible: true,
          conClave: correccionAutomaticaConClave(),
          corregirConIa: ajustes.corregirConIa,
          expectativas: ajustes.expectativas ?? "",
          criterios: resolverCriterios(pref.criterios, ajustes.criterios),
        }
      : { disponible: false, conClave: false, corregirConIa: false, expectativas: "", criterios: resolverCriterios(null, null) };
  const materiales = ajustes && pref ? await conEnlaces(ajustes.materiales) : [];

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
        ia={ia}
        material={ia.disponible ? <Materiales tpId={tp.id} materiales={materiales} /> : undefined}
        hayMaterial={materiales.length > 0}
      />
    </div>
  );
}
