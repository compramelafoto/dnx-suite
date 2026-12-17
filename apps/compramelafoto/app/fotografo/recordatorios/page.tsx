import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { prisma, Role } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { listarBorradores, RECORDATORIOS_PATH } from "@/lib/claude-reminders/servicio";
import { vencido } from "@/lib/claude-reminders/reglas";
import { formatDiaAR } from "@/lib/mcp-tools/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Recordatorios | ComprameLaFoto", robots: { index: false } };

function estado(b: { status: string; expiresAt: Date; sentAt: Date | null }, ahora: Date): { texto: string; clase: string } {
  if (b.status === "SENT") return { texto: `Enviado el ${b.sentAt ? formatDiaAR(b.sentAt) : ""}`, clase: "bg-green-50 text-green-800" };
  if (b.status === "DISCARDED") return { texto: "Descartado", clase: "bg-gray-100 text-gray-600" };
  if (vencido(b, ahora)) return { texto: "Vencido", clase: "bg-gray-100 text-gray-600" };
  return { texto: "Para revisar", clase: "bg-amber-50 text-amber-800" };
}

export default async function RecordatoriosPage() {
  if (!isMcpEnabled()) notFound();
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) redirect(`/login?next=${RECORDATORIOS_PATH}`);
  const ahora = new Date();
  const borradores = await listarBorradores(prisma, user.id);

  return (
    <div className="mx-auto max-w-2xl space-y-8 px-4 py-8 md:px-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#c27b3d]">Pedidos</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#1a1a1a]">Recordatorios y avisos preparados por Claude</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5a5a5a]">
          Cuando le pedís a Claude que les recuerde a quienes dejaron un pedido sin pagar, o que les avise algo a los
          interesados de un álbum, el mensaje queda acá como borrador. Nada se envía hasta que lo revisás y tocás «Enviar». Cada borrador vence a los 7 días.
        </p>
      </div>

      {borradores.length === 0 ? (
        <p className="rounded-lg border border-[#111827]/10 bg-white p-4 text-sm text-[#5a5a5a]">
          Todavía no hay borradores. Pedile a Claude, por ejemplo: «Preparame un recordatorio para los pedidos sin pagar
          del álbum de la colación».
        </p>
      ) : (
        <ul className="space-y-3">
          {borradores.map((b) => {
            const e = estado(b, ahora);
            return (
              <li key={b.id}>
                <Link
                  href={`${RECORDATORIOS_PATH}/${b.id}`}
                  className="block rounded-lg border border-[#111827]/10 bg-white p-4 hover:border-[#c27b3d]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[#1a1a1a]">
                      {b.kind === "INTERESADOS"
                        ? `Aviso a ${b.interestIds.length === 1 ? "1 interesado" : `${b.interestIds.length} interesados`}`
                        : b.orderIds.length === 1
                          ? "1 pedido"
                          : `${b.orderIds.length} pedidos`}{" "}
                      · preparado el {formatDiaAR(b.createdAt)}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${e.clase}`}>{e.texto}</span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-[#5a5a5a]">{b.message}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-sm">
        <Link href="/fotografo/pedidos" className="text-[#c27b3d] hover:underline">
          Ir a Pedidos
        </Link>
      </p>
    </div>
  );
}
