/** Reglas puras de la limpieza de álbumes vencidos: qué se puede borrar y qué no. */

/** Carpetas donde sólo hay archivos subidos o generados para imprimir. */
const PRINT_ONLY_PREFIXES = ["print-uploads/", "print-orders/", "prints/"];

/**
 * Un pedido de impresión puede apuntar al ORIGINAL de una foto (`albums/…` o `photo:ID`).
 * Ese archivo es del álbum y vence con él: la limpieza de impresiones de los 15 días no lo
 * toca. El 2026-12-22 había 115 originales de álbumes vigentes en esa situación.
 */
export function isPrintOnlyFileKey(key: string): boolean {
  return PRINT_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Todas las formas en que un pedido de impresión puede nombrar estas fotos. */
export function printOrderFileKeysForPhotos(
  photos: ReadonlyArray<{ id: number; originalKey: string }>
): string[] {
  return photos.flatMap((p) =>
    p.originalKey.startsWith("purged/") ? [`photo:${p.id}`] : [`photo:${p.id}`, p.originalKey]
  );
}

/**
 * Álbumes vencidos que por el título parecen escolares (actos, promesas a la bandera,
 * egresados) pero no están marcados como tales. Revisados a mano el 2026-12-22: no se purgan
 * hasta que se decida. Para liberar uno, sacarlo de la lista.
 */
export const LOOKS_LIKE_SCHOOL_ALBUM_IDS: readonly number[] = [
  104, 128, 129, 130, 446, 458, 513, 514, 526, 534, 538, 540, 541, 544, 548, 608, 692, 711,
  765, 852, 858, 878, 954, 955, 1001, 1052, 1124, 1205, 1211, 1228, 1241, 1250, 1276, 1288, 1290,
];

/** Una venta paga o una reactivación dentro de este plazo indica que el álbum sigue vendiendo. */
const STILL_SELLING_DAYS = 45;

/**
 * Álbumes cuyos archivos se pueden purgar: ni escolares, ni excluidos a mano, ni los que
 * todavía están vendiendo.
 *
 * El tipo vacío se pide aparte porque en la base `NULL <> 'SCHOOL'` no es verdadero: sin
 * eso quedarían afuera casi todos los álbumes, que no tienen tipo.
 */
export function purgeableAlbumWhere(excludedAlbumIds: readonly number[], now: Date) {
  const sellingSince = new Date(now.getTime() - STILL_SELLING_DAYS * 86_400_000);
  return {
    mode: { not: "SCHOOL" as const },
    schoolId: null,
    expiresAt: { lte: now },
    orders: { none: { status: "PAID" as const, createdAt: { gte: sellingSince } } },
    AND: [
      { OR: [{ type: null }, { type: { not: "SCHOOL" as const } }] },
      { OR: [{ reactivatedAt: null }, { reactivatedAt: { lt: sellingSince } }] },
    ],
    ...(excludedAlbumIds.length > 0 ? { id: { notIn: [...excludedAlbumIds] } } : {}),
  };
}

/**
 * Caras que ya no están en Amazon: las que confirmó borradas y las que dice no tener.
 * Sin contar estas últimas, una cara ya borrada quedaría pendiente para siempre.
 */
export function facesConfirmedGone(response: {
  DeletedFaces?: string[];
  UnsuccessfulFaceDeletions?: Array<{ FaceId?: string; Reasons?: string[] }>;
}): string[] {
  const missing = (response.UnsuccessfulFaceDeletions ?? []).flatMap((f) =>
    f.FaceId && f.Reasons?.includes("FACE_NOT_FOUND") ? [f.FaceId] : []
  );
  return [...(response.DeletedFaces ?? []), ...missing];
}

/**
 * Caras pedidas que Amazon no dio por borradas ni por inexistentes. El 2026-12-22 no
 * confirmó miles que ya no estaban en la colección: hay que preguntarle si existen.
 */
export function facesToDoubleCheck(
  requested: readonly string[],
  response: Parameters<typeof facesConfirmedGone>[0]
): string[] {
  const gone = new Set(facesConfirmedGone(response));
  return requested.filter((id) => !gone.has(id));
}
