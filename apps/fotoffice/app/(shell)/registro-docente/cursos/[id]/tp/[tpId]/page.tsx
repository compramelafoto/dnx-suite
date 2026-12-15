import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { PageHeader } from "@/components/page-header";
import { appUrl } from "@/lib/app-url";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { formatearNota } from "@/lib/registro-docente/notas";
import { ordenesConFallaComun, textoCosto, textoEstadoIa } from "@/lib/registro-docente/tp-ia-pantalla";
import { bandejaTp, type BandejaTp } from "@/lib/registro-docente/tp-servidor";
import { Avisos } from "../../../../_componentes/avisos";
import { cerrarTpAction, publicarTpAction, reabrirTpAction } from "../actions";
import { EnlaceTp } from "./enlace-tp";

export const dynamic = "force-dynamic";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function estadoDe(f: BandejaTp["filas"][number]): { texto: string; clase: string } {
  if (!f.entrega) return { texto: "Sin entregar", clase: "text-[var(--fo-muted)]" };
  if (f.entrega.estado === "BORRADOR") {
    return f.nota !== null
      ? { texto: "Rehaciendo la entrega", clase: "text-[var(--fo-warning)]" }
      : { texto: "Empezó, sin enviar", clase: "text-[var(--fo-muted)]" };
  }
  if (f.entrega.estado === "ENTREGADA") return { texto: "Por corregir", clase: "font-medium text-[var(--fo-warning)]" };
  return { texto: "Aprobada", clase: "text-[var(--fo-success)]" };
}

