/**
 * Reporte de ventas de una agencia por fotógrafo. Reglas puras, sin base de datos.
 *
 * Cómo se reparte cada pedido pagado:
 * 1. Lo que paga el cliente (`totalCents`) incluye el recargo de la plataforma (`platformCommissionCents`).
 *    Lo que le queda a la agencia es el total menos ese recargo (antes de la comisión de Mercado Pago).
 * 2. Esa parte se reparte entre las líneas del pedido en proporción a lo que pagó el cliente por cada una.
 *    Si el pedido es un pack, sus líneas ya traen el precio prorrateado.
 * 3. Cada línea va al autor de la foto. Al fotógrafo le corresponde su porcentaje sobre lo de sus fotos
 *    digitales. Las impresiones se cuentan, pero no suman a lo que se le paga: incluyen el costo del laboratorio.
 * 4. Las fotos del dueño de la agencia no generan pago (es su propia venta).
 *
 * Todos los montos están en pesos enteros, como el resto de los pedidos de CLF.
 */

export type ReportOrderItem = {
  photoId: number;
  authorUserId: number;
  /** Lo que pagó el cliente por la línea, con recargo incluido. */
  subtotalCents: number;
  productType: "DIGITAL" | "PRINT" | string;
};

export type ReportOrder = {
  id: number;
  createdAt: Date;
  albumId: number;
  totalCents: number;
  platformCommissionCents: number | null;
  items: ReportOrderItem[];
  /** Lo que Mercado Pago ya le depositó directo a cada fotógrafo del equipo (cobro dividido). */
  autoPaid?: Array<{ userId: number; cents: number }>;
};

export type ReportPerson = {
  userId: number;
  name: string;
  /** Porcentaje del fotógrafo en puntos básicos (3000 = 30 %). */
  commissionBps: number;
};

export type PhotographerSalesRow = {
  userId: number;
  name: string;
  isOwner: boolean;
  commissionBps: number;
  photosUploaded: number;
  /** Fotos distintas que se vendieron al menos una vez (digital o impresa). */
  photosSold: number;
  digitalLines: number;
  printLines: number;
  /** Pedidos en los que hay al menos una foto suya. */
  orders: number;
  /** Lo que pagaron los clientes por sus fotos (con recargo). */
  paidByClientsCents: number;
  /** Lo que le queda a la agencia por sus fotos digitales, sin el recargo de la plataforma. */
  digitalNetCents: number;
  /** Lo que le corresponde en total por sus fotos digitales. */
  payableCents: number;
  /** De eso, lo que ya cobró directo por Mercado Pago en el cobro dividido. */
  autoPaidCents: number;
  /** Lo que la agencia todavía le tiene que pagar a mano. */
  pendingCents: number;
};

export type SalesReport = {
  rows: PhotographerSalesRow[];
  totals: {
    orders: number;
    paidByClientsCents: number;
    platformCommissionCents: number;
    agencyNetCents: number;
    payableCents: number;
    autoPaidCents: number;
    pendingCents: number;
  };
};

/** Reparte `amount` en partes enteras proporcionales a `weights`, sin perder ni sumar pesos. */
export function allocateProportionally(amount: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  const base = sum > 0 ? safe : safe.map(() => 1);
  const total = sum > 0 ? sum : base.length;
  const exact = base.map((w) => (amount * w) / total);
  const floors = exact.map((x) => Math.floor(x));
  let rest = amount - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0 && order.length > 0; k = (k + 1) % order.length, rest -= 1) {
    floors[order[k].i] += 1;
  }
  return floors;
}

