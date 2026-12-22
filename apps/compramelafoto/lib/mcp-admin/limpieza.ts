/**
 * Qué álbumes son escolares y cuándo se podrían borrar las fotos de uno, con las mismas reglas que
 * la limpieza automática (`lib/album-cleanup/`): `expiresAt` es sólo una de ellas.
 */
import type { Album, Prisma } from "@prisma/client";
import { computeAlbumPurgeAt, type AlbumRetentionFields } from "@/lib/album-cleanup/eligibility";
import { LOOKS_LIKE_SCHOOL_ALBUM_IDS, purgeableAlbumWhere } from "@/lib/album-cleanup/purge-rules";
import { isSchoolAlbum } from "../preventa-canjeable/preventa-mode";

/** Más amplio que `isSchoolAlbum`: hay álbumes escolares sin escuela vinculada. La limpieza no borra ninguno de éstos. */
export function esEscolar(a: Pick<Album, "id" | "schoolId" | "mode" | "type">): boolean {
  return isSchoolAlbum(a) || a.mode === "SCHOOL" || a.type === "SCHOOL" || LOOKS_LIKE_SCHOOL_ALBUM_IDS.includes(a.id);
}

/**
 * Hasta cuándo protege las fotos todo lo que no es `expiresAt`: los días desde la primera foto, una
 * venta o una reactivación recientes y los enlaces de descarga vigentes. null si no hay primera foto:
 * ahí la limpieza no actúa. No cuenta los pedidos de impresión activos, que pueden frenarla más.
 */
export async function otrosPlazosDeBorrado(
  db: Prisma.TransactionClient,
  a: AlbumRetentionFields & Pick<Album, "id" | "reactivatedAt">,
  now: Date,
): Promise<Date | null> {
  const porPrimeraFoto = computeAlbumPurgeAt(a);
  if (!porPrimeraFoto) return null;
  // El plazo de «sigue vendiendo» no se exporta: se deduce de la condición que lo usa.
  const vendiendoMs = now.getTime() - purgeableAlbumWhere([], now).orders.none.createdAt.gte.getTime();
  const [venta, descarga] = await Promise.all([
    db.order.findFirst({ where: { albumId: a.id, status: "PAID" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.orderDownloadToken.findFirst({
      where: { albumId: a.id, type: "CLIENT_DIGITAL" },
      orderBy: { expiresAt: "desc" },
      select: { expiresAt: true },
    }),
  ]);
  return new Date(
    Math.max(
      porPrimeraFoto.getTime(),
      venta ? venta.createdAt.getTime() + vendiendoMs : 0,
      a.reactivatedAt ? a.reactivatedAt.getTime() + vendiendoMs : 0,
      descarga?.expiresAt.getTime() ?? 0,
    ),
  );
}

/** Una frase con lo que puede pasar de verdad con las fotos: `expiresAt` solo no lo dice. */
export async function cuandoSeBorran(
  db: Prisma.TransactionClient,
  a: Parameters<typeof esEscolar>[0] & Parameters<typeof otrosPlazosDeBorrado>[1] & Pick<Album, "expiresAt">,
  now: Date,
  fecha: (d: Date) => string,
): Promise<string> {
  if (a.cleanupStatus.startsWith("COMPLETED")) return "Las fotos ya se borraron.";
  if (a.cleanupStatus === "PROCESSING") return "Las fotos se están borrando.";
  if (esEscolar(a)) return "Es escolar: sus fotos no se borran por vencimiento.";
  const otros = await otrosPlazosDeBorrado(db, a, now);
  if (!otros) return "Hoy no tiene fecha de borrado, porque no registra una primera foto.";
  const desde = otros > a.expiresAt ? otros : a.expiresAt;
  return `Las fotos podrían borrarse ${desde > now ? `a partir del ${fecha(desde)}` : "en cualquier momento"}.`;
}