export default async function BandejaTpPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; tpId: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("VIEW");
  const { id, tpId } = await params;
  const { error, ok } = await searchParams;
  const bandeja = await bandejaTp(workspace.id, tpId).catch(() => null);
  if (!bandeja || bandeja.tp.cursoId !== id) notFound();
  const { tp, consignas, filas, iaTp } = bandeja;
  // Corrección automática: la columna sólo aparece si alguna entrega la tiene.
  const conIa = filas.some((f) => f.ia);
  const fallas = ordenesConFallaComun(iaTp?.fallaComun ?? [], consignas);

  const publicado = Boolean(tp.publicadoAt);
  const cerrado = Boolean(tp.cerradoAt);
  const base = appUrl();
  const url = publicado && base ? `${base}/estudiantes/tp/${tp.codigo}` : null;
  const qr = url ? await QRCode.toDataURL(url, { margin: 1, width: 360 }) : null;

  const enviadas = filas.filter((f) => f.entrega && f.entrega.estado !== "BORRADOR");
  const contadores = [
    { etiqueta: "Entregaron", valor: enviadas.length },
    { etiqueta: "Faltan", valor: filas.length - enviadas.length },
    { etiqueta: "Por corregir", valor: filas.filter((f) => f.entrega?.estado === "ENTREGADA").length },
    { etiqueta: "Aprobadas", valor: filas.filter((f) => f.entrega?.estado === "APROBADA").length },
    { etiqueta: "Tarde", valor: enviadas.filter((f) => f.entrega?.tarde).length },
  ];
  const ruta = `/registro-docente/cursos/${id}/tp/${tp.id}`;
  const estadoTp = !publicado ? "Sin publicar: los estudiantes todavía no lo ven." : cerrado ? "Entregas cerradas." : "Publicado: recibe entregas.";

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/cursos/${id}`} className="text-sm text-[var(--fo-muted)]">
        ← Volver al curso
      </Link>
      <PageHeader
        title={tp.titulo}
        description={`${estadoTp}${tp.entregaHasta ? ` Fecha de entrega: ${dia(tp.entregaHasta)}.` : ""}`}
      />
      <Avisos error={error} ok={ok} />

      {puedeEditar ? (
        <div className="flex flex-wrap gap-2">
          {!publicado ? (
            <form action={publicarTpAction}>
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <button className="fo-btn fo-btn-primary">Publicar</button>
            </form>
          ) : cerrado ? (
            <form action={reabrirTpAction}>
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <button className="fo-btn fo-btn-secondary">Reabrir entregas</button>
            </form>
          ) : (
            <form action={cerrarTpAction}>
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <button className="fo-btn fo-btn-secondary">Cerrar entregas</button>
            </form>
          )}
          <Link href={`${ruta}/editar`} className="fo-btn fo-btn-ghost">
            Editar consignas
          </Link>
        </div>
      ) : null}

      {publicado ? (
        <section className="fo-card p-5">
          {url && qr ? (
            <EnlaceTp url={url} qr={qr} titulo={tp.titulo} />
          ) : (
            <p className="fo-alert-warning">El TP está publicado (código {tp.codigo}), pero falta configurar la dirección pública de la aplicación para armar el enlace y el QR.</p>
          )}
        </section>
      ) : null}

      {fallas.map((n) => (
        <p key={n} className="fo-alert-warning">
          Casi todos tuvieron mal la consigna {n}: revisá si la pregunta está bien escrita.
        </p>
      ))}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {contadores.map((c) => (
          <div key={c.etiqueta} className="fo-card p-4">
            <p className="fo-helper">{c.etiqueta}</p>
            <p className="text-2xl font-semibold">{c.valor}</p>
          </div>
        ))}
      </section>

      {filas.length ? (
        <div className="overflow-x-auto rounded border border-[var(--fo-border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--fo-surface-muted)] text-left">
              <tr>
                <th className="p-2">Estudiante</th>
                <th className="p-2">Estado</th>
                {conIa ? <th className="p-2">Propuesta</th> : null}
                <th className="p-2">Entregó</th>
                <th className="p-2 text-right">Nota</th>
                <th className="p-2">
                  <span className="sr-only">Corregir</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const e = estadoDe(f);
                const corregible = f.entrega && f.entrega.estado !== "BORRADOR";
                return (
                  <tr key={f.estudiante.id} className="border-t border-[var(--fo-border)]">
                    <td className="p-2">{f.estudiante.nombre}</td>
                    <td className={`p-2 ${e.clase}`}>{e.texto}</td>
                    {conIa ? (
                      <td className={`p-2 ${f.ia?.estado === "ERROR" || (f.ia?.alertas ?? 0) > 0 ? "text-[var(--fo-warning)]" : "text-[var(--fo-muted)]"}`}>
                        {(f.entrega?.estado === "ENTREGADA" && textoEstadoIa(f.ia, f.entrega.estado, iaTp?.corregirConIa ?? false)) || "—"}
                      </td>
                    ) : null}
                    <td className="p-2">
                      {f.entrega?.entregadaAt ? fecha(f.entrega.entregadaAt) : "—"}
                      {f.entrega?.tarde ? <span className="ml-2 rounded bg-[var(--fo-warning-soft)] px-1.5 py-0.5 text-xs">tarde</span> : null}
                    </td>
                    <td className="p-2 text-right">{f.nota === null ? "—" : formatearNota(f.nota)}</td>
                    <td className="p-2 text-right">
                      {corregible ? (
                        <Link href={`${ruta}/entregas/${f.entrega!.id}`} className="fo-btn fo-btn-ghost text-sm">
                          {f.entrega!.estado === "ENTREGADA" ? "Corregir" : "Ver corrección"}
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">El curso todavía no tiene estudiantes.</div>
      )}

      {iaTp && iaTp.costoUsd > 0 ? (
        <p className="fo-helper text-xs">Costo estimado de la corrección automática en este TP: {textoCosto(iaTp.costoUsd)}.</p>
      ) : null}

      <details className="fo-card p-5">
        <summary className="cursor-pointer font-semibold">Consignas ({consignas.length})</summary>
        {tp.consignaGeneral ? <p className="mt-3 whitespace-pre-line text-sm">{tp.consignaGeneral}</p> : null}
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          {consignas.map((c) => (
            <li key={c.id}>
              <span className="whitespace-pre-line">{c.texto}</span> <span className="text-[var(--fo-muted)]">({c.peso} %)</span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
