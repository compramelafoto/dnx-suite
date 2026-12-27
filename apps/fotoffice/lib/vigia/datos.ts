import "server-only";
import { prisma } from "@repo/db";
import { cierreDeVentana, esperaDesde, esTextoDePase, type ChatVigia } from "./reglas";

/** Lectura de los chats que esperan a una persona. No escribe nada. */

const DIA_MS = 86_400_000;
/** Hasta dónde se mira hacia atrás si no se pide otra cosa. */
export const DIAS_HACIA_ATRAS = 90;

export type EnEspera = ChatVigia & {
  nombre: string;
  canal: string;
  clientId: string | null;
  /** Desde cuándo espera. */
  desde: Date;
  /** Hasta cuándo se le puede escribir texto libre. */
  cierre: Date | null;
  resumen: string | null;
};

type FilaChat = Omit<ChatVigia, "paseEn" | "ultimaPersonaEn"> & {
  canal: string; waId: string; nombre: string | null; usuarioInstagram: string | null; clientId: string | null; resumen: string | null;
};

const COLUMNAS = {
  id: true, canal: true, waId: true, nombre: true, usuarioInstagram: true, clientId: true, resumen: true, estado: true, asignadoUserId: true,
  botPausadoHasta: true, botExcluido: true, marca: true, motivoPase: true, ultimoEntranteEn: true, ultimoMensajeEn: true,
} as const;

/** Cómo se nombra a quien escribe: la ficha del cliente, el perfil, el @usuario o el número. */
export async function nombresDeChats(
  workspaceId: string,
  chats: readonly { id: string; canal: string; waId: string; nombre: string | null; usuarioInstagram: string | null; clientId: string | null }[],
): Promise<Map<string, string>> {
  const ids = [...new Set(chats.flatMap((c) => (c.clientId ? [c.clientId] : [])))];
  const fichas = ids.length === 0 ? [] : await prisma.client.findMany({
    where: { workspaceId, id: { in: ids } },
    select: { id: true, kind: true, firstName: true, lastName: true, businessName: true },
  });
  const deFicha = new Map(fichas.map((f) => [
    f.id,
    f.kind === "EMPRESA" ? (f.businessName?.trim() ?? "") : [f.firstName, f.lastName].map((x) => x?.trim()).filter(Boolean).join(" "),
  ]));
  return new Map(chats.map((c) => {
    const perfil = c.canal === "INSTAGRAM" ? (c.usuarioInstagram ? `@${c.usuarioInstagram}` : c.nombre?.trim() || "Instagram") : c.nombre?.trim() || `+${c.waId}`;
    return [c.id, (c.clientId ? deFicha.get(c.clientId) : "") || perfil];
  }));
}

const masNuevo = (m: Map<string, Date>, id: string, d: Date) => {
  const previo = m.get(id);
  if (!previo || d.getTime() > previo.getTime()) m.set(id, d);
};

/** Los chats que esperan a una persona, primero el que más espera. `desde`: el último mensaje del cliente no es anterior. */
export async function chatsEnEspera(workspaceId: string, ahora: Date, o: { desde?: Date } = {}): Promise<EnEspera[]> {
  const filas = (await prisma.fotofficeWaChat.findMany({
    where: {
      workspaceId,
      estado: { in: ["BOT", "HUMANO"] },
      botExcluido: false,
      ultimoEntranteEn: { gte: o.desde ?? new Date(ahora.getTime() - DIAS_HACIA_ATRAS * DIA_MS) },
    },
    select: COLUMNAS,
  })) as FilaChat[];

  // Sólo hace falta leer mensajes donde lo último no es del cliente: ahí decide si alguien contestó el pase.
  const porMirar = filas
    .filter((c) => c.marca !== "CLF" && (c.estado === "HUMANO" || c.motivoPase === "EVENTO") && c.ultimoEntranteEn!.getTime() < c.ultimoMensajeEn.getTime())
    .map((c) => c.id);
  const pases = new Map<string, Date>();
  const personas = new Map<string, Date>();
  if (porMirar.length > 0) {
    const [sistema, equipo] = await Promise.all([
      prisma.fotofficeWaMensaje.findMany({
        where: { workspaceId, chatId: { in: porMirar }, direccion: "SISTEMA" },
        select: { chatId: true, texto: true, createdAt: true },
      }),
      prisma.fotofficeWaMensaje.findMany({
        where: { workspaceId, chatId: { in: porMirar }, direccion: "SALIENTE", autor: { in: ["USUARIO", "CELULAR"] }, estadoEnvio: { not: "FALLO" } },
        select: { chatId: true, createdAt: true },
      }),
    ]);
    for (const m of sistema) if (esTextoDePase(m.texto)) masNuevo(pases, m.chatId, m.createdAt);
    for (const m of equipo) masNuevo(personas, m.chatId, m.createdAt);
  }

  const enEspera = filas.flatMap((f) => {
    const chat = { ...f, paseEn: pases.get(f.id) ?? null, ultimaPersonaEn: personas.get(f.id) ?? null };
    const desde = esperaDesde(chat, ahora);
    return desde ? [{ ...chat, desde, cierre: cierreDeVentana(f.ultimoEntranteEn) }] : [];
  });
  const nombres = await nombresDeChats(workspaceId, enEspera);
  return enEspera
    .map((c) => ({ ...c, nombre: nombres.get(c.id)! }))
    .sort((a, b) => a.desde.getTime() - b.desde.getTime());
}
