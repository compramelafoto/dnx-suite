/**
 * Arma los ítems del checkout (`POST /api/a/[id]/quote` y `/orders`) a partir de lo que la
 * familia eligió en la página de canje.
 *
 * Las fotos del combo van primero: `applyPrepaidPrintCredit` cubre las impresas en el
 * orden en que llegan, así que poner una extra adelante le regalaría la extra y le
 * cobraría una del combo.
 */

import { albumPhotoFileKey } from "@/lib/album-photo-ref";
import type { ComboPrintProduct } from "./combo-print-product";

export type CanjeExtraFormat = "impresa" | "digital";

export type CanjeSelection = {
  comboPhotoIds: number[];
  extras: Array<{ photoId: number; format: CanjeExtraFormat }>;
};

export type CanjeCheckoutItem = {
  fileKey: string;
  tipo: "impresa" | "digital";
  size: string;
  acabado?: string;
  finish?: string;
  quantity: number;
  productId?: number;
  productName?: string;
  includedWithPrint?: boolean;
};

function impresa(
  photoId: number,
  product: ComboPrintProduct,
  includeDigitalWithPrint: boolean,
  quantity = 1
): CanjeCheckoutItem[] {
  const fileKey = albumPhotoFileKey(photoId);
  const finish = (product.finish ?? "BRILLO").toUpperCase();
  const out: CanjeCheckoutItem[] = [];
  // Mismo orden que arma la galería (`expandAlbumCheckoutItemsWithPrintDigitalBundle`):
  // el digital incluido antes de su impresa.
  if (includeDigitalWithPrint) {
    out.push({ fileKey, tipo: "digital", size: "DIGITAL", quantity: 1, includedWithPrint: true });
  }
  out.push({
    fileKey,
    tipo: "impresa",
    size: product.size,
    acabado: finish,
    finish,
    quantity,
    productId: product.productId,
    productName: product.name,
  });
  return out;
}

/**
 * Tocar una foto en la grilla del combo: la suma, y si ya estaba suma otra copia igual (para sacar
 * una está la cruz). Con una sola foto en el combo no hay qué repetir: tocarla la saca.
 */
export function tocarFotoDelCombo(
  ids: number[],
  photoId: number,
  total: number
): { ids: number[]; resultado: "sumada" | "copia" | "sacada" | "lleno" } {
  const ya = ids.includes(photoId);
  if (ya && total <= 1) return { ids: ids.filter((x) => x !== photoId), resultado: "sacada" };
  if (ids.length >= total) return { ids, resultado: "lleno" };
  return { ids: [...ids, photoId], resultado: ya ? "copia" : "sumada" };
}

export function buildCanjeOrderItems(
  selection: CanjeSelection,
  product: ComboPrintProduct,
  includeDigitalWithPrint: boolean
): CanjeCheckoutItem[] {
  const items: CanjeCheckoutItem[] = [];
  // Copias iguales de una foto: una sola impresa con cantidad y su digital una sola vez.
  const copias = new Map<number, number>();
  for (const id of selection.comboPhotoIds) copias.set(id, (copias.get(id) ?? 0) + 1);
  for (const [id, cantidad] of copias) {
    items.push(...impresa(id, product, includeDigitalWithPrint, cantidad));
  }
  for (const extra of selection.extras) {
    if (extra.format === "impresa") {
      items.push(...impresa(extra.photoId, product, includeDigitalWithPrint));
    } else {
      items.push({
        fileKey: albumPhotoFileKey(extra.photoId),
        tipo: "digital",
        size: "DIGITAL",
        quantity: 1,
      });
    }
  }
  return items;
}
