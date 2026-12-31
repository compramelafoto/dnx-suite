/**
 * «Con cualquier impresa, todas las fotos donde aparece van de regalo».
 *
 * Si el álbum tiene la opción encendida (`AlbumPrintGiftRule`) y el pedido trae al menos una
 * foto impresa, el comprador recibe gratis, en digital, todas las fotos del álbum donde aparece
 * la persona de su selfie. Las fotos de regalo no son líneas del pedido: se suman como
 * `OrderAddedPhoto` (igual que el pack «Todas mis fotos» que se va sumando), así que no cambian
 * el monto, la comisión ni los informes de ventas.
 *
 * Reglas puras, sin base de datos, para poder probarlas.
 */

/** Valor de `GrowingPackFace.albumPackId` cuando la cara es la del regalo por impresa. */
export const PRINT_GIFT_PACK_MARKER = "print-gift";

const SELECTION_KEY_PREFIX = "print-gift:";

/** Llave con la que la pantalla de compra ata la selfie al pedido (`GrowingPackFace.selectionSessionId`). */
export function buildPrintGiftSelectionKey(randomId: string): string {
  return `${SELECTION_KEY_PREFIX}${randomId}`;
}

/** ¿Es una llave de selfie del regalo (y no la de un pack)? Evita que se cuele cualquier texto. */
export function isPrintGiftSelectionKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 80 &&
    /^print-gift:[0-9a-f-]{36}$/i.test(value)
  );
}

export function isPrintGiftFace(face: { albumPackId: string | null | undefined } | null | undefined): boolean {
  return face?.albumPackId === PRINT_GIFT_PACK_MARKER;
}

/** Da igual si compró 1 o 10 impresas: alcanza con una línea impresa con cantidad. */
export function orderHasPrint(
  items: ReadonlyArray<{ productType: string | null | undefined; quantity?: number | null }>
): boolean {
  return items.some(
    (it) => it.productType === "PRINT" && (it.quantity == null || Number(it.quantity) > 0)
  );
}

export function orderQualifiesForPrintGift(params: {
  ruleEnabled: boolean;
  items: ReadonlyArray<{ productType: string | null | undefined; quantity?: number | null }>;
}): boolean {
  return params.ruleEnabled && orderHasPrint(params.items);
}

/**
 * ¿Falta la selfie para que el pedido reciba sus fotos de regalo? Sin ella no hay cómo saber en
 * qué fotos aparece: la familia se quedaba sin digitales y sin enterarse. Se resuelve subiéndola,
 * habiéndose verificado con selfie en el álbum oculto, o eligiendo seguir sin el regalo.
 */
export function printGiftSelfiePending(params: {
  enabled: boolean;
  hasPrint: boolean;
  hasHiddenSelfie: boolean;
  selfieSaved: boolean;
  declined: boolean;
}): boolean {
  return (
    params.enabled &&
    params.hasPrint &&
    !params.hasHiddenSelfie &&
    !params.selfieSaved &&
    !params.declined
  );
}

export const PRINT_GIFT_SELFIE_PENDING_MESSAGE =
  "Falta la selfie para buscar las fotos de regalo. Subila y tocá «Guardar selfie», o marcá que preferís seguir sin ellas.";

/** `HiddenAlbumGrant.allowedPhotoIds` es JSON: sólo se quedan los ids enteros positivos. */
export function parsePhotoIdList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<number>();
  for (const raw of value) {
    const id = Number(raw);
    if (Number.isInteger(id) && id > 0) out.add(id);
  }
  return [...out];
}

/**
 * Fotos del permiso de selfie que van de regalo.
 * El permiso del álbum oculto incluye también las fotos sin ninguna cara (paisajes, salón):
 * ésas no son «donde aparece», así que sólo van las que tienen alguna cara detectada
 * (`photoIdsWithFace`, ya filtradas por el álbum). Nunca una que el pedido ya tiene.
 */
export function pickGiftPhotoIdsFromGrant(params: {
  allowedPhotoIds: unknown;
  photoIdsWithFace: Iterable<number>;
  alreadyInOrder: ReadonlySet<number>;
}): number[] {
  const withFace = new Set(params.photoIdsWithFace);
  return parsePhotoIdList(params.allowedPhotoIds)
    .filter((id) => withFace.has(id) && !params.alreadyInOrder.has(id))
    .sort((a, b) => a - b);
}

/**
 * ¿Se puede atar esta selfie (subida en la pantalla de compra) a este pedido?
 * - Tiene que ser del mismo álbum y del regalo, con la cara indexada y sin borrar.
 * - Si ya está atada a un pedido pagado no se mueve (es de otra compra).
 * - Si estaba atada a uno sin pagar (pago abandonado), pasa al pedido nuevo.
 */
export function canLinkPrintGiftFace(params: {
  face: {
    albumId: number;
    albumPackId: string;
    faceId: string | null;
    biometricDeletedAt: Date | null;
    orderId: number | null;
    orderStatus: string | null;
  };
  albumId: number;
  orderId: number;
}): boolean {
  const f = params.face;
  if (f.albumId !== params.albumId) return false;
  if (f.albumPackId !== PRINT_GIFT_PACK_MARKER) return false;
  if (!f.faceId || f.biometricDeletedAt) return false;
  if (f.orderId === params.orderId) return true;
  return f.orderId == null || f.orderStatus !== "PAID";
}
