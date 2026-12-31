import { prisma } from "@/lib/prisma";
import { parseExternalPreventaRefs } from "@/lib/canje-externo/external-preventa";
import { parsePreCompraOrderIdFromPaymentRef } from "@/lib/preventa-canjeable/preventa-redeem-url";
import { GROUP_PHOTO_MIN_FACES } from "@/lib/preventa-canjeable/preventa-canje-slots";
import { claveDeCurso, debeGuardarGrupal } from "@/lib/schools/grupal-del-curso";

/** La clave del curso de un pack: de su PreCompraOrder o, si se cobró por fuera, del Excel. */
export async function claveDelCursoDelPack(pack: {
  preCompraPaymentRef: string | null;
  redemptionPaymentRefsJson: unknown;
}): Promise<string | null> {
  const preCompraId = parsePreCompraOrderIdFromPaymentRef(pack.preCompraPaymentRef);
  const preCompra = preCompraId
    ? await prisma.preCompraOrder.findUnique({
        where: { id: preCompraId },
        select: { schoolCourse: { select: { name: true, division: true } } },
      })
    : null;
  const externo = parseExternalPreventaRefs(pack.redemptionPaymentRefsJson);
  return claveDeCurso(
    preCompra?.schoolCourse ?? (externo?.courseName ? { name: externo.courseName, division: null } : null)
  );
}

/**
 * Guarda la grupal elegida para el curso del pack, para proponerla ya puesta al resto del curso.
 * Ver `debeGuardarGrupal`: la del fotógrafo pisa; la de una familia sólo entra si es la primera y
 * la foto tiene mucha gente. `chosenByUserId` es quien la eligió; si fue una familia, queda el
 * dueño del álbum (la familia puede no tener cuenta) y la del fotógrafo la reemplaza igual.
 */
export async function recordarGrupalDelCurso(opts: {
  albumId: number;
  albumOwnerId: number;
  preCompraPaymentRef: string | null;
  redemptionPaymentRefsJson: unknown;
  photoId: number;
  /** El fotógrafo que eligió; `null` si eligió la familia. */
  fotografoUserId: number | null;
}): Promise<boolean> {
  const courseKey = await claveDelCursoDelPack(opts);
  if (!courseKey) return false;
  const where = { albumId_courseKey: { albumId: opts.albumId, courseKey } };
  if (opts.fotografoUserId != null) {
    await prisma.schoolCourseGroupPhoto.upsert({
      where,
      create: { albumId: opts.albumId, courseKey, photoId: opts.photoId, chosenByUserId: opts.fotografoUserId },
      update: { photoId: opts.photoId, chosenByUserId: opts.fotografoUserId },
    });
    return true;
  }
  const [ya, caras, analizada] = await Promise.all([
    prisma.schoolCourseGroupPhoto.findUnique({ where, select: { id: true } }),
    prisma.faceDetection.count({ where: { photoId: opts.photoId } }),
    prisma.photo.findFirst({
      where: { id: opts.photoId, albumId: opts.albumId, analyzedAt: { not: null } },
      select: { id: true },
    }),
  ]);
  const guardar = debeGuardarGrupal({
    quien: "familia",
    yaHayGrupal: ya != null,
    caras: analizada ? caras : null,
    minCaras: GROUP_PHOTO_MIN_FACES,
  });
  if (!guardar) return false;
  // Dos familias a la vez: gana la primera y la otra no pisa (P2002 se ignora).
  await prisma.schoolCourseGroupPhoto
    .create({ data: { albumId: opts.albumId, courseKey, photoId: opts.photoId, chosenByUserId: opts.albumOwnerId } })
    .catch(() => null);
  return true;
}

/** La grupal guardada para el curso, si sigue entre las fotos que puede ver quien elige. */
export async function grupalGuardadaDelCurso(
  albumId: number,
  courseKey: string | null,
  permitidas: ReadonlySet<number>
): Promise<number | null> {
  if (!courseKey) return null;
  const fila = await prisma.schoolCourseGroupPhoto
    .findUnique({ where: { albumId_courseKey: { albumId, courseKey } }, select: { photoId: true } })
    .catch(() => null);
  return fila && permitidas.has(fila.photoId) ? fila.photoId : null;
}
