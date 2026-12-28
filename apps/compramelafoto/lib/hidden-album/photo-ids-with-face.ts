import { prisma } from "@/lib/prisma";

/** De esas fotos del álbum, las que tienen al menos un rostro detectado. */
export async function photoIdsWithFaceInAlbum(albumId: number, photoIds: number[]): Promise<number[]> {
  if (photoIds.length === 0) return [];
  const rows = await prisma.faceDetection.findMany({
    where: { photoId: { in: photoIds }, photo: { albumId, isRemoved: false } },
    select: { photoId: true },
    distinct: ["photoId"],
  });
  return rows.map((r) => r.photoId);
}
