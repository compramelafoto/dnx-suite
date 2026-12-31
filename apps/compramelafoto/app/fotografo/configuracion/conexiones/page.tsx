import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { prisma, Role } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { connectionLabel, formatDiaAR, formatHaceCuanto } from "@/lib/mcp-tools/format";
import { desconectarConexion } from "./actions";
import { CONEXIONES_PATH } from "./paths";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conexiones | ComprameLaFoto", robots: { index: false } };

export default async function ConexionesPage() {
  if (!isMcpEnabled()) notFound();

  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) redirect(`/login?next=${CONEXIONES_PATH}`);

  const ahora = new Date();
  const service = createOAuthService(createPrismaOAuthStore(prisma), () => ahora);
  const conexiones = await service.listConnections(user.id);

  return (
    <div className="mx-auto max-w-2xl space-y-8 px-4 py-8 md:px-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#c27b3d]">Configuración</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#1a1a1a]">Conexiones</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5a5a5a]">
          Acá ves las aplicaciones conectadas a tu cuenta de ComprameLaFoto. Pueden consultar tus álbumes y pedidos y,
          si al conectarlas lo permitiste, crear y cambiar álbumes; antes de cada cambio te piden confirmación. Nunca les
          escriben a tus clientes: los recordatorios que preparan quedan como borrador en{" "}
          <Link href="/fotografo/recordatorios" className="text-[#c27b3d] hover:underline">
            Recordatorios
          </Link>{" "}
          hasta que vos los envíes. Si desconectás una, tendrás que volver a autorizarla desde Claude para usarla de nuevo.
        </p>
      </div>

      {conexiones.length === 0 ? (
        <p className="rounded-lg border border-[#111827]/10 bg-white p-4 text-sm text-[#5a5a5a]">
          No tenés ninguna conexión. Podés conectar ComprameLaFoto desde Claude.
        </p>
      ) : (
        <ul className="space-y-3">
          {conexiones.map((c) => (
            <li
              key={c.tokenId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#111827]/10 bg-white p-4"
            >
              <p className="text-sm text-[#1a1a1a]">
                <span className="font-medium">{connectionLabel(c.clientName)}</span>
                {" · "}conectado el {formatDiaAR(c.createdAt)}
                {" · "}último uso {formatHaceCuanto(c.lastUsedAt, ahora)}
              </p>
              <form action={desconectarConexion}>
                <input type="hidden" name="tokenId" value={c.tokenId} />
                <button
                  type="submit"
                  className="rounded-md border border-[#1a1a1a] px-3 py-1.5 text-sm font-medium text-[#1a1a1a] hover:bg-[#f3f4f6]"
                >
                  Desconectar
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <p className="text-sm">
        <Link href="/fotografo/configuracion" className="text-[#c27b3d] hover:underline">
          Volver a Configuración
        </Link>
      </p>
    </div>
  );
}
