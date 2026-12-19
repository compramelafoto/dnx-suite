import "server-only";
import { BotTurnError, checkLimits, costMicroUsd, defineTool, runBotTurn, type BotTurnInput, type BotTurnResult, type BotUsage } from "@repo/dnx-bot";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAnthropicClient } from "@/lib/bot/anthropic";
import { readBotConfig } from "@/lib/bot/config";
import { buildPhotographerSituation } from "@/lib/bot/contexto";
import { buildSystemGuide } from "@/lib/bot/guia";
import { toolsForActor } from "@/lib/bot/herramientas";
import { getOrCreateConversation, recordUsage, usageSnapshot } from "@/lib/bot/store";
import { contenidoDelMensaje, HERRAMIENTAS_EXCLUIDAS, REGLAS_WHATSAPP, type PedidoWhatsapp } from "./pedido";

/**
 * Un turno del bot de consultas técnicas por WhatsApp (etapa 1: sólo lectura). Lo pide FOTOFFICE
 * con la charla del chat; CLF corre el bot con las herramientas de ESE fotógrafo y devuelve el
 * texto. Nunca lanza: cualquier falla vuelve como `{ ok: false }` y FOTOFFICE avisa a Daniel.
 */

const ROLES_FOTOGRAFO = new Set(["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"]);
const MAX_VUELTAS = 6;
/** La función tiene 120 s; FOTOFFICE espera 100 s. */
const TIEMPO_MAXIMO_MS = 80_000;

export type RespuestaWhatsapp =
  | { ok: true; texto: string; avisarADaniel: string | null }
  | { ok: false; motivo: "sin_clave" | "no_fotografo" | "tope" | "sin_texto" | "error"; detalle?: string };

export type DepsTurnoWhatsapp = {
  turno?: (i: BotTurnInput) => Promise<BotTurnResult>;
};

function textoFinal(appended: BotTurnResult["appended"]): string {
  const ultimo = [...appended].reverse().find((m) => m.role === "assistant");
  if (!ultimo) return "";
  if (typeof ultimo.content === "string") return ultimo.content.trim();
  if (!Array.isArray(ultimo.content)) return "";
  return (ultimo.content as { type?: string; text?: string }[])
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("")
    .trim();
}

export async function turnoWhatsapp(p: PedidoWhatsapp, deps: DepsTurnoWhatsapp = {}): Promise<RespuestaWhatsapp> {
  try {
    return await correr(p, deps);
  } catch (e) {
    console.error("[clf][bot-whatsapp] el turno falló", e instanceof Error ? e.name : "desconocido");
    return { ok: false, motivo: "error", detalle: e instanceof Error ? e.message.slice(0, 300) : undefined };
  }
}

async function correr(p: PedidoWhatsapp, deps: DepsTurnoWhatsapp): Promise<RespuestaWhatsapp> {
  const cfg = readBotConfig();
  if (!cfg.anthropicApiKey) return { ok: false, motivo: "sin_clave" };
  const user = await prisma.user.findUnique({ where: { id: p.userId }, select: { id: true, role: true, email: true, name: true } });
  if (!user || !ROLES_FOTOGRAFO.has(String(user.role))) return { ok: false, motivo: "no_fotografo" };
  const limite = checkLimits(cfg.limits, await usageSnapshot(user.id));
  if (!limite.allowed) return { ok: false, motivo: "tope", detalle: limite.message };

  const actor = { userId: user.id, role: String(user.role), email: user.email ?? "", name: user.name };
  // Sólo para registrar el uso (tokens y costo) junto con el del chat del panel.
  const conv = await getOrCreateConversation({ userId: user.id, pagePath: "whatsapp", model: cfg.model });
  const situacion = await buildPhotographerSituation(user.id);

  let avisarADaniel: string | null = null;
  const avisar = defineTool({
    name: "avisar_a_daniel",
    description:
      "Le avisa a Daniel (dueño de CompraMeLaFoto) para que mire esta charla. Usar si pide un cambio en su cuenta, es un tema de dinero, parece un error del sistema, está enojado o no sabés la respuesta.",
    kind: "read",
    input: z.strictObject({ motivo: z.string().min(5).max(500).describe("Qué necesita y qué revisaste") }),
    run: async ({ motivo }) => {
      avisarADaniel = motivo;
      return { ok: true, message: "Listo: Daniel va a ver la charla. Decile al fotógrafo que Daniel lo revisa." };
    },
  });
  const tools = [
    ...toolsForActor(actor, { conversationId: conv.id, currentUserText: p.userText }).filter(
      (t) => t.kind === "read" && !HERRAMIENTAS_EXCLUIDAS.has(t.name),
    ),
    avisar,
  ];

  const registrar = (usage: BotUsage) =>
    recordUsage({ userId: user.id, conversationId: conv.id, usage, costMicroUsd: costMicroUsd(cfg.model, usage), countMessage: true }).catch((e) =>
      console.error("[clf][bot-whatsapp] no se pudo registrar el uso", e instanceof Error ? e.name : "desconocido"),
    );

  let result: BotTurnResult;
  try {
    result = await (deps.turno ?? runBotTurn)({
      client: getAnthropicClient(),
      model: cfg.model,
      effort: cfg.effort,
      systemGuide: buildSystemGuide(),
      situation: `${situacion.text}\n\n${REGLAS_WHATSAPP}`,
      tools,
      actor,
      history: p.history,
      userText: p.userText,
      userContent: contenidoDelMensaje(p) ?? undefined,
      maxIterations: Math.min(cfg.maxIterations, MAX_VUELTAS),
      deadlineMs: Date.now() + TIEMPO_MAXIMO_MS,
      onText: () => undefined,
      proposeWrite: async () => {
        throw new Error("El bot de WhatsApp no tiene herramientas de escritura");
      },
      onProposal: () => undefined,
    });
  } catch (e) {
    if (e instanceof BotTurnError) await registrar(e.usage);
    throw e instanceof BotTurnError && e.cause instanceof Error ? e.cause : e;
  }
  await registrar(result.usage);
  const texto = textoFinal(result.appended);
  if (result.outcome !== "ok" || !texto) return { ok: false, motivo: "sin_texto", detalle: result.outcome };
  return { ok: true, texto, avisarADaniel };
}
