import "server-only";
import { escapar } from "@/lib/bandeja/telegram-puro";
import { leerTokenTelegram } from "@/lib/integrations/telegram/credentials";
import { mandarMensaje } from "@/lib/telegram/api";
import { puntoPorId, type PuntoRecepcion } from "./puntos";

/**
 * Lo que el sistema le cuenta al grupo de Telegram de un punto de recepción (por ejemplo Lavalle 525).
 * Nada de acá lanza ni deja chats o textos de clientes en el registro.
 */

export type DepsTelegramPunto = {
  punto?: (workspaceId: string, puntoId: string) => Promise<Pick<PuntoRecepcion, "telegramChatId" | "activo"> | null>;
  token?: (workspaceId: string) => Promise<string | null>;
  mandar?: typeof mandarMensaje;
};

/** «📼 Nuevo trabajo: <texto>» en el grupo del punto. No hace nada si el punto no tiene grupo o no hay bot conectado. */
export async function avisarNuevoTrabajoAlGrupo(workspaceId: string, puntoId: string, texto: string, deps: DepsTelegramPunto = {}): Promise<void> {
  try {
    const punto = await (deps.punto ?? puntoPorId)(workspaceId, puntoId);
    if (!punto?.activo || !punto.telegramChatId) return;
    const token = await (deps.token ?? leerTokenTelegram)(workspaceId);
    if (!token) return;
    const r = await (deps.mandar ?? mandarMensaje)(token, punto.telegramChatId, `📼 Nuevo trabajo: ${escapar(texto)}`, null);
    if (!r.ok) console.warn("[puntos][telegram] no se pudo avisar el trabajo nuevo", { codigo: r.codigo });
  } catch (e) {
    console.warn("[puntos][telegram] falló el aviso del trabajo nuevo", { codigo: (e as { code?: unknown } | null)?.code ?? "ERROR" });
  }
}
