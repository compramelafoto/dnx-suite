/**
 * Finanzas › Por evento: lo que entra y lo que sale de cada evento (pedido con fecha de evento).
 * Módulo PURO (sin base): lo usan la pantalla `/informes/eventos`, el bloque «Entra y sale» de la
 * ficha del pedido y sus pruebas. Todo se suma en centavos enteros y se devuelve en pesos.
 *
 * - Entra: las cuotas del plan (lo vendido). Cobrado = lo imputado; falta = el saldo.
 * - Sale: las cuentas a pagar del pedido. Pagada = con pago vigente.
 * - Ganancia prevista = vendido − todos los costos. Ganancia hasta hoy = cobrado − costos pagados.
 * - Vendido = el total del pedido; si es cero (pedidos traídos de Alboom), la suma de sus cuotas.
 * - «Pendientes» mira el último año: lo anterior (casi todo de Alboom) se cuenta aparte.
 */
import type { EstadoCuota } from "@/lib/pedidos/constantes";
import { pesosPedido as pesos } from "@/lib/pedidos/pantalla";
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";

export type TonoDinero = "ok" | "atrasado" | "pendiente" | "neutro";

export type LineaDinero = {
  clave: string;
  texto: string;
  importe: number;
  /** «cobrada», «venció el 28/11», «vence el 10/12», «pagado», «sin fecha». */
  detalle: string;
  tono: TonoDinero;
};

export type CuotaEvento = {
  id: string;
  position: number;
  /** "aaaa-mm-dd". */
  dueDate: string;
  amountArs: number;
  saldo: number;
  estado: EstadoCuota;
};

export type CuentaEvento = {
  id: string;
  concepto: string;
  proveedor: string | null;
  importe: number;
  /** "aaaa-mm-dd" o null. */
  vence: string | null;
  pagada: boolean;
};

export type DineroDelEvento = {
  vendido: number;
  cobrado: number;
  faltaCobrar: number;
  vencidoCobrar: number;
  costos: number;
  pagado: number;
  faltaPagar: number;
  vencidoPagar: number;
  gananciaPrevista: number;
  gananciaHastaHoy: number;
  entra: LineaDinero[];
  sale: LineaDinero[];
};

/** "2026-11-28" → "28/11". Con `hoy` de otro año, con el año: "28/11/2025". */
export function diaYMes(ymd: string, hoy?: string): string {
  const [a, m, d] = ymd.split("-");
  return hoy && hoy.slice(0, 4) !== a ? `${d}/${m}/${a}` : `${d}/${m}`;
}

function nombreDeCuota(position: number, cantidad: number): string {
  if (cantidad === 1) return "Pago único";
  if (position === 1) return `Seña (1 de ${cantidad})`;
  return `Cuota ${position} de ${cantidad}`;
}

export function lineaDeCuota(c: CuotaEvento, cantidad: number, hoy: string): LineaDinero {
  const texto = nombreDeCuota(c.position, cantidad);
  const base = { clave: c.id, texto, importe: c.amountArs };
  if (c.estado === "CANCELADA") return { ...base, detalle: "cancelada", tono: "neutro" };
  if (c.estado === "PAGADA") return { ...base, detalle: "cobrada", tono: "ok" };
  const parcial = c.estado === "PARCIAL" || aCentavos(c.saldo) < aCentavos(c.amountArs);
  const falta = parcial ? ` · faltan ${pesos(c.saldo)}` : "";
  if (c.dueDate < hoy) return { ...base, detalle: `venció el ${diaYMes(c.dueDate, hoy)}${falta}`, tono: "atrasado" };
  if (c.dueDate === hoy) return { ...base, detalle: `vence hoy${falta}`, tono: "pendiente" };
  return { ...base, detalle: `vence el ${diaYMes(c.dueDate, hoy)}${falta}`, tono: "pendiente" };
}

export function lineaDeCuenta(c: CuentaEvento, hoy: string): LineaDinero {
  const texto = c.proveedor ? `${c.concepto} (${c.proveedor})` : c.concepto;
  const base = { clave: c.id, texto, importe: c.importe };
  if (c.pagada) return { ...base, detalle: "pagado", tono: "ok" };
  if (c.vence === null) return { ...base, detalle: "sin fecha", tono: "pendiente" };
  if (c.vence < hoy) return { ...base, detalle: `venció el ${diaYMes(c.vence, hoy)}`, tono: "atrasado" };
  if (c.vence === hoy) return { ...base, detalle: "vence hoy", tono: "pendiente" };
  return { ...base, detalle: `vence el ${diaYMes(c.vence, hoy)}`, tono: "pendiente" };
}

/**
 * Lo que entra y sale de un evento. `vendido` y `cobrado` son los del plan del pedido (el total
 * puede no coincidir con la suma de las cuotas si el plan está descuadrado; manda el total).
 */
