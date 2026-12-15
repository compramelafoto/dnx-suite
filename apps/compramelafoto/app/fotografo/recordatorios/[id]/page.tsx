import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { prisma, Role } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { borradorDe, destinatarios, RECORDATORIOS_PATH } from "@/lib/claude-reminders/servicio";
import { MAX_CARACTERES, MAX_ENVIOS_POR_DIA, vencido } from "@/lib/claude-reminders/reglas";
import { formatDiaAR, formatPesos } from "@/lib/mcp-tools/format";
import { descartarRecordatorio, enviarRecordatorio } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Recordatorio | ComprameLaFoto", robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

function numero(v: string | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export default async function RecordatorioPage({ params, searchParams }: Props) {
  if (!isMcpEnabled()) notFound();
  const { id } = await params;
  const sp = await searchParams;
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) redirect(`/login?next=${RECORDATORIOS_PATH}/${id}`);

  const b = await borradorDe(prisma, user.id, id);
  if (!b) notFound();
  const ahora = new Date();
  const lista = await destinatarios(prisma, b.orderIds, user.allowUnpaidOrderClientData === true);
  const editable = b.status === "PENDING" && !vencido(b, ahora);
  const enviados = numero(sp.enviados);
  const omitidos = numero(sp.omitidos);
  const sinCupo = numero(sp.sinCupo);
  const fallidos = numero(sp.fallidos);

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8 md:px-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#c27b3d]">Recordatorio preparado por Claude</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#1a1a1a]">
          {b.orderIds.length === 1 ? "1 pedido sin pagar" : `${b.orderIds.length} pedidos sin pagar`}
        </h1>
        <p className="mt-2 text-sm text-[#5a5a5a]">
          Preparado el {formatDiaAR(b.createdAt)}
          {editable ? ` · vence el ${formatDiaAR(b.expiresAt)}` : ""}
        </p>
      </div>

      {sp.error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{sp.error}</p>
      ) : null}
      {b.status === "SENT" && sp.enviados !== undefined ? (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
          <p className="font-medium">
            {enviados === 1 ? "Se envió 1 recordatorio." : `Se enviaron ${enviados} recordatorios.`}
          </p>
          {omitidos > 0 ? (
            <p className="mt-1">
              {omitidos === 1 ? "1 pedido se omitió" : `${omitidos} pedidos se omitieron`} porque ya no
              correspondía (se pagó, ya recibió un recordatorio o pidió no recibir más).
            </p>
          ) : null}
          {sinCupo > 0 ? (
            <p className="mt-1">
              {sinCupo === 1 ? "1 quedó sin enviar" : `${sinCupo} quedaron sin enviar`}: el tope es de {MAX_ENVIOS_POR_DIA} recordatorios
              por día.
            </p>
          ) : null}
          {fallidos > 0 ? <p className="mt-1">{fallidos} no se pudieron enviar. Probá más tarde con un borrador nuevo.</p> : null}
        </div>
      ) : null}

      <section className="rounded-lg border border-[#111827]/10 bg-white p-4">
        <h2 className="text-sm font-semibold text-[#1a1a1a]">A quiénes</h2>
        <ul className="mt-2 divide-y divide-[#111827]/5 text-sm text-[#1a1a1a]">
          {lista.map((d) => (
            <li key={d.id} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>
                {d.etiqueta} <span className="text-[#5a5a5a]">· {d.album}</span>
              </span>
              <span className="text-[#5a5a5a]">{formatPesos(d.totalCents)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-[#5a5a5a]">
          Al enviar, ComprameLaFoto vuelve a revisar cada pedido: si ya se pagó, si la persona ya recibió un recordatorio
          tuyo o pidió no recibir más, no se le envía.
        </p>
      </section>

      {editable ? (
        <form action={enviarRecordatorio} className="space-y-4">
          <input type="hidden" name="id" value={b.id} />
          <label className="block">
            <span className="text-sm font-semibold text-[#1a1a1a]">Mensaje</span>
            <textarea
              name="mensaje"
              defaultValue={b.message}
              maxLength={MAX_CARACTERES}
              rows={6}
              className="mt-2 w-full rounded-md border border-[#111827]/20 p-3 text-sm text-[#1a1a1a] focus:border-[#c27b3d] focus:outline-none"
            />
          </label>
          <p className="text-xs text-[#5a5a5a]">
            ComprameLaFoto agrega el saludo con el nombre, el botón «Terminar mi compra» y el enlace para no recibir más
            recordatorios. Los enlaces que escribas en el mensaje se quitan. Si la persona responde, la respuesta te llega
            a tu correo.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              className="rounded-md bg-[#c27b3d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#a9682f]"
            >
              Enviar
            </button>
            <button
              type="submit"
              formAction={descartarRecordatorio}
              className="rounded-md border border-[#1a1a1a] px-4 py-2 text-sm font-medium text-[#1a1a1a] hover:bg-[#f3f4f6]"
            >
              Descartar
            </button>
          </div>
        </form>
      ) : (
        <section className="rounded-lg border border-[#111827]/10 bg-[#fafafa] p-4">
          <h2 className="text-sm font-semibold text-[#1a1a1a]">Mensaje</h2>
          <p className="mt-2 whitespace-pre-line text-sm text-[#1a1a1a]">{b.message}</p>
          <p className="mt-3 text-xs text-[#5a5a5a]">
            {b.status === "SENT"
              ? `Enviado el ${b.sentAt ? formatDiaAR(b.sentAt) : ""}.`
              : b.status === "DISCARDED"
                ? "Lo descartaste: no se envió."
                : "Este borrador venció sin enviarse. Pedile a Claude uno nuevo."}
          </p>
        </section>
      )}

      <p className="text-sm">
        <Link href={RECORDATORIOS_PATH} className="text-[#c27b3d] hover:underline">
          Volver a Recordatorios
        </Link>
      </p>
    </div>
  );
}
