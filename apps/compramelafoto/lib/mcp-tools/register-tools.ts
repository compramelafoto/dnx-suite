/**
 * Las seis herramientas de lectura del conector ComprameLaFoto para Claude.
 * Las de escritura (etapa 2) están en `escritura/`. Salida: texto corto en español, una línea por elemento.
 * Nunca se muestra email, teléfono, apellido ni URLs de fotos del comprador.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { AuthUser } from "@/lib/auth";
import { computePhotographerConversionAnalytics, resolvePhotographerAlbumIds } from "@/lib/conversion-analytics/compute-metrics";
import { mcpIssuer } from "../mcp-oauth/config";
import { buyerLabel, daysUntil, emptyText, formatFechaAR, formatPesos } from "./format";
import { rankOpportunities, type OpportunityInput } from "./opportunities";
import * as q from "./queries";
import { excludeSuperseded, realSupersedeCheck, type SupersedeCheck } from "./superseded";

export type ClfToolsContext = {
  prisma: PrismaClient;
  user: AuthUser;
  now: () => Date;
  /** Para pruebas; por defecto se usa `isOrderSuperseded` real. */
  supersedeCheck?: SupersedeCheck;
};

const MS_DIA = 86_400_000;
const ANNOTATIONS = { readOnlyHint: true, openWorldHint: false } as const;
const ALBUM_AJENO = "No encontré ese álbum entre los tuyos.";

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

function parseCursor(cursor: string | undefined): number | null | "invalid" {
  if (cursor === undefined || cursor === "") return null;
  if (!/^\d+$/.test(cursor)) return "invalid";
  return Number(cursor);
}

const CURSOR_INVALIDO = "El cursor no es válido. Pedí la primera página sin cursor.";

function masLinea(nextCursor: number | null): string[] {
  return nextCursor === null ? [] : [`Hay más resultados: pedí la siguiente página con cursor «${nextCursor}».`];
}

function vencimiento(expiresAt: Date, now: Date): string {
  const d = daysUntil(expiresAt, now);
  if (d < 0) return `venció hace ${-d === 1 ? "1 día" : `${-d} días`}`;
  if (d === 0) return "vence hoy";
  return d === 1 ? "vence en 1 día" : `vence en ${d} días`;
}

function albumLine(a: q.AlbumRow, s: q.AlbumOrderStats | undefined, now: Date): string {
  const st = s ?? { started: 0, paid: 0, paidTotal: 0 };
  return `${a.title} · ${mcpIssuer()}/a/${a.publicSlug} · ${vencimiento(a.expiresAt, now)} · ${st.started} pedidos iniciados · ${st.paid} pagos · ${formatPesos(st.paidTotal)} vendidos`;
}

const ERROR_GENERICO = "Hubo un problema al consultar ComprameLaFoto. Probá de nuevo en un rato.";

/**
 * `server.registerTool` envuelto: cualquier error inesperado se registra en el servidor y al
 * cliente sólo le llega un texto genérico (el mensaje real puede traer datos personales).
 */
/**
 * El directorio de conectores de Claude lee el título en `annotations.title` (no en el
 * `title` de la herramienta): lo copiamos ahí para que cada herramienta tenga los dos.
 */
export function conTituloEnAnotaciones(config: unknown): unknown {
  if (!config || typeof config !== "object") return config;
  const c = config as { title?: unknown; annotations?: Record<string, unknown> };
  if (typeof c.title !== "string") return config;
  return { ...c, annotations: { ...(c.annotations ?? {}), title: c.annotations?.title ?? c.title } };
}

export function wrapRegister(server: McpServer): McpServer["registerTool"] {
  return ((name: string, config: unknown, cb: (...a: unknown[]) => Promise<ToolResult>) =>
    (server.registerTool as (n: string, c: unknown, h: unknown) => unknown)(name, conTituloEnAnotaciones(config), async (...args: unknown[]) => {
      try {
        return await cb(...args);
      } catch (err) {
        console.error("[mcp-tool]", name, err);
        return fail(ERROR_GENERICO);
      }
    })) as unknown as McpServer["registerTool"];
}