export function buildSalesReport(args: {
  ownerUserId: number;
  people: ReportPerson[];
  orders: ReportOrder[];
  /** Fotos subidas por autor en el período (para la columna «Subió»). */
  uploadsByUser: Map<number, number>;
}): SalesReport {
  const people = new Map(args.people.map((p) => [p.userId, p]));
  type Acc = PhotographerSalesRow & { soldIds: Set<number>; orderIds: Set<number> };
  const acc = new Map<number, Acc>();
  const rowFor = (userId: number): Acc => {
    let r = acc.get(userId);
    if (!r) {
      const p = people.get(userId);
      const isOwner = userId === args.ownerUserId;
      r = {
        userId,
        name: p?.name ?? `Fotógrafo #${userId}`,
        isOwner,
        commissionBps: isOwner ? 0 : p?.commissionBps ?? 0,
        photosUploaded: args.uploadsByUser.get(userId) ?? 0,
        photosSold: 0,
        digitalLines: 0,
        printLines: 0,
        orders: 0,
        paidByClientsCents: 0,
        digitalNetCents: 0,
        payableCents: 0,
        autoPaidCents: 0,
        pendingCents: 0,
        soldIds: new Set(),
        orderIds: new Set(),
      };
      acc.set(userId, r);
    }
    return r;
  };

  // Todos los del equipo aparecen, aunque no hayan vendido.
  for (const p of args.people) rowFor(p.userId);
  for (const userId of args.uploadsByUser.keys()) rowFor(userId);

  let paidTotal = 0;
  let commissionTotal = 0;
  for (const order of args.orders) {
    if (order.items.length === 0) continue;
    const commission = Math.max(0, Math.min(order.totalCents, order.platformCommissionCents ?? 0));
    const agencyNet = order.totalCents - commission;
    paidTotal += order.totalCents;
    commissionTotal += commission;
    const nets = allocateProportionally(
      agencyNet,
      order.items.map((it) => it.subtotalCents)
    );
    order.items.forEach((it, idx) => {
      const r = rowFor(it.authorUserId);
      r.soldIds.add(it.photoId);
      r.orderIds.add(order.id);
      r.paidByClientsCents += it.subtotalCents;
      if (it.productType === "PRINT") {
        r.printLines += 1;
      } else {
        r.digitalLines += 1;
        r.digitalNetCents += nets[idx];
      }
    });
    for (const p of order.autoPaid ?? []) {
      if (p.cents > 0 && p.userId !== args.ownerUserId) rowFor(p.userId).autoPaidCents += p.cents;
    }
  }

  const rows: PhotographerSalesRow[] = [...acc.values()].map(({ soldIds, orderIds, ...r }) => {
    const payableCents = r.isOwner ? 0 : Math.round((r.digitalNetCents * r.commissionBps) / 10_000);
    return {
      ...r,
      photosSold: soldIds.size,
      orders: orderIds.size,
      payableCents,
      pendingCents: Math.max(0, payableCents - r.autoPaidCents),
    };
  });
  rows.sort((a, b) => b.paidByClientsCents - a.paidByClientsCents || b.photosUploaded - a.photosUploaded || a.name.localeCompare(b.name));

  return {
    rows,
    totals: {
      orders: args.orders.filter((o) => o.items.length > 0).length,
      paidByClientsCents: paidTotal,
      platformCommissionCents: commissionTotal,
      agencyNetCents: paidTotal - commissionTotal,
      payableCents: rows.reduce((s, r) => s + r.payableCents, 0),
      autoPaidCents: rows.reduce((s, r) => s + r.autoPaidCents, 0),
      pendingCents: rows.reduce((s, r) => s + r.pendingCents, 0),
    },
  };
}

/** Rango de fechas en hora de Argentina (UTC-3, sin horario de verano). `desde` y `hasta` en AAAA-MM-DD, ambos incluidos. */
export function parseArgentinaDateRange(
  desde: string | null,
  hasta: string | null,
  now = new Date()
): { from: Date; to: Date; desde: string; hasta: string } {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const todayAr = new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  const h = hasta && re.test(hasta) ? hasta : todayAr;
  const defaultFrom = new Date(Date.parse(`${h}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  let d = desde && re.test(desde) ? desde : defaultFrom;
  if (d > h) d = h;
  return {
    from: new Date(`${d}T03:00:00.000Z`),
    to: new Date(Date.parse(`${h}T03:00:00.000Z`) + 86_400_000),
    desde: d,
    hasta: h,
  };
}
