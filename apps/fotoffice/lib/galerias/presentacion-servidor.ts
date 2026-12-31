import "server-only";
import { prisma } from "@repo/db";
import { OPCIONES_TRANSACCION } from "@/lib/circuitos/recorridos";
import { MENSAJES_GALERIA as M, puedeGestionarGalerias, type CtxGalerias } from "./acceso";
import { registrarEvento } from "./eventos";
import type { ResultadoSimpleGaleria } from "./galerias";
import { validarPresentacion } from "./presentacion";

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
const no = (error: string) => ({ ok: false as const, error });

/**
 * Guarda cómo se ve la galería para el cliente: estilo de portada, estilo de grilla y punto de foco.
 * Exige Gestionar y acota la escritura al `workspaceId` del contexto. Valida con `validarPresentacion`.
 */
export async function guardarPresentacionGaleria(ctx: CtxGalerias, galeriaId: unknown, datos: unknown): Promise<ResultadoSimpleGaleria> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (typeof galeriaId !== "string" || !ID_VALIDO.test(galeriaId)) return no(M.datosInvalidos);
  const v = validarPresentacion(datos);
  if (!v.ok) return no(v.error);
  const { workspaceId } = ctx;
  const { coverStyle, gridStyle, foco } = v.valor;
  try {
    return await prisma.$transaction(async (tx) => {
      const r = await tx.fotofficeGaleria.updateMany({
        where: { id: galeriaId, workspaceId },
        data: { coverStyle, gridStyle, coverFocusX: foco?.x ?? null, coverFocusY: foco?.y ?? null },
      });
      if (r.count !== 1) return no(M.noExiste);
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_DISENO_EDITADO", actorUserId: ctx.userId, data: { portada: coverStyle, grilla: gridStyle } });
      return { ok: true as const };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}
