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

/** Los chats donde todo lo que se le mandó al cliente después de su último mensaje falló. */
async function conEnvioFallido(workspaceId: string, filas: readonly FilaChat[]): Promise<Set<string>> {
  const posteriores = filas.filter((c) => c.marca !== "CLF" && c.ultimoEntranteEn!.getTime() < c.ultimoMensajeEn.getTime());
  if (posteriores.length === 0) return new Set();
  const desde = new Map(posteriores.map((c) => [c.id, c.ultimoEntranteEn!.getTime()]));
  const salientes = async (chatIds: string[], estadoEnvio: string | { not: string }) => {
    if (chatIds.length === 0) return new Set<string>();
    const filasMensaje = await prisma.fotofficeWaMensaje.findMany({
      where: { workspaceId, chatId: { in: chatIds }, direccion: "SALIENTE", estadoEnvio, createdAt: { gte: new Date(Math.min(...chatIds.map((id) => desde.get(id)!))) } },
      select: { chatId: true, createdAt: true },
    });
    return new Set(filasMensaje.filter((m) => m.createdAt.getTime() > desde.get(m.chatId)!).map((m) => m.chatId));
  };
  const fallidos = await salientes([...desde.keys()], "FALLO");
  const llegaron = await salientes([...fallidos], { not: "FALLO" });
  return new Set([...fallidos].filter((id) => !llegaron.has(id)));
}

/** De esos chats, los que el vigía clasificó como «cierre» en esta misma espera: no avisa, pero hay que poder revisarlos. */
export async function parecenCerrados(workspaceId: string, chats: readonly Pick<EnEspera, "id" | "desde">[]): Promise<Set<string>> {
  if (chats.length === 0) return new Set();
  const avisos = await prisma.fotofficeVigiaAviso.findMany({
    where: { workspaceId, clasificacion: "cierre", refId: { in: chats.map((c) => c.id) } },
    select: { refId: true, momento: true },
  });
  const claves = new Set(avisos.map((a) => `${a.refId}|${a.momento.getTime()}`));
  return new Set(chats.filter((c) => claves.has(`${c.id}|${c.desde.getTime()}`)).map((c) => c.id));
}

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

  const sinSalir = await conEnvioFallido(workspaceId, filas);
  const enEspera = filas.flatMap((f) => {
    const chat = { ...f, paseEn: pases.get(f.id) ?? null, ultimaPersonaEn: personas.get(f.id) ?? null };
    // Lo que no salió no es una respuesta: para la regla, lo último sigue siendo del cliente.
    const desde = esperaDesde(sinSalir.has(f.id) ? { ...chat, ultimoMensajeEn: f.ultimoEntranteEn! } : chat, ahora);
    return desde ? [{ ...chat, desde, cierre: cierreDeVentana(f.ultimoEntranteEn) }] : [];
  });
  const nombres = await nombresDeChats(workspaceId, enEspera);
  return enEspera
    .map((c) => ({ ...c, nombre: nombres.get(c.id)! }))
    .sort((a, b) => a.desde.getTime() - b.desde.getTime());
}
