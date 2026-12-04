/**
 * Finanzas › Cronograma: lo que entra (cuotas por cobrar) y lo que sale (cuentas por pagar),
 * semana por semana. Módulo PURO (sin base): lo usan la pantalla `/informes/cronograma`, el aviso
 * diario de pagos y sus pruebas. Todo se suma en centavos enteros y se devuelve en pesos.
 *
 * Grupos, en orden: «Atrasado» (vencía antes de hoy), las semanas de lunes a domingo desde la de
 * hoy (la primera empieza hoy) y «Sin fecha» (cuentas a pagar sin vencimiento).
 */
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";
import { diaDeSemana, sumarDias } from "./fechas";
import { diaYMes } from "./por-evento";

export type CobroPendiente = {
  clave: string;
  pedidoId: string;
  numero: string;
  cliente: string;
  evento: string | null;
  /** «Seña (1 de 3)», «Cuota 2 de 3», «Pago único». */
  cuota: string;
  /** "aaaa-mm-dd". */
  fecha: string;
  /** Lo que falta cobrar de la cuota. */
  importe: number;
};

export type PagoPendiente = {
  clave: string;
  pedidoId: string | null;
  numero: string | null;
  concepto: string;
  proveedor: string | null;
  evento: string | null;
  /** "aaaa-mm-dd" o null. */
  fecha: string | null;
  importe: number;
};

export type TipoGrupo = "atrasado" | "semana" | "sinFecha";

export type GrupoCronograma = {
  clave: string;
  tipo: TipoGrupo;
  titulo: string;
  cobros: CobroPendiente[];
  pagos: PagoPendiente[];
  entra: number;
  sale: number;
  neto: number;
};

export type Cronograma = {
  grupos: GrupoCronograma[];
  totalEntra: number;
  totalSale: number;
  /** Último día que cubren las semanas. */
  hasta: string;
  /** Cobros y pagos atrasados de antes de `desde` que quedaron afuera. */
  anteriores: number;
};

export const SEMANAS_CRONOGRAMA = 8;

/** Lunes de la semana del día. */
export function lunesDe(dia: string): string {
  return sumarDias(dia, -diaDeSemana(dia));
}

/** «Esta semana», «Semana que viene» o «del 14/12 al 20/12». */
export function tituloDeSemana(desde: string, hasta: string, indice: number): string {
  if (indice === 0) return `Esta semana (hasta el ${diaYMes(hasta)})`;
  if (indice === 1) return `Semana que viene (${diaYMes(desde)} al ${diaYMes(hasta)})`;
  return `Del ${diaYMes(desde)} al ${diaYMes(hasta)}`;
}

function sumar(lista: readonly { importe: number }[]): number {
  return lista.reduce((a, x) => a + aCentavos(x.importe), 0);
}

function grupo(clave: string, tipo: TipoGrupo, titulo: string, cobros: CobroPendiente[], pagos: PagoPendiente[]): GrupoCronograma {
  const entra = sumar(cobros);
  const sale = sumar(pagos);
  return { clave, tipo, titulo, cobros, pagos, entra: desdeCentavos(entra), sale: desdeCentavos(sale), neto: desdeCentavos(entra - sale) };
}

const porFecha = <T extends { fecha: string | null; importe: number }>(a: T, b: T) =>
  (a.fecha ?? "").localeCompare(b.fecha ?? "") || aCentavos(b.importe) - aCentavos(a.importe);

/**
 * Arma el cronograma. Con `desde`, lo atrasado de antes de ese día queda afuera y se cuenta en
 * `anteriores` (lo viejo traído de Alboom no tapa lo de este año). Lo que vence después de la última semana queda afuera (la pantalla dice
 * hasta cuándo cubre). Los grupos sin movimientos no se devuelven, salvo «Esta semana».
 */
export function armarCronograma(
  d: { cobros: readonly CobroPendiente[]; pagos: readonly PagoPendiente[] },
  hoy: string,
  opciones: { semanas?: number; desde?: string | null } = {},
): Cronograma {
  const semanas = opciones.semanas ?? SEMANAS_CRONOGRAMA;
  const desde = opciones.desde ?? null;
  const lunes = lunesDe(hoy);
  const hasta = sumarDias(lunes, semanas * 7 - 1);
  const viejo = (f: string | null) => desde !== null && f !== null && f < desde;
  const conImporte = <T extends { importe: number }>(x: T) => aCentavos(x.importe) > 0;
  const anteriores = d.cobros.filter((c) => conImporte(c) && viejo(c.fecha)).length + d.pagos.filter((p) => conImporte(p) && viejo(p.fecha)).length;
  const cobros = d.cobros.filter((c) => conImporte(c) && c.fecha <= hasta && !viejo(c.fecha)).sort(porFecha);
  const pagos = d.pagos.filter((p) => conImporte(p) && (p.fecha === null || p.fecha <= hasta) && !viejo(p.fecha)).sort(porFecha);

  const grupos: GrupoCronograma[] = [];
  const atrasadoC = cobros.filter((c) => c.fecha < hoy);
  const atrasadoP = pagos.filter((p) => p.fecha !== null && p.fecha < hoy);
  if (atrasadoC.length + atrasadoP.length > 0) grupos.push(grupo("atrasado", "atrasado", "Atrasado", atrasadoC, atrasadoP));
  for (let i = 0; i < semanas; i++) {
    const desde = i === 0 ? hoy : sumarDias(lunes, i * 7);
    const fin = sumarDias(lunes, i * 7 + 6);
    const c = cobros.filter((x) => x.fecha >= desde && x.fecha <= fin);
    const p = pagos.filter((x) => x.fecha !== null && x.fecha >= desde && x.fecha <= fin);
    if (i === 0 || c.length + p.length > 0) grupos.push(grupo(`semana-${i}`, "semana", tituloDeSemana(sumarDias(lunes, i * 7), fin, i), c, p));
  }
  const sinFecha = pagos.filter((p) => p.fecha === null);
  if (sinFecha.length > 0) grupos.push(grupo("sin-fecha", "sinFecha", "Pagos sin fecha", [], sinFecha));
  return { grupos, totalEntra: desdeCentavos(sumar(cobros)), totalSale: desdeCentavos(sumar(pagos)), hasta, anteriores };
}

export type PagosDelDia = { atrasados: PagoPendiente[]; hoy: PagoPendiente[]; proximos: PagoPendiente[] };

/** Para el aviso diario de pagos: atrasados, los de hoy y los de los próximos `dias` días. */
export function pagosParaAvisar(pagos: readonly PagoPendiente[], hoy: string, dias = 3): PagosDelDia {
  const hasta = sumarDias(hoy, dias);
  const con = pagos.filter((p): p is PagoPendiente & { fecha: string } => p.fecha !== null && aCentavos(p.importe) > 0).sort(porFecha);
  return {
    atrasados: con.filter((p) => p.fecha < hoy),
    hoy: con.filter((p) => p.fecha === hoy),
    proximos: con.filter((p) => p.fecha > hoy && p.fecha <= hasta),
  };
}
