import { prisma } from "@/lib/prisma";

/**
 * ¿El álbum tiene encendido «Con cualquier impresa, todas las fotos donde aparece van de regalo»?
 * Nunca lanza: si la tabla todavía no existe en esta base (migración sin aplicar), la opción
 * cuenta como apagada y la compra sigue igual que siempre.
 */
export async function isPrintGiftEnabled(albumId: number): Promise<boolean> {
  if (!Number.isInteger(albumId) || albumId <= 0) return false;
  try {
    const rule = await prisma.albumPrintGiftRule.findUnique({
      where: { albumId },
      select: { enabled: true },
    });
    return rule?.enabled === true;
  } catch (err) {
    console.warn("[print-gift] no se pudo leer la opción del álbum", {
      albumId,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

/** Enciende o apaga la opción del álbum (panel del fotógrafo). */
export async function setPrintGiftEnabled(albumId: number, enabled: boolean): Promise<void> {
  await prisma.albumPrintGiftRule.upsert({
    where: { albumId },
    create: { albumId, enabled },
    update: { enabled },
  });
}
