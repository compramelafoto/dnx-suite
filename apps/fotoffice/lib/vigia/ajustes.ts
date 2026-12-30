import "server-only";
import { prisma } from "@repo/db";

/** Ajustes del vigía de un espacio (§8 del diseño 2026-12-27). Sin fila, el espacio no tiene vigía. */
export type AjustesVigia = { workspaceId: string; encendido: boolean; encendidoDesde: Date | null; cuentasPropias: number[] };

export async function leerAjustes(workspaceId: string): Promise<AjustesVigia | null> {
  return await prisma.fotofficeVigiaAjustes.findUnique({
    where: { workspaceId },
    select: { workspaceId: true, encendido: true, encendidoDesde: true, cuentasPropias: true },
  });
}

/** Las cuentas del dueño se tratan como una sola persona. */
export function esCuentaPropia(a: Pick<AjustesVigia, "cuentasPropias">, userId: number | null): boolean {
  return userId !== null && a.cuentasPropias.includes(userId);
}
