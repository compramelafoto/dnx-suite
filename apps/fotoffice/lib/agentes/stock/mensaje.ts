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
  recordatorioParaDaniel: "La compra sigue esperando tu respuesta.",
  descartadaPorSabi: "Sabi descartó la compra de esta semana.",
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

/** Cómo se compra el producto: cuántas unidades de stock trae cada unidad de compra («kit»). */
export type PresentacionCompra = { unidadesPorCompra?: number | null; unidadCompra?: string | null };

const PLURALES: Record<string, string> = { kit: "kits", pack: "packs", paquete: "paquetes", caja: "cajas" };

/**
 * «kit» → «kits», «rollo» → «rollos», «sobre» → «sobres», «pack» → «packs» (regla simple: «s» si
 * termina en vocal, «es» si no). Sólo la primera palabra: «paquete de 100» → «paquetes de 100».
 */
export function pluralUnidadCompra(rotulo: string): string {
  const [primera = "", ...resto] = rotulo.split(" ");
  const conocido = PLURALES[primera.toLowerCase()];
  let plural: string;
  if (!conocido) plural = /[aeiouáéíóú]$/i.test(primera) ? `${primera}s` : `${primera}es`;
  // «Kit» → «Kits»: se respeta la mayúscula inicial.
  else plural = primera === primera.toLowerCase() ? conocido : conocido.charAt(0).toUpperCase() + conocido.slice(1);
  return [plural, ...resto].join(" ");
}

/** «1,5 kits» o «1 kit»: las unidades de compra, con un decimal si no es exacto. */
function enUnidadesDeCompra(cantidad: number, porCompra: number, rotulo: string): string {
  const n = Math.round((cantidad / porCompra) * 10) / 10;
  return `${String(n).replace(".", ",")} ${n === 1 ? rotulo : pluralUnidadCompra(rotulo)}`;
}

/**
 * «1 unidad», «640 unidades» (siempre en unidades de stock). Si el producto se compra por kit o
 * paquete (`unidadesPorCompra` mayor que 1 y un rótulo), lo agrega entre paréntesis:
 * «640 unidades (1 kit)», «960 unidades (1,5 kits)».
 */
export function cantidadConUnidad(cantidad: number, presentacion: PresentacionCompra = {}): string {
  const base = `${cantidad} ${cantidad === 1 ? "unidad" : "unidades"}`;
  const porCompra = presentacion.unidadesPorCompra ?? null;
  const rotulo = presentacion.unidadCompra?.trim();
  if (porCompra === null || !Number.isFinite(porCompra) || porCompra <= 1 || !rotulo) return base;
  // Menos de una décima de unidad de compra («0 kits») no ayuda: queda sólo la cantidad.
  if (Math.round((cantidad / porCompra) * 10) === 0) return base;
  return `${base} (${enUnidadesDeCompra(cantidad, porCompra, rotulo)})`;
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
  renglones: ({ nombre: string; cantidad: number; costoArs: number | null } & PresentacionCompra)[];
  /** Sabi no la mandó en su plazo: le llega a Daniel tal cual. */
  vencida?: boolean;
  /** Venció en manos de Daniel: se le recuerda una vez. */
  recordatorio?: boolean;
};

/** «• Kit Kodak 305: 640 unidades (1 kit)», una línea por renglón (HTML escapado). */
export function lineasDeCompra(renglones: DatosMensajeCompra["renglones"]): string[] {
  return renglones.map((r) => `• ${escaparHtml(r.nombre)}: ${escaparHtml(cantidadConUnidad(r.cantidad, r))}`);
}

/** El mensaje de Telegram a Daniel con lo que queda para comprar (sólo los renglones PROPUESTO). */
export function mensajeCompraParaDaniel(d: DatosMensajeCompra): string {
  const titulo = d.urgente ? "🚨 <b>Compra urgente para aprobar</b>" : "🛒 <b>Propuesta de compra para aprobar</b>";
  return [
    ...(d.vencida ? [TEXTOS_COMPRA.vencidaParaDaniel, ""] : []),
    ...(d.recordatorio ? [TEXTOS_COMPRA.recordatorioParaDaniel, ""] : []),
    titulo,
    "",
    ...lineasDeCompra(d.renglones),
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
