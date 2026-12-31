import "server-only";
import { after } from "next/server";
import type { ResultadoAviso } from "@/lib/proyectos/aviso-listo-servidor";
import { avisarSiQuedoListo } from "@/lib/proyectos/aviso-listo-servidor";
import { avisarTrabajoRecibido, responsableDelRecorrido } from "@/lib/proyectos/avisos-equipo";
import type { CtxCircuitos } from "./acceso";
import { esRetrocesoDelRecorrido, mover } from "./recorridos";
import type { Sujeto } from "./sujetos";

/** Si el trabajo (un proyecto) pasó a otra persona, le llega «Te toca» después de responder. */
export function avisarSiCambioDeManos(p: { ctx: CtxCircuitos; sujeto: Sujeto }, journeyId: string, antes: number | null): void {
  if (p.sujeto.tipo !== "PROYECTO") return;
  const { workspaceId, userId } = p.ctx;
  after(() => avisarTrabajoRecibido({ workspaceId, journeyId, antes, actorUserId: userId }).then(() => undefined));
}

export type Movido = { ok: true; /** Sólo con `esperarAviso`: cómo salió el aviso al cliente, o null si no correspondía. */ aviso?: ResultadoAviso | null };

/**
 * Mueve un recorrido con los avisos del tablero: «Te toca» a quien lo recibe y, si un trabajo llega
 * a «Listo para retirar», el aviso al cliente. Lo usan la acción web y el conector; quien llama ya
 * verificó el permiso y que el recorrido sea del workspace.
 *
 * `esperarAviso`: manda el aviso al cliente antes de volver, para poder contar si salió.
 */
export async function moverConAvisos(
  p: { ctx: CtxCircuitos; sujeto: Sujeto },
  journeyId: string,
  destinoId: string,
  opts: { nota?: string; forzar?: boolean; esperado?: Date; esperarAviso?: boolean },
): Promise<Movido | { ok: false; error: string; pendientes?: string[] }> {
  const { ctx, sujeto } = p;
  const { esperarAviso, ...delMotor } = opts;
  const retroceso = sujeto.tipo === "PROYECTO" && (await esRetrocesoDelRecorrido(ctx.workspaceId, journeyId, destinoId));
  const antes = sujeto.tipo === "PROYECTO" ? await responsableDelRecorrido(ctx.workspaceId, journeyId) : null;
  const r = await mover(ctx, journeyId, destinoId, delMotor);
  if (!r.ok) return r;
  avisarSiCambioDeManos(p, journeyId, antes);
  // Un trabajo que llega a "Listo para retirar" le avisa al cliente por correo (después de
  // responder). Volver atrás (p. ej. de "Entregado" a "Listo") no lo vuelve a avisar.
  if (sujeto.tipo !== "PROYECTO" || retroceso) return { ok: true };
  const avisar = () => avisarSiQuedoListo(ctx.workspaceId, sujeto.id, ctx.userId);
  if (esperarAviso) return { ok: true, aviso: await avisar() };
  after(avisar);
  return { ok: true };
}
