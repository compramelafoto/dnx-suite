import { rejectionReason, type CartVideo, type RejectedVideo } from "@/lib/videos/video-cart";
import { formatMoney, majorToStored } from "./money";
import { computeIntlTotalsFromSubtotal, mpRequiresWholeUnits, roundToWholeUnits } from "./intl-order";

/**
 * Videos en un álbum internacional (piloto).
 *
 * `VideoAsset.priceCents` guarda el precio × 100 en la moneda del álbum: 250 MXN
 * son 25.000, igual que 25.000 ARS son 2.500.000. El pedido internacional, en
 * cambio, guarda montos en la unidad de `money.ts` (centavos, salvo CLP que va
 * en enteros). Toda la conversión pasa por acá.
 */

/** Del precio guardado del video al monto del pedido internacional, en la moneda del álbum. */
export function videoPriceToStored(priceCents: number, currency: string): number {
  if (!Number.isFinite(priceCents) || priceCents <= 0) return 0;
  const stored = majorToStored(priceCents / 100, currency);
  return mpRequiresWholeUnits(currency) ? roundToWholeUnits(stored, currency) : stored;
}

/** Lo que paga el cliente por un video (precio + 15 %), en la unidad guardada. 0 = sin precio. */
export function intlVideoClientPriceStored(priceCents: number, currency: string): number {
  const base = videoPriceToStored(priceCents, currency);
  if (base <= 0) return 0;
  return computeIntlTotalsFromSubtotal(base, currency).totalStored;
}

/** Precio para mostrarle al cliente, con la comisión incluida. */
export function intlVideoPublicPrice(
  video: { priceCents: number; sellEnabled: boolean },
  currency: string,
): { priceArs: number | null; priceLabel: string | null; purchasable: boolean } {
  if (!video.sellEnabled) return { priceArs: null, priceLabel: null, purchasable: false };
  const client = intlVideoClientPriceStored(video.priceCents, currency);
  if (client <= 0) return { priceArs: null, priceLabel: null, purchasable: false };
  // `priceArs` conserva el nombre del DTO, pero acá va en la moneda del álbum.
  return { priceArs: client, priceLabel: formatMoney(client, currency), purchasable: true };
}

export type IntlVideoItem = {
  videoId: number;
  videoTitle: string | null;
  /** Precio del fotógrafo, en la unidad guardada de la moneda. */
  priceStored: number;
};

export type IntlVideoCartQuote = {
  items: IntlVideoItem[];
  rejected: RejectedVideo[];
  /** Suma de los precios del fotógrafo. */
  subtotalStored: number;
};

/** Cotiza los videos de un carrito internacional. Las razones de rechazo son para el cliente. */
export function quoteIntlVideoCart(videos: CartVideo[], currency: string, now: Date = new Date()): IntlVideoCartQuote {
  const items: IntlVideoItem[] = [];
  const rejected: RejectedVideo[] = [];
  const vistos = new Set<number>();
  for (const video of videos) {
    if (vistos.has(video.id)) continue;
    vistos.add(video.id);
    const reason = rejectionReason(video, now);
    const priceStored = videoPriceToStored(video.priceCents, currency);
    if (reason || priceStored <= 0) {
      rejected.push({ videoId: video.id, reason: reason ?? "no tiene precio configurado" });
      continue;
    }
    items.push({ videoId: video.id, videoTitle: video.title, priceStored });
  }
  return { items, rejected, subtotalStored: items.reduce((a, i) => a + i.priceStored, 0) };
}

/** Comisión de cada video, sólo para mostrarla por línea (la que vale es la del pedido entero). */
export function intlVideoItemCommission(priceStored: number, currency: string): number {
  return computeIntlTotalsFromSubtotal(priceStored, currency).commissionStored;
}

/** Ids de videos de la URL de la compra internacional (`?videos=1,2`), sin repetidos. */
export function parseIntlCheckoutVideoIds(raw: string | null | undefined): number[] {
  const out: number[] = [];
  for (const part of (raw ?? "").split(",")) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}
