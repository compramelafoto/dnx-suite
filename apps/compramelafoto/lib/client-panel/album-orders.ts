/**
 * Pedidos de álbumes (compras y canjes de preventa) tal como los ve la familia en su cuenta.
 *
 * «Mis pedidos» sólo leía `PrintOrder`: los pedidos de álbum (`Order`) no aparecían, y los canjes
 * de preventa nunca. Además las digitales de regalo (`OrderAddedPhoto`) no son líneas del pedido,
 * así que el panel decía que no había nada para descargar.
 *
 * Reglas puras, sin base de datos, para poder probarlas.
 */
import { computeDownloadAvailability } from "@/lib/digital-download/download-link-policy";
import { isDownloadCenterRolloutActive } from "@/lib/digital-download/download-center-rollout";
import { mergeOrderDigitalPhotoIds } from "@/lib/digital-download/order-digital-photo-ids";
import { PRINT_GIFT_PACK_MARKER } from "@/lib/album-packs/print-gift/print-gift-rules";

export type ClientDownloadAvailability = "available" | "expiring_soon" | "expired";

export type AlbumOrderForPanel = {
  id: number;
  origin: string;
  status: string;
  createdAt: Date;
  totalCents: number;
  albumId: number;
  items: Array<{ photoId: number | null; productType: string | null; quantity: number }>;
  /** Fotos sumadas después de pagar, sin las que el cliente sacó. */
  addedPhotos: Array<{ photoId: number }>;
  growingPackFace: { albumPackId: string } | null;
  album: {
    title: string;
    publicSlug: string | null;
    deletedAt: Date | null;
    user: { name: string | null; email: string | null };
  };
};

export type ClientAlbumOrderRow = {
  orderId: number;
  orderCreatedAt: string;
  isRedemption: boolean;
  albumId: number;
  albumTitle: string;
  photographerName: string | null;
  totalArs: number;
  /** Copias impresas y productos, contando cantidades. */
  printCount: number;
  digitalCount: number;
  /** Las digitales vienen (todas o en parte) de regalo o de un pack que va sumando fotos. */
  hasAddedDigital: boolean;
  /** Ya subieron la selfie del regalo y todavía no se sumó ninguna foto. */
  searchingGift: boolean;
  /** Fotos elegidas para imprimir, sin repetir. */
  chosenPhotoIds: number[];
  download: {
    status: ClientDownloadAvailability;
    expiresAt: string;
    expiresAtLabel: string;
    daysRemaining: number;
    downloadCenter: boolean;
  } | null;
};

function isDigital(productType: string | null): boolean {
  return !productType || productType === "DIGITAL";
}

/** Los pedidos con fotos sumadas se ven siempre en la página de fotos, igual que en el correo. */
export function usesDownloadCenter(order: { createdAt: Date; hasAddedPhotos: boolean }): boolean {
  return order.hasAddedPhotos || isDownloadCenterRolloutActive(order.createdAt);
}

/** Pedidos de álbum que ya figuran por su espejo de impresión (`ALBUM_ORDER:<id>`). */
export function mirroredAlbumOrderIds(
  printOrders: ReadonlyArray<{ tags?: ReadonlyArray<string> | null }>
): Set<number> {
  const ids = new Set<number>();
  for (const order of printOrders) {
    for (const tag of order.tags ?? []) {
      const match = /^ALBUM_ORDER:(\d+)$/.exec(String(tag));
      if (match) ids.add(Number(match[1]));
    }
  }
  return ids;
}

/** Sólo pedidos pagados. Los packs de preventa van aparte: ver `buildClientPreventaPackRows`. */
export function buildClientAlbumOrderRows(
  orders: ReadonlyArray<AlbumOrderForPanel>,
  opts: { expiresAtByOrderId: ReadonlyMap<number, Date>; downloadDays: number }
): ClientAlbumOrderRow[] {
  return orders
    .filter((o) => o.status === "PAID" && o.origin !== "PREVENTA_PACK")
    .map((o) => {
      const printItems = o.items.filter((i) => !isDigital(i.productType));
      const digitalCount = mergeOrderDigitalPhotoIds(
        o.items.filter((i) => isDigital(i.productType)).map((i) => i.photoId),
        o.addedPhotos.map((p) => p.photoId)
      ).length;
      const hasAddedDigital = o.addedPhotos.length > 0;

      let download: ClientAlbumOrderRow["download"] = null;
      if (digitalCount > 0) {
        const expiresAt =
          opts.expiresAtByOrderId.get(o.id) ??
          new Date(o.createdAt.getTime() + opts.downloadDays * 24 * 60 * 60 * 1000);
        const availability = computeDownloadAvailability(expiresAt);
        const deleted = Boolean(o.album.deletedAt);
        download = {
          status: deleted ? "expired" : availability.status,
          daysRemaining: deleted ? 0 : availability.daysRemaining,
          expiresAt: availability.expiresAtIso,
          expiresAtLabel: availability.expiresAtLabel,
          downloadCenter: usesDownloadCenter({
            createdAt: o.createdAt,
            hasAddedPhotos: hasAddedDigital,
          }),
        };
      }

      return {
        orderId: o.id,
        orderCreatedAt: o.createdAt.toISOString(),
        isRedemption: o.origin === "PACK_REDEMPTION",
        albumId: o.albumId,
        albumTitle: o.album.title,
        photographerName: o.album.user.name?.trim() || o.album.user.email?.trim() || null,
        // totalCents en CLF guarda pesos, no centavos.
        totalArs: o.totalCents,
        printCount: printItems.reduce((sum, i) => sum + Math.max(1, i.quantity), 0),
        digitalCount,
        hasAddedDigital,
        searchingGift:
          !hasAddedDigital && o.growingPackFace?.albumPackId === PRINT_GIFT_PACK_MARKER,
        chosenPhotoIds: mergeOrderDigitalPhotoIds(printItems.map((i) => i.photoId), []),
        download,
      };
    });
}
