import Link from "next/link";
import { redirect } from "next/navigation";
import { FileX } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { versionesDeMiPlanificacion } from "@/lib/registro-docente/biblioteca-servidor";
import { EnlaceParaCopiar, RetirarVersion } from "../../../biblioteca/_componentes/botones-version";
import { fechaCorta } from "../../../biblioteca/_componentes/vista-version";
import { PublicarVersion, type ArchivoParaPublicar } from "./publicar-version";

export const dynamic = "force-dynamic";

const VISIBILIDAD: Record<string, string> = { PUBLICA: "En la biblioteca", ENLACE: "Sólo con el enlace" };

export default async function PublicarPage({ params }: { params: Promise<{ pid: string }> }) {
  const { user, workspace } = await requireRegistro("MANAGE");
  const { pid } = await params;
  // Ya viene sin las subidas sin confirmar.
  const plan = await obtenerPlanificacion(workspace.id, pid);
  if (!plan) redirect("/registro-docente/planificaciones");
  const versiones = await versionesDeMiPlanificacion(workspace.id, pid);

  // Al cliente va sólo el id, el título y el nombre de cada archivo (nunca su clave).
  // Por unidad, primero el material de la unidad y después el de sus clases (el orden en que se publican).
  const archivos: ArchivoParaPublicar[] = plan.unidades.flatMap((u) => [
    ...u.materiales
      .filter((m) => m.tipo === "ARCHIVO")
      .map((m) => ({ id: m.id, titulo: m.titulo, nombreArchivo: m.nombreArchivo ?? "", clase: `${u.titulo} · material de la unidad` })),
    ...u.clases.flatMap((c) =>
      c.materiales
        .filter((m) => m.tipo === "ARCHIVO")
        .map((m) => ({ id: m.id, titulo: m.titulo, nombreArchivo: m.nombreArchivo ?? "", clase: `Clase ${c.numero} · ${c.titulo}` })),
    ),
  ]);
  const totalClases = plan.unidades.reduce((s, u) => s + u.clases.length, 0);

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/planificaciones/${plan.id}`} className="text-sm text-[var(--doc-texto-2)]">
        ← {plan.titulo}
      </Link>
      <PageHeader title="Publicar en la biblioteca" />
      <Ayuda resumen="Se publica una foto de la planificación como está hoy. Tus notas privadas nunca se publican.">
        Si después la cambiás, la versión publicada no cambia: podés publicar otra cuando quieras.
      </Ayuda>

      {totalClases === 0 ? (
        <Vacio icono={FileX} titulo="La planificación todavía no tiene clases" texto="Cargá al menos una antes de publicarla." />
      ) : (
        <PublicarVersion pid={plan.id} autorInicial={user.name ?? ""} descripcionInicial={plan.descripcion ?? ""} archivos={archivos} />
      )}

      <Tarjeta titulo="Versiones publicadas" punto="celeste">
        {versiones.length === 0 ? (
          <p className="text-sm text-[var(--doc-texto-2)]">Todavía no publicaste ninguna versión de esta planificación.</p>
        ) : (
          <ul className="space-y-3">
            {versiones.map((v) => (
              <li key={v.id} className="space-y-2 border-t border-[var(--doc-borde)] pt-3 text-sm first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Versión {v.numero}</strong> · {fechaCorta(v.publicadaAt)} · {VISIBILIDAD[v.visibilidad] ?? v.visibilidad} · copiada {v.copias}{" "}
                    {v.copias === 1 ? "vez" : "veces"}
                    {v.retiradaAt ? <span className="text-[var(--doc-texto-2)]"> · retirada el {fechaCorta(v.retiradaAt)}</span> : null}
                  </span>
                  {v.retiradaAt ? null : <RetirarVersion versionId={v.id} pid={plan.id} />}
                </div>
                {v.retiradaAt ? null : <EnlaceParaCopiar token={v.token} />}
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}
