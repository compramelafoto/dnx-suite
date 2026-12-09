import "server-only";
import { prisma, type Prisma } from "@repo/db";

/**
 * Sacar historias de la cola sin dejar una solicitud de publicación suelta: la historia pasa a
 * SACADA y su `DnxSocialPublishRequest` a CANCELLED en la misma transacción. Lo usan «Sacar» del
 * panel, la caja de la galería al apagar las historias y la publicación/preparación cuando
 * encuentran la galería apagada, archivada o despublicada.
 * Nunca toca lo que se está publicando o ya salió (PUBLISHING / PUBLISHED).
 */

export type ClienteDb = typeof prisma | Prisma.TransactionClient;

export const PENDIENTES = ["PREPARANDO", "PROGRAMADA"];

/** ¿La galería sigue en condiciones de tener historias? (encendidas, publicada y sin archivar). */
export function galeriaConHistorias(g: { historiasActivas: boolean; status: string; archivedAt: Date | null } | null | undefined): boolean {
  return !!g && g.historiasActivas === true && g.status === "PUBLICADA" && !g.archivedAt;
}

export const MENSAJE_GALERIA_APAGADA = "La galería tiene las historias apagadas, está archivada o ya no está publicada.";

/**
 * Cancela la solicitud de publicación si todavía no salió. Con `liberarClave` además le cambia la
 * clave de idempotencia, así la preparación puede crear una solicitud nueva para la misma historia.
 * false = se está publicando (o ya salió): no se toca. `db` puede ser una transacción.
 */
export async function cancelarSolicitud(
  db: ClienteDb,
  historiaId: string,
  solicitudId: string | null,
  liberarClave: boolean,
): Promise<boolean> {
  if (!solicitudId) return true;
  const clave = `fotoffice:historia:${historiaId}:rehecha:${Date.now()}`;
  const { count } = await db.dnxSocialPublishRequest.updateMany({
    where: { id: solicitudId, status: { in: ["SCHEDULED", "FAILED"] } },
    data: { status: "CANCELLED", ...(liberarClave ? { idempotencyKey: clave } : {}) },
  });
  if (count === 1) return true;
  const s = await db.dnxSocialPublishRequest.findUnique({ where: { id: solicitudId }, select: { status: true } });
  if (!s) return true;
  if (s.status === "CANCELLED" && liberarClave) {
    await db.dnxSocialPublishRequest.updateMany({ where: { id: solicitudId, status: "CANCELLED" }, data: { idempotencyKey: clave } });
  }
  return s.status === "CANCELLED";
}

export type ResultadoSacar = "SACADA" | "PUBLICANDO" | "NO_PENDIENTE";

/** La historia dejó de estar pendiente entre medio: se deshace la cancelación. */
class YaNoPendiente extends Error {}

/**
 * Dentro de una transacción: cancela la solicitud y deja la historia SACADA. Si la historia ya no
 * está pendiente tira `YaNoPendiente` para que la transacción deshaga la cancelación.
 */
async function sacarEn(
  tx: ClienteDb,
  h: { id: string; publishRequestId: string | null },
  error: string,
  donde: Prisma.FotofficeHistoriaWhereInput,
): Promise<"SACADA" | "PUBLICANDO"> {
  if (!(await cancelarSolicitud(tx, h.id, h.publishRequestId, false))) return "PUBLICANDO";
  const { count } = await tx.fotofficeHistoria.updateMany({
    where: { ...donde, id: h.id, estado: { in: PENDIENTES } },
    data: { estado: "SACADA", error },
  });
  if (count !== 1) throw new YaNoPendiente();
  return "SACADA";
}

/** Saca una historia pendiente (historia SACADA + solicitud CANCELLED, juntas). */
export async function sacarPendiente(
  h: { id: string; publishRequestId: string | null },
  error: string,
  donde: Prisma.FotofficeHistoriaWhereInput = {},
): Promise<ResultadoSacar> {
  try {
    return await prisma.$transaction((tx) => sacarEn(tx, h, error, donde));
  } catch (e) {
    if (e instanceof YaNoPendiente) return "NO_PENDIENTE";
    throw e;
  }
}

/**
 * Saca todas las historias pendientes de una galería (al apagar sus historias), en una sola
 * transacción. Las que se están publicando quedan como están. Devuelve cuántas sacó.
 */
export async function sacarPendientesDeGaleria(db: ClienteDb, galeriaId: string, error: string): Promise<number> {
  const pendientes = await db.fotofficeHistoria.findMany({
    where: { galeriaId, estado: { in: PENDIENTES } },
    select: { id: true, publishRequestId: true },
  });
  let sacadas = 0;
  for (const h of pendientes) {
    if ((await sacarEn(db, h, error, { galeriaId })) === "SACADA") sacadas++;
  }
  return sacadas;
}

/**
 * Borra las dedicatorias pendientes de una galería (cambió la fecha del festejo, el tipo o el
 * aviso «revisar») y cancela sus solicitudes. La preparación de la mañana las vuelve a crear con
 * los datos nuevos. Las que se están publicando quedan como están. Devuelve cuántas borró.
 */
export async function borrarDedicatoriasPendientes(db: ClienteDb, galeriaId: string): Promise<number> {
  const pendientes = await db.fotofficeHistoria.findMany({
    where: { galeriaId, motivo: { in: ["ANIVERSARIO", "CUMPLE"] }, estado: { in: PENDIENTES } },
    select: { id: true, publishRequestId: true },
  });
  let borradas = 0;
  for (const h of pendientes) {
    if (!(await cancelarSolicitud(db, h.id, h.publishRequestId, false))) continue;
    const { count } = await db.fotofficeHistoria.deleteMany({ where: { id: h.id, estado: { in: PENDIENTES } } });
    borradas += count;
  }
  return borradas;
}
