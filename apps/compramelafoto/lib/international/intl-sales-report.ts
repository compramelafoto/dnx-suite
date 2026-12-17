/**
 * Cuentas del panel «Ventas internacionales» (Admin). Funciones puras: reciben los pedidos
 * pagados en otra moneda y los movimientos en dólares del libro de créditos, y devuelven
 * los totales en USD, por país, por fotógrafo y por mes.
 *
 * Cómo se cuenta:
 * - Venta en USD: el total que pagó el cliente (moneda local) pasado a dólares con la misma
 *   cotización que se usó para cobrar la comisión. Si el pedido no tiene comisión registrada,
 *   se usa la cotización más reciente y el pedido queda marcado para revisar.
 * - Comisión de DNX: los movimientos COMMISSION (lo que se descontó del saldo de cada fotógrafo).
 * - Adelantos (préstamo de saldo de entrada): movimientos ADVANCE. Se devuelven con la primera
 *   recarga (ADVANCE_REPAID guarda lo devuelto en la nota), salvo a los primeros 50 que venden,
 *   a quienes se les regala (ADVANCE_GIFTED, mismo formato de nota).
 * - Dinero real que entró a DNX: las recargas por PayPal (PURCHASE en USD, lo pagado está en la nota).
 */
import { storedToMajor } from "./money";
import { getCountry } from "./countries";

export type IntlSaleOrder = {
  id: number;
  currency: string;
  totalStored: number;
  createdAt: Date;
  ownerUserId: number | null;
};

export type IntlUsdMovement = {
  userId: number;
  type: string;
  amountMinor: number;
  orderId: number | null;
  fxUnitsPerUsd: string | null;
  note: string | null;
  createdAt: Date;
};

export type IntlOwner = { id: number; name: string | null; email: string; countryCode: string | null };

export type IntlSalesRow = {
  key: string;
  label: string;
  orders: number;
  /** Total cobrado en la moneda local (sólo si todas las ventas de la fila son de la misma moneda). */
  localStored: number | null;
  localCurrency: string | null;
  salesUsdCents: number;
  commissionUsdCents: number;
};

export type IntlSalesReport = {
  orders: number;
  salesUsdCents: number;
  commissionUsdCents: number;
  /** Adelantos de entrada entregados (préstamo inicial de saldo). */
  advancesGivenUsdCents: number;
  advancesCount: number;
  advancesRepaidUsdCents: number;
  /** Adelantos regalados por la promoción «primeros 50» (no se devuelven). */
  advancesGiftedUsdCents: number;
  advancesGiftedCount: number;
  /** Lo que pagaron los fotógrafos por PayPal (dinero real que entró). */
  topupsPaidUsdCents: number;
  topupsCount: number;
  /** Lo que se cargó a mano (bonos, compensaciones, ajustes). */
  adjustmentsUsdCents: number;
  /** Pedidos pagados sin comisión registrada (se usó la cotización más reciente). */
  ordersWithoutCommission: number[];
  byCountry: IntlSalesRow[];
  byPhotographer: IntlSalesRow[];
  byMonth: IntlSalesRow[];
};

/** Monto guardado en moneda local → centavos de USD (redondeo normal: es un informe). */
export function localStoredToUsdCents(stored: number, currency: string, unitsPerUsd: number): number {
  if (!(unitsPerUsd > 0)) return 0;
  return Math.round((storedToMajor(stored, currency) / unitsPerUsd) * 100);
}

