import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { temporalStatus } from "@repo/muestras";
import type { Usuario } from "@/lib/usuario";

/**
 * Lo que comparten las acciones de quien expone sobre sus obras (`obras.ts`) y el archivo original
 * para imprimir (`originales.ts`): la obra propia y lo que frena cualquier cambio. Fuera del módulo
 * `"use server"` para que no se publique como acción.
 */

/** La participación con lo que deciden las reglas: estado, muestra, enlace y biografía del perfil. */
export const EXPOSITOR = {
  id: true, userId: true, status: true, activityId: true,
  profile: { select: { bio: true } },
  activity: {
    select: {
      id: true, type: true, reviewStatus: true, isCancelled: true, startsAt: true, endsAt: true,
      exhibitorLink: { select: { status: true, closesAt: true, maxWorksPerExhibitor: true } },
    },
  },
} as const;
export type Expositor = Prisma.CulturalExhibitorGetPayload<{ select: typeof EXPOSITOR }>;

const OBRA = {
  id: true, status: true, activityId: true, activityWorkId: true, exhibitorId: true,
  imageUrl: true, title: true, year: true, technique: true, imageWidthCm: true, imageHeightCm: true, frameWidthCm: true,
  frameHeightCm: true, edition: true, editionNumber: true, editionSize: true, statement: true, forSale: true, priceArs: true,
  hangingNotes: true,
  exhibitor: { select: EXPOSITOR },
} as const;

/**
 * Siempre por la cuenta: una obra de otra participación "no existe" (spec D11). Tampoco una cuya
 * muestra no coincide con la de su participación (la base no lo impide: lo controla la app).
 */
export async function obraPropia(id: string, usuario: Pick<Usuario, "id">) {
  const w = await prisma.culturalExhibitorWork.findFirst({ where: { id, exhibitor: { userId: usuario.id } }, select: OBRA });
  return w && w.activityId === w.exhibitor.activityId ? w : null;
}

/** Lo que frena cualquier cambio de quien expone, más allá del estado de la obra (spec D10). */
export function motivoDeFreno(e: Pick<Expositor, "status" | "activity">, ahora: Date): string | null {
  if (e.status !== "ACTIVE") return "Quien organiza te sacó de esta muestra.";
  if (e.activity.isCancelled) return "La muestra está cancelada.";
  if (temporalStatus(e.activity, ahora) === "CLOSED") return "La muestra ya cerró.";
  return null;
}
