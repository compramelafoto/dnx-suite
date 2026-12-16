/**
 * preparar_recordatorio: Claude deja un BORRADOR de recordatorio para pedidos sin pagar.
 * No envía nada. El fotógrafo lo revisa, lo edita y lo envía (o lo descarta) en su panel.
 * Claude sólo maneja números de pedido: nunca recibe el correo de los compradores.
 */
import { defineTool, type BotTool } from "@repo/dnx-bot";
import { z } from "zod";
import type { Clasificacion } from "@/lib/claude-reminders/reglas";
import {
  describirOmitidos,
  DIAS_VIGENCIA_BORRADOR,
  limpiarMensaje,
  MAX_CARACTERES,
  MAX_PEDIDOS_POR_BORRADOR,
} from "@/lib/claude-reminders/reglas";
import type { ResultadoPreparar } from "@/lib/claude-reminders/servicio";

export type RecordatorioDeps = {
  issuer: () => string;
  evaluar: (fotografoId: number, ids: number[]) => Promise<Clasificacion>;
  preparar: (fotografoId: number, ids: number[], mensaje: string) => Promise<ResultadoPreparar>;
};

export const recordatorioDeps: RecordatorioDeps = {
  issuer: () =>
    (process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.compramelafoto.com").replace(/\/+$/, ""),
  evaluar: async (fotografoId, ids) => {
    const [{ prisma }, s] = await Promise.all([import("@/lib/prisma"), import("@/lib/claude-reminders/servicio")]);
    return s.evaluarPedidos(prisma as never, fotografoId, ids, new Date());
  },
  preparar: async (fotografoId, ids, mensaje) => {
    const [{ prisma }, s] = await Promise.all([import("@/lib/prisma"), import("@/lib/claude-reminders/servicio")]);
    return s.prepararBorrador(prisma as never, fotografoId, ids, mensaje, new Date());
  },
};

const lista = (ids: number[]) => ids.map((id) => `#${id}`).join(", ");

export function prepararRecordatorioTool(deps: RecordatorioDeps = recordatorioDeps): BotTool {
  return defineTool({
    name: "preparar_recordatorio",
    description: `Prepara un BORRADOR de recordatorio por correo para pedidos sin pagar (con los números de pedido que da pedidos_sin_pagar). No envía nada: el fotógrafo lo revisa, lo puede corregir y lo envía o lo descarta en su panel de ComprameLaFoto. El \`mensaje\` es un texto general y corto (hasta ${MAX_CARACTERES} caracteres) que sirve para todos: ComprameLaFoto agrega solo el saludo con el nombre, el botón «Terminar mi compra» y el enlace para no recibir más. Sin enlaces (se quitan) ni datos personales. Se omiten solos los pedidos que no corresponden (pagados, viejos, ya recordados, con recordatorio automático de hace menos de 24 horas, o de personas que pidieron no recibir más).`,
    kind: "write",
    input: z.strictObject({
      pedidos: z
        .array(z.number().int().positive())
        .min(1)
        .max(MAX_PEDIDOS_POR_BORRADOR)
        .describe("Números de pedido (sin el #)"),
      mensaje: z.string().trim().min(10).max(2000).describe("Texto del recordatorio, sin saludo ni enlaces"),
    }),
    describe: async ({ pedidos, mensaje }, actor) => {
      const c = await deps.evaluar(actor.userId, pedidos);
      if (c.aptos.length === 0) {
        throw new Error(`Ninguno de esos pedidos puede recibir un recordatorio ahora: ${describirOmitidos(c.omitidos)}.`);
      }
      const texto = limpiarMensaje(mensaje);
      return [
        `Dejar en tu panel un borrador de recordatorio para ${c.aptos.length === 1 ? "el pedido" : `${c.aptos.length} pedidos`} ${lista(c.aptos)}.`,
        c.omitidos.length ? `Se omiten: ${describirOmitidos(c.omitidos)}.` : "",
        `Texto: «${texto}».`,
        `No se envía nada todavía: lo revisás y lo enviás vos desde ${deps.issuer()}/fotografo/recordatorios. El borrador vence en ${DIAS_VIGENCIA_BORRADOR} días.`,
      ]
        .filter(Boolean)
        .join(" ");
    },
    run: async ({ pedidos, mensaje }, actor) => {
      const r = await deps.preparar(actor.userId, pedidos, mensaje);
      if (!r.ok) return { ok: false, message: r.error };
      const enlace = `${deps.issuer()}/fotografo/recordatorios/${r.borradorId}`;
      return {
        ok: true,
        message: [
          `Listo, dejé el borrador para ${r.clasificacion.aptos.length === 1 ? "1 pedido" : `${r.clasificacion.aptos.length} pedidos`}. Todavía no se envió nada.`,
          r.clasificacion.omitidos.length ? `Omití: ${describirOmitidos(r.clasificacion.omitidos)}.` : "",
          `Para revisarlo y enviarlo: ${enlace}`,
        ]
          .filter(Boolean)
          .join("\n"),
        data: { borradorId: r.borradorId },
      };
    },
  });
}