export function registerClfTools(server: McpServer, ctx: ClfToolsContext): void {
  const { prisma, user, now } = ctx;
  const tool = wrapRegister(server);
  const supersede = async (): Promise<SupersedeCheck> => ctx.supersedeCheck ?? (await realSupersedeCheck());
  const reveal = user.allowUnpaidOrderClientData === true;
  const albumIds = () => resolvePhotographerAlbumIds(prisma, user.id);

  tool(
    "resumen_de_ventas",
    {
      title: "Resumen de ventas",
      description:
        "Ventas pagadas del período (monto, cantidad de pedidos y ticket promedio) y análisis de conversión: intentos de compra, compras, conversión, abandonos reales y dinero recuperado. Período en días: 1, 7, 30 o 90 (por defecto 7).",
      inputSchema: { dias: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)]).default(7) },
      annotations: ANNOTATIONS,
    },
    async ({ dias }) => {
      const ids = await albumIds();
      const since = new Date(now().getTime() - dias * MS_DIA);
      const ventas = ids.length > 0 ? await q.paidSales(prisma, ids, since) : { count: 0, total: 0 };
      if (ventas.count === 0) return ok(emptyText("ventas"));
      const conv = await computePhotographerConversionAnalytics(prisma, user.id, dias);
      const ticket = Math.round(ventas.total / ventas.count);
      const c = conv.summary;
      return ok(
        [
          `Últimos ${dias === 1 ? "1 día" : `${dias} días`}: ${formatPesos(ventas.total)} en ${ventas.count} pedidos pagos (ticket promedio ${formatPesos(ticket)}).`,
          `Conversión: ${c.purchaseAttempts} intentos de compra, ${c.completedPurchases} compras, ${c.conversionRatePct}% de conversión.`,
          `Abandonos reales: ${c.realAbandonments}. Recuperado: ${formatPesos(conv.recoveredRevenue.totalArs)}.`,
        ].join("\n"),
      );
    },
  );

  tool(
    "oportunidades_de_venta",
    {
      title: "Oportunidades para vender más",
      description:
        "Hasta 5 oportunidades ordenadas por importancia: álbumes por vencer con poca conversión, pedidos sin pagar acumulados e interesados que todavía no compraron.",
      annotations: ANNOTATIONS,
    },
    async () => {
      const ids = await albumIds();
      if (ids.length === 0) return ok(emptyText("oportunidades"));
      const n = now();
      const [albums, stats30, unpaid7raw, interested] = await Promise.all([
        q.albumsBasic(prisma, ids),
        q.orderStatsByAlbum(prisma, ids, new Date(n.getTime() - 30 * MS_DIA)),
        q.unpaidCountsByAlbum(prisma, ids, new Date(n.getTime() - 7 * MS_DIA)),
        q.interestedNoBuyByAlbum(prisma, ids),
      ]);

      // Sólo se revisa el descarte de superados en álbumes que ya llegan al mínimo de 3.
      const unpaid7 = new Map<number, number>();
      const candidatos = [...unpaid7raw].filter(([, c]) => c >= 3).map(([id]) => id);
      if (candidatos.length > 0) {
        const check = await supersede();
        const pending = await q.unpaidOrdersBatch(prisma, candidatos, new Date(n.getTime() - 7 * MS_DIA), null, 300);
        const vivos = await excludeSuperseded(prisma, pending, check);
        for (const o of vivos) unpaid7.set(o.albumId, (unpaid7.get(o.albumId) ?? 0) + 1);
      }

      const input: OpportunityInput[] = albums.map((a) => {
        const s = stats30.get(a.id);
        return {
          albumId: a.id,
          albumTitle: a.title,
          expiresAt: a.expiresAt,
          started30: s?.started ?? 0,
          paid30: s?.paid ?? 0,
          unpaid7: unpaid7.get(a.id) ?? 0,
          interestedNoBuy: interested.get(a.id) ?? 0,
        };
      });
      const top = rankOpportunities(input, n);
      if (top.length === 0) return ok(emptyText("oportunidades"));
      return ok(top.map((o) => o.text).join("\n"));
    },
  );

  tool(
    "listar_albumes",
    {
      title: "Mis álbumes",
      description:
        "Lista hasta 10 álbumes según su estado (activos, por_vencer en los próximos 7 días, o vencidos), con enlace, días para vencer, pedidos iniciados, pedidos pagos y monto vendido. Para la página siguiente, pasá en `cursor` el valor que indica la respuesta (es el id del último álbum).",
      inputSchema: {
        estado: z.enum(["activos", "por_vencer", "vencidos"]),
        cursor: z.string().optional(),
      },
      annotations: ANNOTATIONS,
    },
    async ({ estado, cursor }) => {
      const cur = parseCursor(cursor);
      if (cur === "invalid") return fail(CURSOR_INVALIDO);
      const ids = await albumIds();
      if (ids.length === 0) return ok(emptyText("albumes"));
      const n = now();
      const rows = await q.albumsPage(prisma, ids, estado, n, cur);
      if (rows.length === 0) return ok(emptyText("albumes"));
      const page = rows.slice(0, q.PAGE_SIZE);
      const stats = await q.orderStatsByAlbum(prisma, page.map((a) => a.id));
      const next = rows.length > q.PAGE_SIZE ? page[page.length - 1].id : null;
      return ok([...page.map((a) => albumLine(a, stats.get(a.id), n)), ...masLinea(next)].join("\n"));
    },
  );

  tool(
    "detalle_album",
    {
      title: "Detalle de un álbum",
      description:
        "Detalle de uno de tus álbumes: enlace, vencimiento, pedidos y ventas, precio digital, packs visibles, interesados que no compraron y si salieron los avisos de vencimiento.",
      inputSchema: { albumId: z.number().int().positive() },
      annotations: ANNOTATIONS,
    },
    async ({ albumId }) => {
      const ids = await albumIds();
      if (!ids.includes(albumId)) return fail(ALBUM_AJENO);
      const a = await q.albumDetailRow(prisma, albumId);
      if (!a) return fail(ALBUM_AJENO);
      const n = now();
      const [stats, extras] = await Promise.all([q.orderStatsByAlbum(prisma, [albumId]), q.albumExtras(prisma, albumId)]);
      const precio =
        a.digitalPhotoPriceCents === null ? "sin precio digital cargado" : `foto digital ${formatPesos(a.digitalPhotoPriceCents)}`;
      const avisos =
        extras.subscribers === 0
          ? "Avisos de vencimiento: nadie se anotó para recibirlos."
          : `Avisos de vencimiento (${extras.subscribers} anotados): 3 semanas ${extras.notified3w}, 2 semanas ${extras.notified2w}, 1 semana ${extras.notified1w} enviados.`;
      return ok(
        [
          albumLine(a, stats.get(albumId), n),
          `Precio: ${precio}. Packs visibles: ${extras.visiblePacks}.`,
          `Interesados que no compraron: ${extras.interestedNoBuy}.`,
          avisos,
        ].join("\n"),
      );
    },
  );

  tool(
    "pedidos_sin_pagar",
    {
      title: "Pedidos sin pagar",
      description:
        "Hasta 10 pedidos pendientes o fallidos de los últimos 30 días que no fueron reemplazados por una compra posterior, con monto, antigüedad y si ya recibieron el recordatorio automático por email. Opcional: `albumId`. Para la página siguiente, pasá en `cursor` el valor que indica la respuesta (es el id del último pedido).",
      inputSchema: { albumId: z.number().int().positive().optional(), cursor: z.string().optional() },
      annotations: ANNOTATIONS,
    },
    async ({ albumId, cursor }) => {
      const cur = parseCursor(cursor);
      if (cur === "invalid") return fail(CURSOR_INVALIDO);
      const ids = await albumIds();
      if (albumId !== undefined && !ids.includes(albumId)) return fail(ALBUM_AJENO);
      if (ids.length === 0) return ok(emptyText("pedidos"));
      const scope = albumId !== undefined ? [albumId] : ids;
      const n = now();
      const since = new Date(n.getTime() - 30 * MS_DIA);
      const check = await supersede();

      const kept: q.UnpaidOrderRow[] = [];
      let before = cur;
      for (let i = 0; i < 5 && kept.length <= q.PAGE_SIZE; i++) {
        const batch = await q.unpaidOrdersBatch(prisma, scope, since, before, 30);
        if (batch.length === 0) break;
        kept.push(...(await excludeSuperseded(prisma, batch, check)));
        before = batch[batch.length - 1].id;
        if (batch.length < 30) break;
      }
      if (kept.length === 0) return ok(emptyText("pedidos"));
      const page = kept.slice(0, q.PAGE_SIZE);
      const next = kept.length > q.PAGE_SIZE ? page[page.length - 1].id : null;
      const lines = page.map((o) => {
        const horas = Math.max(0, Math.floor((n.getTime() - o.createdAt.getTime()) / 3_600_000));
        const edad = horas < 24 ? `hace ${horas} h` : `hace ${Math.floor(horas / 24)} días`;
        const aviso = o.abandonedReminders.length > 0 ? "ya recibió el recordatorio" : "sin recordatorio";
        return `#${o.id} · ${buyerLabel(o, reveal)} · ${formatPesos(o.totalCents)} · ${edad} · ${aviso}`;
      });
      return ok([...lines, ...masLinea(next)].join("\n"));
    },
  );

  tool(
    "ventas_recientes",
    {
      title: "Ventas recientes",
      description:
        "Hasta 10 ventas pagadas del período (1, 7 o 30 días; por defecto 7) con comprador (sólo nombre de pila), monto, álbum y fecha. Para la página siguiente, pasá en `cursor` el valor que indica la respuesta (es el id de la última venta).",
      inputSchema: {
        dias: z.union([z.literal(1), z.literal(7), z.literal(30)]).default(7),
        cursor: z.string().optional(),
      },
      annotations: ANNOTATIONS,
    },
    async ({ dias, cursor }) => {
      const cur = parseCursor(cursor);
      if (cur === "invalid") return fail(CURSOR_INVALIDO);
      const ids = await albumIds();
      if (ids.length === 0) return ok(emptyText("ventas"));
      const since = new Date(now().getTime() - dias * MS_DIA);
      const rows = await q.recentSalesPage(prisma, ids, since, cur);
      if (rows.length === 0) return ok(emptyText("ventas"));
      const page = rows.slice(0, q.PAGE_SIZE);
      const next = rows.length > q.PAGE_SIZE ? page[page.length - 1].id : null;
      const lines = page.map(
        (o) => `#${o.id} · ${buyerLabel(o, reveal)} · ${formatPesos(o.totalCents)} · ${o.album.title} · ${formatFechaAR(o.createdAt)}`,
      );
      return ok([...lines, ...masLinea(next)].join("\n"));
    },
  );
}
