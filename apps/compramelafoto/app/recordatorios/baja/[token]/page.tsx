import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { darDeBaja, datosDeBaja } from "@/lib/claude-reminders/servicio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "No recibir más recordatorios ni avisos | ComprameLaFoto", robots: { index: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ listo?: string }> };

async function confirmar(formData: FormData): Promise<void> {
  "use server";
  const token = String(formData.get("token") ?? "").trim();
  if (token) await darDeBaja(prisma, token);
  redirect(`/recordatorios/baja/${encodeURIComponent(token)}?listo=1`);
}

/**
 * Baja de los recordatorios de pedidos. Pide confirmar con un botón: así los programas que
 * revisan los enlaces de los correos no dan de baja a nadie sin querer.
 */
export default async function BajaRecordatoriosPage({ params, searchParams }: Props) {
  const { token } = await params;
  const { listo } = await searchParams;
  const correo = await datosDeBaja(prisma, token);

  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-semibold text-[#1a1a1a]">Recordatorios y avisos de fotógrafos</h1>
      {!correo ? (
        <p className="mt-4 text-sm text-[#5a5a5a]">Este enlace no es válido.</p>
      ) : listo ? (
        <p className="mt-4 text-sm text-[#5a5a5a]">
          Listo. No vas a recibir más recordatorios de pedidos sin pagar ni avisos especiales de fotógrafos en {correo}.
        </p>
      ) : (
        <form action={confirmar} className="mt-4 space-y-4">
          <input type="hidden" name="token" value={token} />
          <p className="text-sm text-[#5a5a5a]">
            ¿Querés dejar de recibir recordatorios de pedidos sin pagar y avisos especiales de fotógrafos en {correo}? Vas a
            seguir recibiendo los correos de tus compras.
          </p>
          <button
            type="submit"
            className="rounded-md bg-[#1a1a1a] px-4 py-2 text-sm font-semibold text-white hover:bg-black"
          >
            No quiero recibir más
          </button>
        </form>
      )}
    </div>
  );
}
