import { prisma } from "@/lib/prisma";
import { parseGrantCookie } from "@/lib/hidden-album-audit";
import { isPrintGiftEnabled } from "./print-gift-config";
import {
  canLinkPrintGiftFace,
  isPrintGiftSelectionKey,
  orderQualifiesForPrintGift,
  parsePhotoIdList,
  pickGiftPhotoIdsFromGrant,
} from "./print-gift-rules";

/** Hasta cuántos días atrás se acepta la selfie del álbum oculto para el regalo. */
const GRANT_LOOKBACK_DAYS = 30;

export type BuyerHiddenIdentity = {
  /** Valor de la cookie `hidden_album_grant` (vence a los 30 min). */
  grantCookie: string | null;
  /** Cookie `hidden_album_guest_id` (dura un año) o null. */
  guestId: string | null;
  userId: number | null;
};

export type PrintGiftResult =
  | { applied: false; reason: "no_print" | "disabled" }
  | {
      applied: true;
      /** La selfie quedó atada al pedido: el cron suma las fotos (también las que se suban después). */
      faceLinked: boolean;
      /** Fotos sumadas ya mismo desde la selfie del álbum oculto. */
      grantPhotosAdded: number;
    };

/**
 * El permiso de selfie del álbum oculto de este comprador: primero el de la cookie vigente;
 * si ya venció, el último del mismo visitante (cuenta o guestId) en este álbum.
 */
export async function findBuyerHiddenGrant(
  albumId: number,
  buyer: BuyerHiddenIdentity,
  now: Date = new Date()
): Promise<{ id: string; allowedPhotoIds: unknown } | null> {
  const parsed = parseGrantCookie(buyer.grantCookie);
  if (parsed && parsed.albumId === albumId) {
    const grant = await prisma.hiddenAlbumGrant.findUnique({
      where: { id: parsed.grantId },
      select: { id: true, albumId: true, isRevoked: true, allowedPhotoIds: true },
    });
    if (grant && grant.albumId === albumId && !grant.isRevoked) {
      return { id: grant.id, allowedPhotoIds: grant.allowedPhotoIds };
    }
  }

  const who = [
    ...(buyer.userId != null ? [{ userId: buyer.userId }] : []),
    ...(buyer.guestId ? [{ guestId: buyer.guestId }] : []),
  ];
  if (who.length === 0) return null;
  const since = new Date(now.getTime() - GRANT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const latest = await prisma.hiddenAlbumGrant.findFirst({
    where: {
      albumId,
      isRevoked: false,
      createdAt: { gte: since },
      allowedCount: { gt: 0 },
      OR: who,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, allowedPhotoIds: true },
  });
  return latest ?? null;
}

/** Fotos del álbum (sin borrar) que tienen al menos una cara, de entre estas. */
async function photoIdsWithFaceInAlbum(albumId: number, photoIds: number[]): Promise<number[]> {
  if (photoIds.length === 0) return [];
  const rows = await prisma.faceDetection.findMany({
    where: { photoId: { in: photoIds }, photo: { albumId, isRemoved: false } },
    select: { photoId: true },
    distinct: ["photoId"],
  });
  return rows.map((r) => r.photoId);
}

/**
 * Aplica el regalo «todas las fotos donde aparece» a un pedido recién creado (o reutilizado).
 * - Ata al pedido la selfie que subió en la pantalla de compra (`faceKey`): cuando el pedido
 *   quede pagado, el cron de packs que se van sumando busca todas sus fotos y las suma.
 * - Si vio el álbum oculto con su selfie, suma ya mismo las fotos donde lo reconocimos.
 * No cambia el monto del pedido. Idempotente: se puede llamar de nuevo con el mismo pedido.
 */
export async function applyPrintGiftToOrder(params: {
  orderId: number;
  albumId: number;
  items: ReadonlyArray<{ productType: string; quantity?: number | null; photoId?: number | null }>;
  faceKey?: unknown;
  buyer: BuyerHiddenIdentity;
  now?: Date;
}): Promise<PrintGiftResult> {
  if (!orderQualifiesForPrintGift({ ruleEnabled: true, items: params.items })) {
    return { applied: false, reason: "no_print" };
  }
  if (!(await isPrintGiftEnabled(params.albumId))) {
    return { applied: false, reason: "disabled" };
  }

  // 1) La selfie: si el pedido ya tiene una (p. ej. de un pack que se va sumando), alcanza.
  let faceLinked = false;
  const existing = await prisma.growingPackFace.findUnique({
    where: { orderId: params.orderId },
    select: { id: true },
  });
  if (existing) {
    faceLinked = true;
  } else if (isPrintGiftSelectionKey(params.faceKey)) {
    const face = await prisma.growingPackFace.findUnique({
      where: { selectionSessionId: params.faceKey },
      select: {
        id: true,
        albumId: true,
        albumPackId: true,
        faceId: true,
        biometricDeletedAt: true,
        orderId: true,
        order: { select: { status: true } },
      },
    });
    if (
      face &&
      canLinkPrintGiftFace({
        face: { ...face, orderStatus: face.order?.status ?? null },
        albumId: params.albumId,
        orderId: params.orderId,
      })
    ) {
      if (face.orderId !== params.orderId) {
        await prisma.growingPackFace.update({
          where: { id: face.id },
          data: { orderId: params.orderId, lastSyncedAt: null },
        });
      }
      faceLinked = true;
    }
  }

  // 2) Las fotos donde ya lo reconocimos con la selfie del álbum oculto.
  let grantPhotosAdded = 0;
  const grant = await findBuyerHiddenGrant(params.albumId, params.buyer, params.now);
  if (grant) {
    const [withFace, alreadyAdded] = await Promise.all([
      photoIdsWithFaceInAlbum(params.albumId, parsePhotoIdList(grant.allowedPhotoIds)),
      prisma.orderAddedPhoto.findMany({
        where: { orderId: params.orderId },
        select: { photoId: true },
      }),
    ]);
    const inOrder = new Set<number>([
      ...params.items
        .filter((it) => it.productType === "DIGITAL")
        .map((it) => Number(it.photoId))
        .filter((id) => Number.isInteger(id) && id > 0),
      ...alreadyAdded.map((a) => a.photoId),
    ]);
    const toAdd = pickGiftPhotoIdsFromGrant({
      allowedPhotoIds: grant.allowedPhotoIds,
      photoIdsWithFace: withFace,
      alreadyInOrder: inOrder,
    });
    if (toAdd.length > 0) {
      const now = params.now ?? new Date();
      const created = await prisma.orderAddedPhoto.createMany({
        // `notifiedAt`: llegan con la compra, no son «fotos nuevas» para avisar por mail.
        data: toAdd.map((photoId) => ({ orderId: params.orderId, photoId, notifiedAt: now })),
        skipDuplicates: true,
      });
      grantPhotosAdded = created.count;
    }
  }

  return { applied: true, faceLinked, grantPhotosAdded };
}