function noteNumber(note: string | null, key: string): number | null {
  if (!note) return null;
  try {
    const v = (JSON.parse(note) as Record<string, unknown>)[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** Mes AAAA-MM en hora argentina. */
export function argentinaMonth(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
  }).format(d);
}

type Acc = Omit<IntlSalesRow, "localStored" | "localCurrency"> & { locals: Map<string, number> };

function bump(map: Map<string, Acc>, key: string, label: string, currency: string, stored: number, usd: number, comm: number) {
  const row = map.get(key) ?? { key, label, orders: 0, salesUsdCents: 0, commissionUsdCents: 0, locals: new Map() };
  row.orders += 1;
  row.salesUsdCents += usd;
  row.commissionUsdCents += comm;
  row.locals.set(currency, (row.locals.get(currency) ?? 0) + stored);
  map.set(key, row);
}

function finish(map: Map<string, Acc>): IntlSalesRow[] {
  return [...map.values()].map(({ locals, ...r }) => {
    const only = locals.size === 1 ? [...locals.entries()][0] : null;
    return { ...r, localCurrency: only ? only[0] : null, localStored: only ? only[1] : null };
  });
}

export function buildIntlSalesReport(input: {
  orders: IntlSaleOrder[];
  /** Movimientos USD del período (todos los tipos). */
  movements: IntlUsdMovement[];
  owners: IntlOwner[];
  /** Cotización más reciente por moneda, para los pedidos sin comisión registrada. */
  latestUnitsPerUsd: Record<string, number | undefined>;
}): IntlSalesReport {
  const commissionByOrder = new Map<number, IntlUsdMovement>();
  let advancesGivenUsdCents = 0;
  let advancesCount = 0;
  let advancesRepaidUsdCents = 0;
  let advancesGiftedUsdCents = 0;
  let advancesGiftedCount = 0;
  let topupsPaidUsdCents = 0;
  let topupsCount = 0;
  let adjustmentsUsdCents = 0;

  for (const m of input.movements) {
    switch (m.type) {
      case "COMMISSION":
        if (m.orderId != null) commissionByOrder.set(m.orderId, m);
        break;
      case "COMMISSION_REFUND":
        // Pedido devuelto: ya no está entre los pagados, así que su comisión tampoco se cuenta.
        break;
      case "ADVANCE":
        advancesGivenUsdCents += m.amountMinor;
        advancesCount += 1;
        break;
      case "ADVANCE_REPAID":
        advancesRepaidUsdCents += noteNumber(m.note, "repaidUsdCents") ?? 0;
        break;
      case "ADVANCE_GIFTED":
        advancesGiftedUsdCents += noteNumber(m.note, "repaidUsdCents") ?? 0;
        advancesGiftedCount += 1;
        break;
      case "PURCHASE":
        topupsPaidUsdCents += noteNumber(m.note, "paidUsdCents") ?? m.amountMinor;
        topupsCount += 1;
        break;
      default:
        adjustmentsUsdCents += m.amountMinor;
    }
  }

  const owners = new Map(input.owners.map((o) => [o.id, o]));
  const byCountry = new Map<string, Acc>();
  const byPhotographer = new Map<string, Acc>();
  const byMonth = new Map<string, Acc>();
  const ordersWithoutCommission: number[] = [];
  let salesUsdCents = 0;
  let commissionUsdCents = 0;

  for (const o of input.orders) {
    const comm = commissionByOrder.get(o.id);
    const units = comm?.fxUnitsPerUsd ? Number(comm.fxUnitsPerUsd) : input.latestUnitsPerUsd[o.currency];
    if (!comm) ordersWithoutCommission.push(o.id);
    const usd = units ? localStoredToUsdCents(o.totalStored, o.currency, units) : 0;
    const commUsd = comm ? Math.abs(comm.amountMinor) : 0;
    salesUsdCents += usd;
    commissionUsdCents += commUsd;

    const owner = o.ownerUserId != null ? owners.get(o.ownerUserId) : undefined;
    const country = getCountry(owner?.countryCode ?? null);
    const countryKey = country?.code ?? `moneda:${o.currency}`;
    const countryLabel = country?.name ?? `Sin país (${o.currency})`;
    bump(byCountry, countryKey, countryLabel, o.currency, o.totalStored, usd, commUsd);
    const pKey = String(o.ownerUserId ?? "—");
    const pLabel = owner ? `#${owner.id} · ${owner.name || owner.email}` : "Sin fotógrafo";
    bump(byPhotographer, pKey, pLabel, o.currency, o.totalStored, usd, commUsd);
    const month = argentinaMonth(o.createdAt);
    bump(byMonth, month, month, o.currency, o.totalStored, usd, commUsd);
  }

  const bySales = (a: IntlSalesRow, b: IntlSalesRow) => b.salesUsdCents - a.salesUsdCents;
  return {
    orders: input.orders.length,
    salesUsdCents,
    commissionUsdCents,
    advancesGivenUsdCents,
    advancesCount,
    advancesRepaidUsdCents,
    advancesGiftedUsdCents,
    advancesGiftedCount,
    topupsPaidUsdCents,
    topupsCount,
    adjustmentsUsdCents,
    ordersWithoutCommission,
    byCountry: finish(byCountry).sort(bySales),
    byPhotographer: finish(byPhotographer).sort(bySales),
    byMonth: finish(byMonth).sort((a, b) => b.key.localeCompare(a.key)),
  };
}

export type IntlSalesPeriod = "mes" | "mes-anterior" | "30d" | "todo";

export const INTL_SALES_PERIODS: { id: IntlSalesPeriod; label: string }[] = [
  { id: "mes", label: "Este mes" },
  { id: "mes-anterior", label: "Mes anterior" },
  { id: "30d", label: "Últimos 30 días" },
  { id: "todo", label: "Desde el inicio" },
];

export function parseIntlSalesPeriod(v: unknown): IntlSalesPeriod {
  return INTL_SALES_PERIODS.some((p) => p.id === v) ? (v as IntlSalesPeriod) : "mes";
}

/** Rango [desde, hasta) del período, con los meses cortados en hora argentina (UTC-3, sin horario de verano). */
export function intlSalesRange(period: IntlSalesPeriod, now: Date): { from: Date | null; to: Date | null } {
  if (period === "todo") return { from: null, to: null };
  if (period === "30d") return { from: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), to: null };
  const [y, m] = argentinaMonth(now).split("-").map(Number);
  const startOf = (year: number, month0: number) => new Date(Date.UTC(year, month0, 1, 3));
  const thisMonth = startOf(y, m - 1);
  if (period === "mes") return { from: thisMonth, to: null };
  return { from: startOf(y, m - 2), to: thisMonth };
}
