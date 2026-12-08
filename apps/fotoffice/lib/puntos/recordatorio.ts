import "server-only";
import { prisma } from "@repo/db";
import { leerTokenTelegram } from "@/lib/integrations/telegram/credentials";
import { API_REAL, tarjetaDe, type ApiPunto, type FilaCoordinacion, type PuntoParaCoordinar } from "./coordinacion";
import { botonesCoordinacion } from "./coordinacion-puro";
import { dentroDelHorario } from "./horario";
import { puntoPorId } from "./puntos";

/**
 * Recordatorio a los 60 minutos (diseño 2026-12-07): si una tarjeta del grupo de un punto sigue
 * PENDIENTE una hora después, se vuelve a mandar al grupo, citando la original y con los mismos
 * botones. Sólo se recuerda dentro del horario del punto y si el turno pedido todavía no pasó.
 *
 * Nada de acá lanza. En el registro sólo quedan códigos de error: nunca chats, teléfonos, nombres
 * ni textos de clientes.
 */

const MINUTOS_ESPERA = 60;
const MAX_POR_PASADA = 50;
export const TEXTO_RECORDATORIO = "⏰ Sigue esperando respuesta";

export type DbRecordatorio = {
  /** Ids de los puntos activos con grupo de Telegram, de todos los workspaces. */
  puntosUsables: () => Promise<string[]>;
  /**
   * Las PENDIENTES sin recordar, con tarjeta y con el turno todavía por venir (`inicio > ahora`), creadas hasta
   * `creadasHasta`, de todos los workspaces, de la más vieja a la más nueva.
   */
  candidatas: (creadasHasta: Date, ahora: Date, limite: number, puntoIds: string[]) => Promise<FilaCoordinacion[]>;
  /** Marca `recordadoEn` sólo si sigue PENDIENTE y sin recordar: devuelve si esta llamada la ganó. */
  reclamar: (id: string, ahora: Date) => Promise<boolean>;
};

const SELECCION = {
  id: true, workspaceId: true, puntoId: true, waChatId: true, pedidoId: true, tipo: true, inicio: true,
  detalle: true, nombreCliente: true, estado: true, telegramMessageId: true, contestoNombre: true,
} as const;

const dbReal: DbRecordatorio = {
  puntosUsables: async () =>
    (await prisma.fotofficePuntoRecepcion.findMany({ where: { activo: true, telegramChatId: { not: null } }, select: { id: true } })).map((p) => p.id),
  candidatas: (creadasHasta, ahora, limite, puntoIds) =>
    prisma.fotofficeCoordinacionPunto.findMany({
      where: { estado: "PENDIENTE", recordadoEn: null, createdAt: { lte: creadasHasta }, inicio: { gt: ahora }, telegramMessageId: { not: null }, puntoId: { in: puntoIds } },
      orderBy: { createdAt: "asc" },
      take: limite,
      select: SELECCION,
    }),
  reclamar: async (id, ahora) =>
    (await prisma.fotofficeCoordinacionPunto.updateMany({ where: { id, estado: "PENDIENTE", recordadoEn: null }, data: { recordadoEn: ahora } })).count === 1,
};

export type DepsRecordatorio = {
  db?: DbRecordatorio;
  api?: Partial<Pick<ApiPunto, "mandar">>;
  punto?: (workspaceId: string, puntoId: string) => Promise<PuntoParaCoordinar | null>;
  token?: (workspaceId: string) => Promise<string | null>;
};

function registrar(e: unknown): void {
  const codigo = (e as { code?: unknown } | null)?.code;
  console.error("[puntos][recordatorio] falló", { codigo: typeof codigo === "string" ? codigo : e instanceof Error ? e.name : "ERROR" });
}

/** Recuerda al grupo las coordinaciones PENDIENTES de hace una hora o más. Nunca lanza. */
export async function recordarCoordinaciones(ahora: Date = new Date(), deps: DepsRecordatorio = {}): Promise<{ recordadas: number; fallidas: number }> {
  let recordadas = 0;
  let fallidas = 0;
  try {
    const db = deps.db ?? dbReal;
    const mandar = deps.api?.mandar ?? API_REAL.mandar;
    const buscarPunto = deps.punto ?? ((w: string, id: string) => puntoPorId(w, id));
    const buscarToken = deps.token ?? leerTokenTelegram;
    const tokens = new Map<string, string | null>();
    const puntos = new Map<string, PuntoParaCoordinar | null>();

    // Sólo filas de puntos utilizables: las de puntos inactivos o sin grupo no ocupan lugar, y no se descarta nada.
    const puntoIds = await db.puntosUsables();
    if (puntoIds.length === 0) return { recordadas, fallidas };
    const candidatas = await db.candidatas(new Date(ahora.getTime() - MINUTOS_ESPERA * 60_000), ahora, MAX_POR_PASADA, puntoIds);
    for (const c of candidatas) {
      try {
        if (c.inicio.getTime() <= ahora.getTime() || !c.telegramMessageId) continue; // defensa: la consulta ya lo filtra
        const clavePunto = `${c.workspaceId}:${c.puntoId}`;
        if (!puntos.has(clavePunto)) puntos.set(clavePunto, await buscarPunto(c.workspaceId, c.puntoId));
        const punto = puntos.get(clavePunto);
        // Nunca se reclama una fila descartada: si el punto falló un instante o se reactiva, se recuerda en otra pasada.
        if (!punto?.activo || !punto.telegramChatId || !dentroDelHorario(punto, ahora)) continue;
        if (!tokens.has(c.workspaceId)) tokens.set(c.workspaceId, await buscarToken(c.workspaceId));
        const token = tokens.get(c.workspaceId);
        if (!token) continue;

        // Reclamar antes de mandar: dos pasadas superpuestas no mandan dos veces.
        if (!(await db.reclamar(c.id, ahora))) continue;
        const enviado = await mandar(token, punto.telegramChatId, `${TEXTO_RECORDATORIO}\n\n${tarjetaDe(c, punto)}`, botonesCoordinacion(c.id), c.telegramMessageId);
        if (enviado) recordadas++;
        else fallidas++;
      } catch (e) {
        registrar(e);
      }
    }
  } catch (e) {
    registrar(e);
  }
  return { recordadas, fallidas };
}
