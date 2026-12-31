import "server-only";
import { prisma } from "@repo/db";
import { waIdDe } from "../../bandeja/telefono";
import { cambiarBotones, tokenAgentes } from "../canal";
import { TEXTO_YA_RESUELTA } from "../catalogo";
import { aprendidoDelEspacio, datosDelSaludo, destinoDeSaludos, listaDeTextos, mandarSaludo, nombreDelEstudio, type DepsSaludos } from "./preparar";
import { redactorDeClaude } from "./redactor";

/**
 * Aprobar, corregir o descartar un saludo (desde los botones de Telegram, una respuesta al mensaje
 * o «Mi día»). Aprobar no manda nada: devuelve el enlace de WhatsApp con el texto listo, que abre
 * quien aprueba. Nunca lanza por un saludo ya resuelto: lo dice.
 */

/** Como el Periodista: después de 5 correcciones, se aprueba, se descarta o se escribe a mano. */
export const MAX_CORRECCIONES_SALUDO = 5;
const TIEMPO_DE_CORRECCION_MS = 90_000;

export const TEXTOS_SALUDO = {
  noExiste: "No encontré ese saludo.",
  cambio: "El saludo cambió mientras tanto (hay una versión corregida): revisala y aprobala de nuevo.",
  aprobado: "✅ Aprobado. Tocá el enlace para abrir WhatsApp con el saludo listo y mandalo.",
  sinTelefono: "No tiene teléfono cargado: copiá el saludo y mandalo a mano.",
  descartado: "❌ Descartado: este año no se manda.",
  faltaPedido: "Escribí qué querés cambiar.",
  tope: `Este saludo ya se corrigió ${MAX_CORRECCIONES_SALUDO} veces (es el tope). Aprobalo, descartalo o escribilo a mano.`,
  corregido: "✏️ Listo, ya está la versión nueva.",
} as const;

export type ResultadoResolverSaludo = { ok: boolean; texto: string; abrir?: string };

export type DepsResolverSaludo = DepsSaludos & {
  /** El chat que escribió (Telegram): ahí va la versión corregida. Si no, al de quien responde por Saludos. */
  chat?: { token: string; chatId: string };
  /** Desde «Mi día»: a dónde va la versión corregida (el Telegram de quien corrige; null, sólo «Mi día»). */
  destino?: () => Promise<{ token: string; chatId: string } | null>;
  ahora?: () => Date;
};

const SELECCION = {
  id: true, workspaceId: true, proyectoId: true, clientId: true, fechaEvento: true, anio: true, tipo: true, texto: true,
  estado: true, correcciones: true, correccionesPedidas: true,
} as const;

type Saludo = { id: string; workspaceId: string; proyectoId: string; clientId: string; fechaEvento: Date; anio: number; tipo: string; texto: string; correcciones: number; correccionesPedidas: unknown };

const yaResuelta = (): ResultadoResolverSaludo => ({ ok: false, texto: TEXTO_YA_RESUELTA });

export async function resolverSaludo(
  id: string,
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR",
  d: { userId: number | null; pedido?: string },
  deps: DepsResolverSaludo = {},
): Promise<ResultadoResolverSaludo> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  const s = await prisma.fotofficeSaludo.findUnique({ where: { id }, select: SELECCION });
  if (!s) return { ok: false, texto: TEXTOS_SALUDO.noExiste };
  if (s.estado !== "PENDIENTE") return yaResuelta();
  if (accion === "CORREGIR") return corregir(s, d.pedido ?? "", deps);

  // Con la misma versión que se leyó: así el texto aprobado es el mismo que va en el enlace.
  const r = await prisma.fotofficeSaludo.updateMany({
    where: { id, estado: "PENDIENTE", correcciones: s.correcciones },
    data: { estado: accion === "APROBAR" ? "APROBADO" : "DESCARTADO", resueltoEn: ahora, resueltoPor: d.userId },
  });
  if (r.count === 0) {
    const ahoraEsta = await prisma.fotofficeSaludo.findUnique({ where: { id }, select: { estado: true } });
    return ahoraEsta?.estado === "PENDIENTE" ? { ok: false, texto: TEXTOS_SALUDO.cambio } : yaResuelta();
  }
  if (accion === "DESCARTAR") return { ok: true, texto: TEXTOS_SALUDO.descartado };

  const cliente = await prisma.client.findFirst({ where: { id: s.clientId, workspaceId: s.workspaceId }, select: { phone: true } });
  const numero = waIdDe(cliente?.phone);
  if (!numero) return { ok: true, texto: TEXTOS_SALUDO.sinTelefono };
  return { ok: true, texto: TEXTOS_SALUDO.aprobado, abrir: `https://wa.me/${numero}?text=${encodeURIComponent(s.texto)}` };
}

async function corregir(s: Saludo, pedidoCrudo: string, deps: DepsResolverSaludo): Promise<ResultadoResolverSaludo> {
  const pedido = pedidoCrudo.trim().slice(0, 1000);
  if (!pedido) return { ok: false, texto: TEXTOS_SALUDO.faltaPedido };
  if (s.correcciones >= MAX_CORRECCIONES_SALUDO) return { ok: false, texto: TEXTOS_SALUDO.tope };

  const [datos, aprendido, estudio] = await Promise.all([datosDelSaludo(s), aprendidoDelEspacio(s.workspaceId), nombreDelEstudio(s.workspaceId)]);
  const redactar = deps.redactar ?? redactorDeClaude(deps.claude);
  const r = await redactar({ estudio, datos, aprendido, correccion: { textoActual: s.texto, pedido } }, (deps.claude?.ahora ?? Date.now)() + TIEMPO_DE_CORRECCION_MS);
  if (!r.ok) return { ok: false, texto: `No pude reescribir el saludo (${r.motivo}). Probá de nuevo en un rato.` };

  const u = await prisma.fotofficeSaludo.updateMany({
    where: { id: s.id, estado: "PENDIENTE", correcciones: s.correcciones },
    data: { texto: r.texto, correcciones: s.correcciones + 1, correccionesPedidas: [...listaDeTextos(s.correccionesPedidas), pedido] },
  });
  if (u.count === 0) return yaResuelta();

  await sacarBotonesViejos(s, deps);
  const destino = deps.chat ?? (deps.destino ? await deps.destino() : await destinoDeSaludos(s.workspaceId));
  await mandarSaludo({ id: s.id, workspaceId: s.workspaceId, texto: r.texto, correcciones: s.correcciones + 1 }, datos, destino, deps.telegram);
  return { ok: true, texto: TEXTOS_SALUDO.corregido };
}

/** A las versiones anteriores ya mandadas se les sacan los botones. Si falla, la corrección queda. */
async function sacarBotonesViejos(s: Saludo, deps: DepsResolverSaludo): Promise<void> {
  try {
    const token = deps.chat?.token ?? tokenAgentes();
    if (!token) return;
    const mensajes = await prisma.fotofficeAgenteMensaje.findMany({
      where: { workspaceId: s.workspaceId, agente: "SALUDOS", refId: s.id },
      select: { chatId: true, messageId: true },
    });
    for (const m of mensajes) await cambiarBotones(token, m.chatId, String(m.messageId), null, deps.telegram);
  } catch {
    console.error("[saludos] no se pudieron sacar los botones de la versión anterior");
  }
}
