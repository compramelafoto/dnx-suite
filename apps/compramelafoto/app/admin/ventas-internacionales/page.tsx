import Link from "next/link";
import { prisma } from "@/lib/prisma";
import Card from "@/components/ui/Card";
import { excludeTestOrderWhere } from "@/lib/reporting/exclude-test-rows";
import { latestFxRate } from "@/lib/international/fx-store";
import { formatMoney } from "@/lib/international/money";
import { medioDeVentaLabel } from "@/lib/international/intl-medio-label";
import { formatUsdCents } from "@/lib/international/wallet-labels";
import { countAdvanceGifts } from "@/lib/international/wallet-store";
import { ADVANCE_GIFT_LIMIT } from "@/lib/international/pilot";
import {
  buildIntlSalesReport,
  INTL_SALES_PERIODS,
  intlSalesRange,
  parseIntlSalesPeriod,
  type IntlSalesRow,
} from "@/lib/international/intl-sales-report";

export const dynamic = "force-dynamic";

/** Ventas en otras monedas (piloto internacional), pasadas a dólares. Protegida por el layout de admin. */
export default async function AdminVentasInternacionalesPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string }>;
}) {
  const params = await Promise.resolve(searchParams);
  const period = parseIntlSalesPeriod(params?.periodo);
  const { from, to } = intlSalesRange(period, new Date());
  const createdAt = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } : undefined;

  const orders = await prisma.order.findMany({
    where: { ...excludeTestOrderWhere, status: "PAID", currency: { not: "ARS" }, ...(createdAt ? { createdAt } : {}) },
    select: {
      id: true,
      currency: true,
      totalCents: true,
      createdAt: true,
      checkoutPaymentSource: true,
      album: { select: { userId: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const orderIds = orders.map((o) => o.id);
  const movementSelect = {
    userId: true,
    type: true,
    amountMinor: true,
    orderId: true,
    fxUnitsPerUsd: true,
    note: true,
    createdAt: true,
  } as const;
  const [commissions, others] = await Promise.all([
    orderIds.length
      ? prisma.clfCreditMovement.findMany({
          where: { currency: "USD", type: "COMMISSION", orderId: { in: orderIds } },
          select: movementSelect,
        })
      : [],
    prisma.clfCreditMovement.findMany({
      where: { currency: "USD", type: { not: "COMMISSION" }, ...(createdAt ? { createdAt } : {}) },
      select: movementSelect,
    }),
  ]);
  const ownerIds = [...new Set(orders.map((o) => o.album?.userId).filter((id): id is number => id != null))];
  const owners = ownerIds.length
    ? await prisma.user.findMany({
        where: { id: { in: ownerIds } },
        select: { id: true, name: true, email: true, countryCode: true },
      })
    : [];
  const currencies = [...new Set(orders.map((o) => o.currency))];
  const rates = await Promise.all(currencies.map(async (c) => [c, await latestFxRate(c)] as const));
  const latestUnitsPerUsd = Object.fromEntries(
    rates.filter(([, r]) => r).map(([c, r]) => [c, Number(r!.unitsPerUsdBuy)]),
  );

  const report = buildIntlSalesReport({
    orders: orders.map((o) => ({
      id: o.id,
      currency: o.currency,
      totalStored: o.totalCents,
      createdAt: o.createdAt,
      ownerUserId: o.album?.userId ?? null,
    })),
    movements: [...commissions, ...others],
    owners,
    latestUnitsPerUsd,
  });
  // Medio de cobro de cada venta, sacado de los mismos pedidos (sin consultas extra).
  const salesByMedio = new Map<string, number>();
  const mediosByOwner = new Map<string, Set<string>>();
  for (const o of orders) {
    const medio = medioDeVentaLabel(o.checkoutPaymentSource);
    salesByMedio.set(medio, (salesByMedio.get(medio) ?? 0) + 1);
    const ownerKey = String(o.album?.userId ?? "—");
    const set = mediosByOwner.get(ownerKey) ?? new Set<string>();
    set.add(medio);
    mediosByOwner.set(ownerKey, set);
  }
  const medioByPhotographer = new Map(
    [...mediosByOwner].map(([key, set]) => [key, [...set].sort().join(" + ")] as const),
  );
  const advancePending =
    report.advancesGivenUsdCents - report.advancesRepaidUsdCents - report.advancesGiftedUsdCents;
  const giftsTotal = await countAdvanceGifts();

  return (
    <div className="space-y-6 p-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-[#1a1a1a]">Ventas internacionales</h1>
        <p className="text-sm text-[#6b7280]">
          Ventas de fotógrafos de otros países, cobradas en su moneda y pasadas a dólares con la cotización del día de la
          venta. No se suman al tablero en pesos. Saldos y recargas de cada fotógrafo:{" "}
          <Link href="/admin/clf-internacional" className="underline">
            CLF internacional · piloto
          </Link>
          .
        </p>
      </div>

      <nav className="flex flex-wrap gap-2 text-sm">
        {INTL_SALES_PERIODS.map((p) => (
          <Link
            key={p.id}
            href={`/admin/ventas-internacionales?periodo=${p.id}`}
            className={`rounded-full border px-3 py-1 ${p.id === period ? "border-[#1a1a1a] bg-[#1a1a1a] text-white" : "border-[#e5e7eb]"}`}
          >
            {p.label}
          </Link>
        ))}
      </nav>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi title="Ventas" value={String(report.orders)} hint="Pedidos pagados" />
        <Kpi title="Vendido" value={formatUsdCents(report.salesUsdCents)} hint="Lo que pagaron los clientes, en USD" />
        <Kpi
          title="Comisión DNX"
          value={formatUsdCents(report.commissionUsdCents)}
          hint="15 % descontado del saldo de cada fotógrafo"
        />
        <Kpi
          title="Cobrado por PayPal"
          value={formatUsdCents(report.topupsPaidUsdCents)}
          hint={`${report.topupsCount} ${report.topupsCount === 1 ? "recarga" : "recargas"}: dinero que entró a DNX`}
        />
      </div>

      <Card className="space-y-3">
        <h2 className="text-lg font-medium">Adelanto de entrada</h2>
        <p className="text-sm text-[#6b7280]">
          Cada fotógrafo recibe un adelanto de saldo al empezar, para que las primeras comisiones no le pidan pagar nada.
          Lo devuelve con su primera recarga por PayPal. Promoción: a los primeros {ADVANCE_GIFT_LIMIT} que concretan su
          primera venta se les regala y no lo devuelven.
        </p>
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-[#6b7280]">Entregados en el período</dt>
            <dd className="text-base font-medium">
              {formatUsdCents(report.advancesGivenUsdCents)} · {report.advancesCount}{" "}
              {report.advancesCount === 1 ? "fotógrafo" : "fotógrafos"}
            </dd>
          </div>
          <div>
            <dt className="text-[#6b7280]">Devueltos con recargas</dt>
            <dd className="text-base font-medium">{formatUsdCents(report.advancesRepaidUsdCents)}</dd>
          </div>
          <div>
            <dt className="text-[#6b7280]">Regalados (primeros {ADVANCE_GIFT_LIMIT})</dt>
            <dd className="text-base font-medium">
              {formatUsdCents(report.advancesGiftedUsdCents)} · cupo usado {giftsTotal} de {ADVANCE_GIFT_LIMIT}
            </dd>
          </div>
          <div>
            <dt className="text-[#6b7280]">Por devolver</dt>
            <dd className="text-base font-medium">{formatUsdCents(advancePending)}</dd>
          </div>
        </dl>
        {report.adjustmentsUsdCents !== 0 ? (
          <p className="text-sm text-[#6b7280]">
            Ajustes y bonos cargados a mano en el período: {formatUsdCents(report.adjustmentsUsdCents)}.
          </p>
        ) : null}
      </Card>

      {report.ordersWithoutCommission.length ? (
        <Card className="space-y-2 border-amber-300 bg-amber-50">
          <h2 className="text-base font-medium text-amber-900">Ventas sin comisión registrada</h2>
          <p className="text-sm text-amber-900">
            Estos pedidos están pagados pero no se les descontó la comisión. Se valuaron con la cotización más reciente:{" "}
            {report.ordersWithoutCommission.map((id, i) => (
              <span key={id}>
                {i ? ", " : ""}
                <Link href={`/admin/pedidos/${id}`} className="underline">
                  #{id}
                </Link>
              </span>
            ))}
            .
          </p>
        </Card>
      ) : null}

      <RowsTable title="Por país" first="País" rows={report.byCountry} />
      <Card className="space-y-3">
        <h2 className="text-lg font-medium">Por medio de cobro</h2>
        {salesByMedio.size === 0 ? (
          <p className="text-sm text-[#6b7280]">No hay ventas en este período.</p>
        ) : (
          <ul className="text-sm">
            {[...salesByMedio].sort().map(([medio, n]) => (
              <li key={medio}>
                {medio}: {n} {n === 1 ? "venta" : "ventas"}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <RowsTable title="Por fotógrafo" first="Fotógrafo" rows={report.byPhotographer} medios={medioByPhotographer} />
      <RowsTable title="Por mes" first="Mes" rows={report.byMonth} />
    </div>
  );
}

function Kpi({ title, value, hint }: { title: string; value: string; hint: string }) {
  return (
    <Card className="space-y-1">
      <p className="text-sm text-[#6b7280]">{title}</p>
      <p className="text-2xl font-semibold text-[#1a1a1a]">{value}</p>
      <p className="text-xs text-[#6b7280]">{hint}</p>
    </Card>
  );
}

function RowsTable({
  title,
  first,
  rows,
  medios,
}: {
  title: string;
  first: string;
  rows: IntlSalesRow[];
  /** Si viene, agrega la columna «Medio» (por clave de fila). */
  medios?: Map<string, string>;
}) {
  return (
    <Card className="space-y-3 overflow-x-auto">
      <h2 className="text-lg font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-[#6b7280]">No hay ventas en este período.</p>
      ) : (
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-[#6b7280]">
              <th className="py-2">{first}</th>
              <th>Ventas</th>
              <th>En su moneda</th>
              <th>En USD</th>
              <th>Comisión DNX</th>
              {medios ? <th>Medio</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-[#e5e7eb]">
                <td className="break-words py-2">{r.label}</td>
                <td>{r.orders}</td>
                <td>{r.localCurrency != null && r.localStored != null ? formatMoney(r.localStored, r.localCurrency) : "Varias monedas"}</td>
                <td>{formatUsdCents(r.salesUsdCents)}</td>
                <td>{formatUsdCents(r.commissionUsdCents)}</td>
                {medios ? <td>{medios.get(r.key) ?? "—"}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