export function dineroDelEvento(
  d: { vendido: number; cobrado: number; cancelado: boolean; cuotas: readonly CuotaEvento[]; cuentas: readonly CuentaEvento[] },
  hoy: string,
): DineroDelEvento {
  // Los pedidos traídos de Alboom tienen el total en cero y el importe real en sus cuotas.
  const sumaCuotas = d.cuotas.reduce((a, c) => a + (c.estado === "CANCELADA" ? 0 : aCentavos(c.amountArs)), 0);
  const vendido = d.cancelado ? 0 : aCentavos(d.vendido) > 0 ? aCentavos(d.vendido) : sumaCuotas;
  const cobrado = aCentavos(d.cobrado);
  let vencidoCobrar = 0;
  if (!d.cancelado) {
    for (const c of d.cuotas) if (c.estado === "VENCIDA" || (c.estado === "PARCIAL" && c.dueDate < hoy)) vencidoCobrar += aCentavos(c.saldo);
  }
  let costos = 0;
  let pagado = 0;
  let vencidoPagar = 0;
  for (const c of d.cuentas) {
    const v = aCentavos(c.importe);
    costos += v;
    if (c.pagada) pagado += v;
    else if (c.vence !== null && c.vence < hoy) vencidoPagar += v;
  }
  const cuotas = [...d.cuotas].sort((a, b) => a.position - b.position);
  const cuentas = [...d.cuentas].sort((a, b) => (a.vence ?? "9999").localeCompare(b.vence ?? "9999") || a.concepto.localeCompare(b.concepto, "es"));
  return {
    vendido: desdeCentavos(vendido),
    cobrado: desdeCentavos(cobrado),
    faltaCobrar: desdeCentavos(Math.max(0, vendido - cobrado)),
    vencidoCobrar: desdeCentavos(vencidoCobrar),
    costos: desdeCentavos(costos),
    pagado: desdeCentavos(pagado),
    faltaPagar: desdeCentavos(costos - pagado),
    vencidoPagar: desdeCentavos(vencidoPagar),
    gananciaPrevista: desdeCentavos(vendido - costos),
    gananciaHastaHoy: desdeCentavos(cobrado - pagado),
    entra: cuotas.map((c) => lineaDeCuota(c, cuotas.length, hoy)),
    sale: cuentas.map((c) => lineaDeCuenta(c, hoy)),
  };
}

export type TotalesPorEvento = {
  eventos: number;
  vendido: number;
  cobrado: number;
  costos: number;
  pagado: number;
  gananciaPrevista: number;
  faltaCobrar: number;
  vencidoCobrar: number;
  conVencido: number;
  faltaPagar: number;
};

export function totalesPorEvento(filas: readonly DineroDelEvento[]): TotalesPorEvento {
  const t = { vendido: 0, cobrado: 0, costos: 0, pagado: 0, faltaCobrar: 0, vencidoCobrar: 0, faltaPagar: 0, conVencido: 0 };
  for (const f of filas) {
    t.vendido += aCentavos(f.vendido);
    t.cobrado += aCentavos(f.cobrado);
    t.costos += aCentavos(f.costos);
    t.pagado += aCentavos(f.pagado);
    t.faltaCobrar += aCentavos(f.faltaCobrar);
    t.vencidoCobrar += aCentavos(f.vencidoCobrar);
    t.faltaPagar += aCentavos(f.faltaPagar);
    if (aCentavos(f.vencidoCobrar) > 0) t.conVencido++;
  }
  return {
    eventos: filas.length,
    vendido: desdeCentavos(t.vendido),
    cobrado: desdeCentavos(t.cobrado),
    costos: desdeCentavos(t.costos),
    pagado: desdeCentavos(t.pagado),
    gananciaPrevista: desdeCentavos(t.vendido - t.costos),
    faltaCobrar: desdeCentavos(t.faltaCobrar),
    vencidoCobrar: desdeCentavos(t.vencidoCobrar),
    conVencido: t.conVencido,
    faltaPagar: desdeCentavos(t.faltaPagar),
  };
}

/** Porcentaje de ganancia sobre lo vendido, redondeado; null si no se vendió nada. */
export function porcentajeDeGanancia(ganancia: number, vendido: number): number | null {
  const v = aCentavos(vendido);
  if (v <= 0) return null;
  return Math.round((aCentavos(ganancia) * 100) / v);
}

/** Vistas de la pantalla: un mes (por fecha del evento) o todos los que tienen algo pendiente. */
export const VISTAS_POR_EVENTO = ["mes", "pendientes"] as const;
export type VistaPorEvento = (typeof VISTAS_POR_EVENTO)[number];

export function vistaPorEvento(v: unknown): VistaPorEvento {
  return v === "pendientes" ? "pendientes" : "mes";
}

/** Días hacia atrás que miran «Con algo por cobrar o pagar» y lo atrasado del cronograma. */
export const DIAS_PENDIENTES_RECIENTES = 365;

/** ¿Queda algo por cobrar o por pagar? */
export function tienePendiente(f: Pick<DineroDelEvento, "faltaCobrar" | "faltaPagar">): boolean {
  return aCentavos(f.faltaCobrar) > 0 || aCentavos(f.faltaPagar) > 0;
}

