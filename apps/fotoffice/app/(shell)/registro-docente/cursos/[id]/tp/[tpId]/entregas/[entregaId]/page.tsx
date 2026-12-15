import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerCurso, reglasDeEstudiante } from "@/lib/registro-docente/servidor";
import { entregaParaCorregir } from "@/lib/registro-docente/tp-servidor";
import { Avisos } from "../../../../../../_componentes/avisos";
import { cancelarReentregaAction, habilitarReentregaAction } from "../../../actions";
import { Correccion } from "./correccion";

export const dynamic = "force-dynamic";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function CorregirEntregaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; tpId: string; entregaId: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id, tpId, entregaId } = await params;
  const { error, ok } = await searchParams;
  const datos = await entregaParaCorregir(workspace.id, entregaId).catch(() => null);
  if (!datos || datos.tp.id !== tpId || datos.tp.cursoId !== id) notFound();
  const { tp, consignas, entrega, estudiante, fotos, correccion, siguienteId } = datos;

  // El redondeo hace falta para mostrar la nota sugerida en vivo igual que la calcula el servidor.
  const curso = await obtenerCurso(workspace.id, id);
  const est = curso?.estudiantes.find((e) => e.id === estudiante.id);
  if (!curso || !est) notFound();
  const reglas = reglasDeEstudiante(curso, est);

  const ruta = `/registro-docente/cursos/${id}/tp/${tp.id}`;
  const enviada = entrega.estado !== "BORRADOR";

  return (
    <div className="space-y-6">
      <Link href={ruta} className="text-sm text-[var(--fo-muted)]">
        ← {tp.titulo}
      </Link>
      <PageHeader
        title={estudiante.nombre}
        description={`${tp.titulo}${entrega.entregadaAt ? ` · entregó el ${fecha(entrega.entregadaAt)}` : ""}${entrega.tarde ? " · tarde" : ""}`}
      />
      <Avisos error={error} ok={ok} />

      {!enviada ? (
        <p className="fo-alert-warning">
          {correccion?.aprobadaAt
            ? "Le habilitaste la reentrega: la está rehaciendo. Cuando la envíe, la corregís de nuevo acá. En la planilla sigue la nota anterior."
            : "Todavía no la envió."}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Fotos: las direcciones firmadas duran 15 minutos; si se vencen, alcanza con recargar. */}
        <section className="space-y-4">
          {fotos.length ? (
            fotos.map((f) => (
              <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="block" title="Abrir la foto en otra pestaña">
                {/* eslint-disable-next-line @next/next/no-img-element -- dirección firmada del almacén privado */}
                <img src={f.url} alt={`Foto ${f.orden} de la entrega de ${estudiante.nombre}`} className="w-full rounded border border-[var(--fo-border)]" />
                <span className="fo-helper">Foto {f.orden} · tocá para verla en grande</span>
              </a>
            ))
          ) : (
            <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">La entrega no tiene fotos.</div>
          )}
        </section>

        <section className="space-y-4">
          <Correccion
            cursoId={id}
            tpId={tp.id}
            entregaId={entrega.id}
            version={entrega.version}
            siguienteId={siguienteId}
            estado={entrega.estado}
            puedeEditar={puedeEditar && enviada}
            consignas={consignas}
            correccion={correccion}
            reglas={{ notaMinima: reglas.notaMinima, notaMaxima: reglas.notaMaxima, decimales: reglas.decimales, redondeo: reglas.redondeo }}
          />
          {puedeEditar && entrega.estado === "APROBADA" ? (
            <form action={habilitarReentregaAction} className="fo-card space-y-2 p-5">
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <input type="hidden" name="entregaId" value={entrega.id} />
              <p className="fo-helper">Si tiene que rehacer el trabajo, habilitale una nueva entrega. La nota de la planilla queda hasta que vuelvas a aprobar.</p>
              <button className="fo-btn fo-btn-secondary">Habilitar reentrega</button>
            </form>
          ) : null}
          {puedeEditar && entrega.estado === "BORRADOR" && entrega.reentregaHabilitada && correccion?.aprobadaAt ? (
            <form action={cancelarReentregaAction} className="fo-card space-y-2 p-5">
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <input type="hidden" name="entregaId" value={entrega.id} />
              <p className="fo-helper">Si ya no hace falta que la rehaga, cancelá la reentrega: vuelve a quedar aprobada con la misma nota.</p>
              <button className="fo-btn fo-btn-secondary">Cancelar reentrega</button>
            </form>
          ) : null}
        </section>
      </div>
    </div>
  );
}
