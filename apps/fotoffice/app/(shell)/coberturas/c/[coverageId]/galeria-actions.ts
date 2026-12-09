"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@repo/db";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import {
  aplicarTamanoDeDescarga,
  esTamanoDeDescarga,
  type ResultadoDeTamano,
} from "@/lib/coverages/galeria-tamano";

/**
 * Las acciones del gestor sobre una galería.
 *
 * Son cáscaras a propósito: **la sesión se pide acá y las reglas viven en
 * `lib/coverages/galeria-tamano.ts`**, con sus dependencias inyectadas. Así ninguna regla depende
 * de lo que mande el navegador —el `publico` lo decide `requireCoveragesCoordinator()`, no un
 * campo del formulario— y las reglas se prueban sin base ni sesión.
 *
 * `requireCoveragesCoordinator()` ya corta a quien no coordina; el permiso se vuelve a mirar
 * adentro con el estado real de la entrega, que es lo que decide en los casos de borde.
 */
export type GaleriaState = { error: string | null; ok: string | null };

export async function elegirTamanoDeDescargaAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();
  const tamano = String(formData.get("tamano") ?? "").trim();

  if (!deliverableId || !esTamanoDeDescarga(tamano)) {
    return { error: "Faltan datos para guardar el tamaño.", ok: null };
  }

  const r = await elegirTamanoDeDescarga(deliverableId, tamano);
  if (!r.ok) return { error: r.error, ok: null };

  return {
    error: null,
    ok: tamano === "ORIGINAL" ? "Se ofrece el archivo original." : "Se ofrece la versión liviana.",
  };
}

/** La misma cosa, para llamarla desde el servidor sin formulario. */
export async function elegirTamanoDeDescarga(
  deliverableId: string,
  tamano: "ORIGINAL" | "LIVIANA",
): Promise<ResultadoDeTamano> {
  const { workspace } = await requireCoveragesCoordinator();

  const r = await aplicarTamanoDeDescarga(
    { deliverableId, workspaceId: workspace.id, publico: "GESTOR", tamano },
    {
      leerEntrega: async ({ deliverableId: id, workspaceId }) =>
        prisma.coverageDeliverable.findFirst({
          where: { id, coverage: { workspaceId } },
          select: { status: true },
        }),
      guardar: async ({ deliverableId: id, workspaceId, tamano: elegido }) => {
        const { count } = await prisma.coverageDeliverable.updateMany({
          where: { id, coverage: { workspaceId } },
          data: { downloadSize: elegido },
        });
        return count;
      },
    },
  );

  if (r.ok) revalidatePath("/coberturas");
  return r;
}
