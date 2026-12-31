import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { ClipboardCheck, Lock, Pencil, Send, Unlock, Users } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Boton, claseBoton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Resumen } from "@/components/docente/resumen";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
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

/** Aviso ámbar del módulo docente: algo para tener en cuenta, no un error. */
const AVISO = "rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]";

function estadoDe(f: BandejaTp["filas"][number]): { texto: string; tono: "piedra" | "ambar" | "verde" } {
  if (!f.entrega) return { texto: "Sin entregar", tono: "piedra" };
  if (f.entrega.estado === "BORRADOR") {
    return f.nota !== null ? { texto: "Rehaciendo la entrega", tono: "ambar" } : { texto: "Empezó, sin enviar", tono: "piedra" };
  }
  if (f.entrega.estado === "ENTREGADA") return { texto: "Por corregir", tono: "ambar" };
  return { texto: "Aprobada", tono: "verde" };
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
    { leyenda: "Entregaron", valor: String(enviadas.length), tono: "verde" as const },
    { leyenda: "Faltan", valor: String(filas.length - enviadas.length), tono: "coral" as const },
    { leyenda: "Por corregir", valor: String(filas.filter((f) => f.entrega?.estado === "ENTREGADA").length), tono: "ambar" as const },
    { leyenda: "Aprobadas", valor: String(filas.filter((f) => f.entrega?.estado === "APROBADA").length), tono: "verde" as const },
    { leyenda: "Tarde", valor: String(enviadas.filter((f) => f.entrega?.tarde).length), tono: "coral" as const },
  ];
  const ruta = `/registro-docente/cursos/${id}/tp/${tp.id}`;
  const estadoTp = !publicado ? "Sin publicar: los estudiantes todavía no lo ven." : cerrado ? "Entregas cerradas." : "Publicado: recibe entregas.";

  return (
    <div className="space-y-6">
      <Link href={`/registro-docente/cursos/${id}`} className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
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
              <Boton type="submit" variante="primario" icono={Send}>
                Publicar
              </Boton>
            </form>
          ) : cerrado ? (
            <form action={reabrirTpAction}>
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <Boton type="submit" variante="secundario" icono={Unlock}>
                Reabrir entregas
              </Boton>
            </form>
          ) : (
            <form action={cerrarTpAction}>
              <input type="hidden" name="cursoId" value={id} />
              <input type="hidden" name="tpId" value={tp.id} />
              <Boton type="submit" variante="secundario" icono={Lock}>
                Cerrar entregas
              </Boton>
            </form>
          )}
          <Link href={`${ruta}/editar`} className={claseBoton("secundario")}>
            <Pencil aria-hidden className="size-4 shrink-0" />
            Editar consignas
          </Link>
        </div>
      ) : null}

      {publicado ? (
        <Tarjeta titulo="Enlace y QR" punto="celeste">
          {url && qr ? (
            <EnlaceTp url={url} qr={qr} titulo={tp.titulo} />
          ) : (
            <p className={AVISO}>El TP está publicado (código {tp.codigo}), pero falta configurar la dirección pública de la aplicación para armar el enlace y el QR.</p>
          )}
        </Tarjeta>
      ) : null}

      {fallas.map((n) => (
        <p key={n} className={AVISO}>
          Casi todos tuvieron mal la consigna {n}: revisá si la pregunta está bien escrita.
        </p>
      ))}

      <Resumen items={contadores} />

      {filas.length ? (
        <div className="overflow-x-auto rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)]">
          {/* En el celular se esconden «Propuesta» y «Entregó» (la marca «tarde» pasa a la columna Estado): sin desplazamiento horizontal. */}
          <table className="w-full text-[13px] text-[var(--doc-texto)]">
            <thead className="bg-[var(--doc-barra)] text-left text-xs text-[var(--doc-texto-2)]">
              <tr>
                <th className="p-2">Estudiante</th>
                <th className="p-2">Estado</th>
                {conIa ? <th className="hidden p-2 sm:table-cell">Propuesta</th> : null}
                <th className="hidden p-2 sm:table-cell">Entregó</th>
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
                  <tr key={f.estudiante.id} className="border-t border-[var(--doc-borde)]">
                    <td className="break-words p-2">{f.estudiante.nombre}</td>
                    <td className="p-2">
                      <Etiqueta tono={e.tono}>{e.texto}</Etiqueta>
                      {f.entrega?.tarde ? (
                        <Etiqueta tono="coral" className="ml-1 sm:hidden">
                          tarde
                        </Etiqueta>
                      ) : null}
                    </td>
                    {conIa ? (
                      <td className={`hidden p-2 sm:table-cell ${f.ia?.estado === "ERROR" || (f.ia?.alertas ?? 0) > 0 ? "text-[var(--doc-aviso)]" : "text-[var(--doc-texto-2)]"}`}>
                        {(f.entrega?.estado === "ENTREGADA" && textoEstadoIa(f.ia, f.entrega.estado, iaTp?.corregirConIa ?? false)) || "—"}
                      </td>
                    ) : null}
                    <td className="hidden p-2 sm:table-cell">
                      {f.entrega?.entregadaAt ? fecha(f.entrega.entregadaAt) : "—"}
                      {f.entrega?.tarde ? (
                        <Etiqueta tono="coral" className="ml-2">
                          tarde
                        </Etiqueta>
                      ) : null}
                    </td>
                    <td className="p-2 text-right">{f.nota === null ? "—" : formatearNota(f.nota)}</td>
                    <td className="p-2 text-right">
                      {corregible ? (
                        <Link
                          href={`${ruta}/entregas/${f.entrega!.id}`}
                          title={f.entrega!.estado === "ENTREGADA" ? "Corregir" : "Ver corrección"}
                          className={claseBoton("secundario", "min-w-10 whitespace-nowrap px-2.5 sm:px-3.5")}
                        >
                          <ClipboardCheck aria-hidden className="size-4 shrink-0" />
                          {/* En el celular sólo el ícono (el texto queda para el lector de pantalla). */}
                          <span className="sr-only sm:not-sr-only">{f.entrega!.estado === "ENTREGADA" ? "Corregir" : "Ver corrección"}</span>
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
        <Vacio icono={Users} titulo="El curso todavía no tiene estudiantes." texto="Cuando cargues el padrón, acá vas a ver quién entregó." />
      )}

      {iaTp && iaTp.costoUsd > 0 ? (
        <p className="text-xs text-[var(--doc-texto-2)]">Costo estimado de la corrección automática en este TP: {textoCosto(iaTp.costoUsd)}.</p>
      ) : null}

      <details className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4 text-[var(--doc-texto)]">
        <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-[14.5px] font-bold sm:min-h-0">
          <span aria-hidden className="size-2.5 shrink-0 rounded-[4px] bg-[var(--doc-peligro-acento)]" />
          Consignas ({consignas.length})
        </summary>
        {tp.consignaGeneral ? <p className="mt-3 whitespace-pre-line text-[13px]">{tp.consignaGeneral}</p> : null}
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px]">
          {consignas.map((c) => (
            <li key={c.id}>
              <span className="whitespace-pre-line">{c.texto}</span> <span className="text-[var(--doc-texto-2)]">({c.peso} %)</span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
