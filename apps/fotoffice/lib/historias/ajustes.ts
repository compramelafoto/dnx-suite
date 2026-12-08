import "server-only";
import { prisma } from "@repo/db";
import { AJUSTES_POR_DEFECTO, HORARIOS_FIJOS, type AjustesHistorias } from "./plan";

export type AjustesDelModulo = AjustesHistorias & {
  publicar: boolean;
  cuentaEstudioId: string | null;
  cuentaFotografiaId: string | null;
};

/** `null` si no hay fila: el módulo está apagado. */
export async function leerAjustes(workspaceId: string): Promise<AjustesDelModulo | null> {
  const fila = await prisma.fotofficeHistoriasAjustes.findUnique({ where: { workspaceId } });
  if (!fila) return null;
  return {
    publicar: fila.publicar,
    porDiaPorCuenta: fila.porDiaPorCuenta,
    porEvento: fila.porEvento,
    horarios: fila.horarios?.length ? fila.horarios : AJUSTES_POR_DEFECTO.horarios,
    cuentaEstudioId: fila.cuentaEstudioId,
    cuentaFotografiaId: fila.cuentaFotografiaId,
  };
}

/** Sólo actualiza: la fila se crea a propósito al lanzar el módulo. */
export async function guardarAjustes(workspaceId: string, cambios: Partial<AjustesDelModulo>): Promise<void> {
  if (cambios.porDiaPorCuenta !== undefined && !(Number.isInteger(cambios.porDiaPorCuenta) && cambios.porDiaPorCuenta >= 1 && cambios.porDiaPorCuenta <= 10)) {
    throw new Error("Las historias por día y por cuenta tienen que ser un número entero entre 1 y 10.");
  }
  if (cambios.porEvento !== undefined && !(Number.isInteger(cambios.porEvento) && cambios.porEvento >= 1 && cambios.porEvento <= 5)) {
    throw new Error("Las historias por evento tienen que ser un número entero entre 1 y 5.");
  }
  if (cambios.horarios !== undefined) {
    // Sólo los horarios del cron que publica: a otra hora la historia saldría en el siguiente.
    if (cambios.horarios.length === 0 || !cambios.horarios.every((h) => HORARIOS_FIJOS.includes(h))) {
      throw new Error(`Los horarios posibles son ${HORARIOS_FIJOS.join(", ")}.`);
    }
  }
  const datos = Object.fromEntries(Object.entries(cambios).filter(([, v]) => v !== undefined));
  const { count } = await prisma.fotofficeHistoriasAjustes.updateMany({ where: { workspaceId }, data: datos });
  if (count === 0) {
    throw new Error("No existe la configuración de historias de este espacio: hay que crearla al lanzar el módulo.");
  }
}
