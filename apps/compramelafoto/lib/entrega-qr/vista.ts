import "server-only";
import { cookies } from "next/headers";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createClientDownloadToken } from "@/lib/download-tokens";
import { resolveDownloadLinkDays } from "@/lib/digital-download/download-link-policy";
import { getAppConfig } from "@/lib/services/settingsService";
import { hashDeToken } from "@/lib/print-batches/codigos";
import { nombreDeLaCookie, tokenConFormatoValido } from "@/lib/print-batches/puerta-del-lab";
import { COOKIE_EQUIPO } from "@/lib/equipo/reglas";
import { dispositivoDelToken } from "@/lib/equipo/servicio";
import { resolverCodigo } from "./resolver";
import { enEscuelaDe, registrarEnEscuela } from "./servicio";
import {
  contextoDelSobreCon,
  vistaDelSobreCon,
  type ContextoDelSobre,
  type DepsDeVista,
  type DescargasDelCliente,
  type VistaDelSobre,
} from "./vista-nucleo";

export type { VistaDelSobre, ContextoDelSobre };
export { userIdParaElHistorial } from "./vista-nucleo";

/** Mismo texto para el pedido sin descargas vigentes (vencidas, álbum limpiado o sin token que renovar). */
async function descargasDelCliente(o: { orderId: number; albumId: number }): Promise<DescargasDelCliente> {
  const vencidas: DescargasDelCliente = { vencidas: true };
  const orden = await prisma.order.findUnique({
    where: { id: o.orderId },
    select: {
      status: true,
      album: { select: { deletedAt: true, cleanupStatus: true } },
    },
  });
  if (!orden || orden.status !== "PAID") return vencidas;
  const limpiado = orden.album?.cleanupStatus === "COMPLETED" || orden.album?.cleanupStatus === "COMPLETED_WITH_REFERENCES";
  if (!orden.album || orden.album.deletedAt != null || limpiado) return vencidas;

  // Los tokens del pedido completo (sin foto): el vigente se reutiliza; si hubo uno y venció no se renueva.
  const tokens = await prisma.orderDownloadToken.findMany({
    where: { orderId: o.orderId, type: "CLIENT_DIGITAL", photoId: null },
    orderBy: { expiresAt: "desc" },
    select: { token: true, expiresAt: true },
  });
  const vigente = tokens.find((t) => t.expiresAt > new Date());
  if (vigente) return { url: `/descargas/${vigente.token}` };
  if (tokens.length > 0) return vencidas;

  // Nunca se generó (el correo de compra no llegó a crearlo): se crea con la misma vigencia que el correo.
  const dias = resolveDownloadLinkDays(await getAppConfig());
  const token = await createClientDownloadToken({
    orderId: o.orderId,
    albumId: o.albumId,
    expiresAt: new Date(Date.now() + dias * 24 * 60 * 60 * 1000),
  });
  return { url: `/descargas/${token}` };
}

async function depsReales(): Promise<DepsDeVista> {
  const jar = await cookies();
  return {
    resolver: resolverCodigo,
    sesion: async () => {
      const a = await getAuthUser();
      return a ? { id: a.id, role: String(a.role), email: a.email ?? null, emailVerifiedAt: a.emailVerifiedAt ?? null, labId: a.labId } : null;
    },
    escuelasOrganizadas: async (userId, schoolId) => {
      const filas = await prisma.schoolOrganizer.findMany({
        where: { userId, schoolId, status: "ACTIVE" },
        select: { schoolId: true },
      });
      return filas.map((f) => f.schoolId);
    },
    cookieDelLoteValida: (p) => {
      const { batchId, tokenHash } = p.interno;
      if (batchId == null || !tokenHash) return false;
      const cookie = jar.get(nombreDeLaCookie(batchId))?.value;
      return tokenConFormatoValido(cookie) && hashDeToken(cookie) === tokenHash;
    },
    registrarEnEscuela,
    enEscuelaDe: async (tipo, id) => (await enEscuelaDe(tipo, [id])).get(id) ?? null,
    descargasDe: descargasDelCliente,
    equipoDeLaCookie: () => dispositivoDelToken(jar.get(COOKIE_EQUIPO)?.value),
  };
}

/** La vista del código para el que escanea. Con `abrir`, la escuela con sesión deja registrado que lo recibió. */
export async function vistaDelSobre(
  codigo: string,
  ctx: { abrir: boolean },
): Promise<VistaDelSobre | "INVALIDO" | "SIN_SECRETO"> {
  return vistaDelSobreCon(await depsReales(), codigo, ctx);
}

/** Pedido, actor y sesión del que escanea (para la acción y la foto). No toca nada. */
export async function contextoDelSobre(codigo: string): Promise<ContextoDelSobre | "INVALIDO" | "SIN_SECRETO"> {
  return contextoDelSobreCon(await depsReales(), codigo);
}
