import type { OrderStatus } from "@/lib/prisma";
import { formatConversionArs } from "../conversion-analytics";

const TZ = "America/Argentina/Buenos_Aires";
const MS_POR_DIA = 86_400_000;

export type EmptyTextKind = "ventas" | "albumes" | "pedidos" | "oportunidades";

const EMPTY_TEXTS: Record<EmptyTextKind, string> = {
  ventas: "Todavía no tenés ventas en este período.",
  albumes: "No encontré álbumes con ese filtro.",
  pedidos: "No hay pedidos sin pagar en este momento.",
  oportunidades: "Por ahora no veo oportunidades claras. Todo en orden.",
};

/**
 * Nombre visible del comprador. Nunca devuelve email, teléfono ni apellido.
 * Un pedido no pagado sólo muestra el nombre si `revealUnpaid` es true.
 */
export function buyerLabel(
  order: { id: number; buyerName: string | null; status: OrderStatus },
  revealUnpaid: boolean,
): string {
  const fallback = `Pedido #${order.id}`;
  if (order.status !== "PAID" && !revealUnpaid) return fallback;

  const nombre = order.buyerName?.trim() ?? "";
  // «Pérez, Ana» no permite saber cuál parte es el nombre: no se muestra nada.
  if (!nombre || nombre.includes(",")) return fallback;

  const primera = nombre
    .split(/\s+/)[0]
    .replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");
  if (!/\p{L}/u.test(primera) || primera.includes("@") || /\d/.test(primera)) {
    return fallback;
  }
  return primera;
}

/** Monto en pesos sin espacio tras el «$» (es-AR usa un espacio no separable). */
export function formatPesos(amount: number): string {
  return formatConversionArs(amount).replace(/\$\s/, () => "$");
}

/** Por ejemplo «15/12 14:30», en hora de Buenos Aires. */
export function formatFechaAR(d: Date): string {
  const partes = new Intl.DateTimeFormat("es-AR", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);

  const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  // Algunos motores devuelven "24" para medianoche con hour12: false.
  const hora = parte("hour") === "24" ? "00" : parte("hour");
  return `${parte("day")}/${parte("month")} ${hora}:${parte("minute")}`;
}

/** Días enteros que faltan hasta `d` (redondeado hacia arriba; negativo si ya pasó). */
export function daysUntil(d: Date, now: Date): number {
  return Math.ceil((d.getTime() - now.getTime()) / MS_POR_DIA);
}

export function emptyText(kind: EmptyTextKind): string {
  return EMPTY_TEXTS[kind];
}

/** Sólo el día y el mes, por ejemplo «15/12», en hora de Buenos Aires. */
export function formatDiaAR(d: Date): string {
  return formatFechaAR(d).split(" ")[0];
}

/** «hace un momento», «hace 5 min», «hace 2 h», «hace 3 días»; «sin uso todavía» si no hay fecha. */
export function formatHaceCuanto(d: Date | null, now: Date): string {
  if (!d) return "sin uso todavía";
  const min = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60_000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `hace ${dias} ${dias === 1 ? "día" : "días"}`;
}

/** «Claude» si el nombre registrado lo contiene; si no, el nombre tal cual. */
export function connectionLabel(clientName: string): string {
  return /claude/i.test(clientName) ? "Claude" : clientName;
}
