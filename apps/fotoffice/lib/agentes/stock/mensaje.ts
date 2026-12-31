import type { TecladoTelegram } from "../../telegram/api";
import { montoCobranza } from "../cobranzas/mensaje";
import { escaparHtml } from "../periodista/mensaje";

/**
 * Lo que dice la propuesta de compra del agente STOCK cuando pasa por Daniel (spec
 * 2026-12-31-agente-stock-y-compras, etapa 4). Módulo PURO: lo usan el resolver, las vencidas y
 * la tarjeta de «Mi día». Las cantidades están siempre en unidades de stock.
 * Botones: `st:a:<id>` Aprobar y `st:d:<id>` Descartar (para corregir se responde al mensaje).
 */

/** Una propuesta en revisión: la tiene Sabi o la tiene Daniel. */
export const ESTADOS_COMPRA_ABIERTOS = ["PENDIENTE_SABI", "PENDIENTE_DANIEL"] as const;
export type EstadoCompraAbierta = (typeof ESTADOS_COMPRA_ABIERTOS)[number];

/** Con qué `refId` se anotan los mensajes de una propuesta de compra (el aviso a Sabi y los de Daniel). */
export const refCompra = (id: string) => `compra:${id}`;

/** `compra:<id>` → el id de la propuesta (null si no es de una compra). */
export function idDeRefCompra(refId: string): string | null {
  const [tipo, id, ...resto] = refId.split(":");
  return tipo === "compra" && id && resto.length === 0 ? id : null;
}

export const TEXTOS_COMPRA = {
  aprobadaParaSabi: "Daniel aprobó la compra: hacé el pedido",
  pidioCambios: (nota: string) => `Daniel pidió cambios en la compra: ${nota}`,
  vencidaParaDaniel: "Sabi no la revisó a tiempo: te llega tal cual.",
  comoCorregir: "Para corregir, respondé este mensaje con lo que hay que cambiar.",
  noExiste: "No encontré esa compra.",
  yaResuelta: "Esta compra ya se resolvió.",
  soloDesdeDaniel: "Esta compra todavía la está revisando Sabi: no se puede aprobar ni corregir.",
  faltaNota: "Escribí qué hay que cambiar.",
  sinRenglones: "No quedan renglones para comprar.",
  noSePuedeCambiar: "La compra ya no está en revisión: no se puede cambiar.",
  noEsTuya: "Esto ya no está a tu cargo.",
  cantidadInvalida: "La cantidad tiene que ser un número entero, de 1 para arriba.",
  productoInvalido: "Ese producto no es del espacio o no lleva control de stock.",
  aprobada: "✅ Compra aprobada. Le avisé a Sabi que haga el pedido.",
  corregida: "✏️ Listo: la compra volvió a Sabi con tu nota.",
  descartada: "❌ Compra descartada.",
  mandada: "Listo: se la mandé a Daniel.",
  cambiado: "Listo.",
  respondeSabi: "Para cambiar la compra, entrá a tu «Mi día».",
  noAprobada: "La compra todavía no está aprobada: no se puede marcar como pedida.",
  pedidoMarcado: "Listo: quedó como pedido.",
  yaPedido: "Ya estaba marcado como pedido.",
  noSePide: "Listo: ése no se pide.",
  yaNoSePedia: "Ya estaba marcado que no se pide.",
  yaLlego: "Eso ya llegó.",
} as const;

/** La tarea de «Mi día» para la responsable de Stock cuando lo pedido no llegó a tiempo. */
export const tituloRecordarPedido = (producto: string, fecha: string) => `Preguntar si llegó: ${producto} (pedido el ${fecha})`;

/** El aviso a Daniel cuando, después del recordatorio, sigue sin llegar (texto plano: hay que escaparlo para HTML). */
export const avisoPedidoSinLlegar = (producto: string, fecha: string) => `${producto} se pidió el ${fecha} y todavía no llegó.`;

/** Lo agregado a mano por Sabi lleva este porqué. */
export const PORQUE_DE_SABI = "Lo agregó Sabi";

/** «1 unidad», «12 unidades» (siempre en unidades de stock). */
export function cantidadConUnidad(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? "unidad" : "unidades"}`;
}

export type RenglonParaTotal = { cantidad: number; costoArs: number | null; estado?: string };

/**
 * Lo que cuesta lo que queda para comprar (los renglones PROPUESTO): costo cargado × cantidad.
 * Los que no tienen costo no suman y se cuentan en `sinCosto`.
 */
export function totalEstimado(renglones: readonly RenglonParaTotal[]): { pesos: number; sinCosto: number } {
  let centavos = 0;
  let sinCosto = 0;
  for (const r of renglones) {
    if (r.estado !== undefined && r.estado !== "PROPUESTO") continue;
    if (r.costoArs === null || !Number.isFinite(r.costoArs)) {
      sinCosto++;
      continue;
    }
    centavos += Math.round(r.costoArs * 100) * r.cantidad;
  }
  return { pesos: centavos / 100, sinCosto };
}

/** «Total estimado: $12.500 (1 sin costo cargado)». */
export function textoTotal(t: { pesos: number; sinCosto: number }): string {
  return `Total estimado: ${montoCobranza(t.pesos)}${t.sinCosto > 0 ? ` (${t.sinCosto} sin costo cargado)` : ""}`;
}

export type DatosMensajeCompra = {
  urgente: boolean;
  renglones: { nombre: string; cantidad: number; costoArs: number | null }[];
  /** Sabi no la mandó en su plazo: le llega a Daniel tal cual. */
  vencida?: boolean;
};

/** El mensaje de Telegram a Daniel con lo que queda para comprar (sólo los renglones PROPUESTO). */
export function mensajeCompraParaDaniel(d: DatosMensajeCompra): string {
  const titulo = d.urgente ? "🚨 <b>Compra urgente para aprobar</b>" : "🛒 <b>Propuesta de compra para aprobar</b>";
  return [
    ...(d.vencida ? [TEXTOS_COMPRA.vencidaParaDaniel, ""] : []),
    titulo,
    "",
    ...d.renglones.map((r) => `• ${escaparHtml(r.nombre)}: ${cantidadConUnidad(r.cantidad)}`),
    "",
    textoTotal(totalEstimado(d.renglones)),
    "",
    `<i>${TEXTOS_COMPRA.comoCorregir}</i>`,
  ].join("\n");
}

export function tecladoDeCompra(id: string): TecladoTelegram {
  return {
    inline_keyboard: [[
      { text: "✅ Aprobar", callback_data: `st:a:${id}` },
      { text: "❌ Descartar", callback_data: `st:d:${id}` },
    ]],
  };
}

/** El botón «Ver en Mi día» (null sin la dirección de la app). */
export function tecladoVerMiDia(base: string | null): TecladoTelegram | null {
  return base ? { inline_keyboard: [[{ text: "Ver en Mi día", url: `${base}/mi-dia` }]] } : null;
}

/** `st:a:<id>` / `st:d:<id>` → qué hace Daniel con la compra (null si no es uno de esos). */
export function leerBotonCompra(data: string): { accion: "APROBAR" | "DESCARTAR"; id: string } | null {
  const [prefijo, accion, id, ...resto] = data.split(":");
  if (prefijo !== "st" || !id || resto.length > 0 || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null;
  return accion === "a" ? { accion: "APROBAR", id } : accion === "d" ? { accion: "DESCARTAR", id } : null;
}
