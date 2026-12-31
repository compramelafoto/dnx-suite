"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import {
  computeOrdersAnalyticsSnapshot,
  formatAnalyticsMoney,
  formatAnalyticsPct,
  type OrdersRankingRow,
} from "./orders-analytics-helpers";
import type { PhotographerOrderRow } from "./photographer-order-types";
import {
  ANALYTICS_PERIOD_OPTIONS,
  arDayKey,
  filterOrdersForAnalytics,
  listAnalyticsAlbums,
  resolveAnalyticsRange,
  type AnalyticsAlbumFilter,
  type AnalyticsPeriod,
} from "./orders-analytics-filters";

type OrdersAnalyticsWorkspaceProps = {
  orders: PhotographerOrderRow[];
  className?: string;
  /** Muestra los filtros de álbum y período (pantalla de estadísticas, con todos los pedidos). */
  withFilters?: boolean;
};

type AlbumRankingTab = "active" | "history";

/** Top de álbumes: los que siguen a la venta y, aparte, el historial de los vencidos. */
function AlbumRanking({
  active,
  history,
  currency,
}: {
  active: OrdersRankingRow[];
  history: OrdersRankingRow[];
  currency: string;
}) {
  const [tab, setTab] = useState<AlbumRankingTab>("active");
  const tabs: { value: AlbumRankingTab; label: string }[] = [
    { value: "active", label: "Activos" },
    { value: "history", label: `Historial${history.length > 0 ? ` (${history.length})` : ""}` },
  ];
  return (
    <RankingList
      title="Top álbumes"
      rows={tab === "active" ? active : history}
      currency={currency}
      emptyLabel={
        tab === "active"
          ? "Sin ventas en álbumes activos."
          : "Todavía no hay álbumes vencidos con ventas."
      }
      headerExtra={
        <div role="tablist" aria-label="Álbumes" className="flex rounded-md bg-gray-100 p-0.5">
          {tabs.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                tab === t.value ? "bg-white text-gray-800 shadow-sm" : "text-gray-500 hover:text-gray-700"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
    />
  );
}

function MercadoPagoWarning() {
  return (
    <div
      role="note"
      className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900"
    >
      <strong className="font-semibold">Importante:</strong> estos montos no descuentan los recargos de
      Mercado Pago (comisión por cobro, cuotas y retenciones). Lo que te acredita Mercado Pago puede ser
      menor.
    </div>
  );
}

function AnalyticsFiltersBar({
  orders,
  album,
  setAlbum,
  period,
  setPeriod,
  from,
  setFrom,
  to,
  setTo,
}: {
  orders: PhotographerOrderRow[];
  album: AnalyticsAlbumFilter;
  setAlbum: (v: AnalyticsAlbumFilter) => void;
  period: AnalyticsPeriod;
  setPeriod: (v: AnalyticsPeriod) => void;
  from: string;
  setFrom: (v: string) => void;
  to: string;
  setTo: (v: string) => void;
}) {
  const { albums, hasDirectPrints } = useMemo(() => listAnalyticsAlbums(orders), [orders]);
  const activeAlbums = albums.filter((a) => a.active);
  const historyAlbums = albums.filter((a) => !a.active);
  const fieldClass =
    "h-9 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#c27b3d]/30 min-w-0";
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-gray-100 bg-white p-3">
      <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400">Álbum</span>
        <select
          className={fieldClass}
          value={String(album)}
          onChange={(e) => {
            const v = e.target.value;
            setAlbum(v === "all" || v === "prints" ? v : Number(v));
          }}
        >
          <option value="all">Todos los álbumes</option>
          {hasDirectPrints ? <option value="prints">Impresiones directas (sin álbum)</option> : null}
          {activeAlbums.length > 0 ? (
            <optgroup label="Álbumes activos">
              {activeAlbums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </optgroup>
          ) : null}
          {historyAlbums.length > 0 ? (
            <optgroup label="Historial (vencidos)">
              {historyAlbums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      <label className="flex min-w-0 basis-44 flex-col gap-1">
        <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400">Período</span>
        <select
          className={fieldClass}
          value={period}
          onChange={(e) => setPeriod(e.target.value as AnalyticsPeriod)}
        >
          {ANALYTICS_PERIOD_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {period === "custom" ? (
        <>
          <label className="flex min-w-0 basis-36 flex-col gap-1">
            <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400">Desde</span>
            <input type="date" className={fieldClass} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex min-w-0 basis-36 flex-col gap-1">
            <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400">Hasta</span>
            <input type="date" className={fieldClass} value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </>
      ) : null}
    </div>
  );
}

function describeSelection(
  period: AnalyticsPeriod,
  albumLabel: string | null,
  range: { fromDay: string | null; toDay: string | null }
): string {
  const fmt = (d: string) => d.split("-").reverse().join("/");
  const periodLabel =
    period === "custom"
      ? range.fromDay || range.toDay
        ? `${range.fromDay ? fmt(range.fromDay) : "…"} al ${range.toDay ? fmt(range.toDay) : "hoy"}`
        : "todas las fechas"
      : (ANALYTICS_PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? "").toLowerCase();
  return `${albumLabel ?? "Todos los álbumes"} · ${periodLabel === "todo" ? "todas las fechas" : periodLabel}`;
}

const CHART_HEIGHT = 192;
const CHART_TOOLTIP_STYLE = {
  borderRadius: 8,
  border: "1px solid #f1f5f9",
  fontSize: 11,
  boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
};

function KpiCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
}) {
  return (
    <div className="flex min-h-[84px] flex-col justify-between rounded-lg border border-gray-100 bg-white p-3 min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400 leading-tight">{label}</p>
      <div className="mt-2">
        <p className={cn("text-xl font-semibold leading-none tabular-nums", accent ?? "text-gray-900")}>
          {value}
        </p>
        {hint ? (
          <p className="mt-1 text-[10px] text-gray-400 leading-snug hidden sm:block">{hint}</p>
        ) : null}
      </div>
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-gray-100 bg-white p-3 min-w-0", className)}>
      <div className="mb-2">
        <h3 className="text-xs font-semibold text-gray-800">{title}</h3>
        {subtitle ? <p className="text-[10px] text-gray-400 mt-0.5">{subtitle}</p> : null}
      </div>
      {children}
    </div>
  );
}

function ChartFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full min-w-0" style={{ height: CHART_HEIGHT }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

function RankingList({
  title,
  rows,
  currency,
  emptyLabel,
  headerExtra,
}: {
  title: string;
  rows: OrdersRankingRow[];
  currency: string;
  emptyLabel: string;
  headerExtra?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-100 bg-white p-3 min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="text-xs font-semibold text-gray-800">{title}</h3>
        {headerExtra}
      </div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-gray-400">{emptyLabel}</p>
      ) : (
        <ol className="space-y-1.5">
          {rows.map((row, index) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-2 rounded-md bg-gray-50/70 px-2 py-1.5"
            >
              <div className="min-w-0 flex items-center gap-2">
                <span className="text-[10px] font-medium text-gray-400 tabular-nums w-3 shrink-0">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p
                    className="text-[11px] font-medium leading-snug text-gray-800 line-clamp-2 break-words"
                    title={row.label}
                  >
                    {row.label}
                  </p>
                  <p className="text-[10px] text-gray-400 tabular-nums">
                    {row.count} ped.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-medium text-gray-700 tabular-nums shrink-0">
                {formatAnalyticsMoney(row.revenue, currency)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default function OrdersAnalyticsWorkspace({
  orders,
  className,
  withFilters = false,
}: OrdersAnalyticsWorkspaceProps) {
  const [album, setAlbum] = useState<AnalyticsAlbumFilter>("all");
  const [period, setPeriod] = useState<AnalyticsPeriod>("all");
  const [from, setFrom] = useState<string>(() => arDayKey(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState<string>(() => arDayKey(new Date()));

  const filters = useMemo(() => ({ album, period, from, to }), [album, period, from, to]);
  const range = useMemo(() => resolveAnalyticsRange(filters), [filters]);
  const visibleOrders = useMemo(
    () =>
      withFilters
        ? filterOrdersForAnalytics(orders, filters)
        : orders.filter((o) => !o.isDemo),
    [orders, filters, withFilters]
  );
  const snapshot = useMemo(
    () => computeOrdersAnalyticsSnapshot(visibleOrders, Date.now(), withFilters ? range : undefined),
    [visibleOrders, withFilters, range]
  );
  const { kpis } = snapshot;

  const albumLabel = useMemo(() => {
    if (album === "all") return null;
    if (album === "prints") return "Impresiones directas";
    const found = orders.find((o) => o.albumId === album);
    return found?.albumTitle?.trim() || `Álbum #${album}`;
  }, [album, orders]);

  const salesTitle = !withFilters
    ? "Ventas · 7 días"
    : snapshot.salesGrouping === "month"
      ? "Ventas por mes"
      : "Ventas por día";

  return (
    <section className={cn("w-full min-w-0 space-y-3", className)}>
      <div>
        <h2 className="text-sm font-semibold text-gray-800">
          {withFilters ? "Estadísticas de ventas" : "Analítica operativa"}
        </h2>
        <p className="text-[11px] text-gray-400 mt-0.5">
          {withFilters
            ? describeSelection(period, albumLabel, range)
            : "Resumen de tus últimos pedidos · gráfico de 7 días"}
        </p>
      </div>

      {withFilters ? (
        <AnalyticsFiltersBar
          orders={orders}
          album={album}
          setAlbum={setAlbum}
          period={period}
          setPeriod={setPeriod}
          from={from}
          setFrom={setFrom}
          to={to}
          setTo={setTo}
        />
      ) : null}

      <MercadoPagoWarning />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2">
        <KpiCard
          label="Neto"
          value={formatAnalyticsMoney(kpis.netRevenue, kpis.currency)}
          hint="Lo tuyo, sin la comisión"
          accent="text-emerald-700"
        />
        <KpiCard
          label="Neto + comisión"
          value={formatAnalyticsMoney(kpis.netPlusFee, kpis.currency)}
          hint={`Comisión: ${formatAnalyticsMoney(kpis.platformFee, kpis.currency)}`}
        />
        <KpiCard label="Pedidos pagos" value={String(kpis.paidOrders)} hint="Confirmados" />
        <KpiCard
          label="Ticket promedio"
          value={formatAnalyticsMoney(kpis.averageTicket, kpis.currency)}
          hint="Neto por pedido pago"
        />
        <KpiCard
          label="Descargas"
          value={String(kpis.downloadsCompleted)}
          hint="Clientes que bajaron"
          accent="text-sky-700"
        />
        <KpiCard
          label="% digital / impresión"
          value={`${formatAnalyticsPct(kpis.digitalPct)} / ${formatAnalyticsPct(kpis.printPct)}`}
          hint="Mix aprox."
          accent="text-sky-700"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        <ChartCard title={salesTitle} subtitle="Neto acreditado">
          <ChartFrame>
            <BarChart data={snapshot.dailySales} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f8fafc" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={44} />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                formatter={(value, name) => [
                  name === "revenue"
                    ? formatAnalyticsMoney(Number(value), kpis.currency)
                    : value,
                  name === "revenue" ? "Neto" : "Pedidos",
                ]}
              />
              <Bar dataKey="revenue" fill="#c27b3d" radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ChartFrame>
        </ChartCard>

        <ChartCard title="Por tipo" subtitle="Pedidos pagos">
          <div style={{ height: CHART_HEIGHT }}>
            {snapshot.ordersByType.length === 0 ? (
              <EmptyChart message="Sin pedidos pagos." />
            ) : (
              <ChartFrame>
                <BarChart
                  data={snapshot.ordersByType}
                  layout="vertical"
                  margin={{ top: 0, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f8fafc" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="type"
                    width={64}
                    tick={{ fontSize: 10, fill: "#94a3b8" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={14}>
                    {snapshot.ordersByType.map((entry) => (
                      <Cell key={entry.type} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartFrame>
            )}
          </div>
        </ChartCard>

        <ChartCard title="Descargas" subtitle="Hechas vs pendientes">
          <div style={{ height: CHART_HEIGHT }}>
            {snapshot.downloadsChart.length === 0 ? (
              <EmptyChart message="Sin descargas disponibles." />
            ) : (
              <ChartFrame>
                <PieChart>
                  <Pie
                    data={snapshot.downloadsChart}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={68}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {snapshot.downloadsChart.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                </PieChart>
              </ChartFrame>
            )}
          </div>
        </ChartCard>

        <ChartCard title="Digital vs impresión" subtitle="Mix de ventas">
          <div style={{ height: CHART_HEIGHT }}>
            {snapshot.fulfillmentMix.length === 0 ? (
              <EmptyChart message="Sin mix de formatos." />
            ) : (
              <ChartFrame>
                <PieChart>
                  <Pie
                    data={snapshot.fulfillmentMix}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={68}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {snapshot.fulfillmentMix.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                </PieChart>
              </ChartFrame>
            )}
          </div>
        </ChartCard>
      </div>

      {snapshot.activityChart.length > 0 ? (
        <ChartCard title="Impresión y videos" subtitle="Pedidos pagos">
          <ChartFrame>
            <BarChart data={snapshot.activityChart} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f8fafc" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={28} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={40}>
                {snapshot.activityChart.map((entry) => (
                  <Cell key={entry.name} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ChartFrame>
        </ChartCard>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        <div className="rounded-lg border border-gray-100 bg-white p-3">
          <h3 className="text-xs font-semibold text-gray-800 mb-2">Insights</h3>
          <ul className="space-y-1.5">
            {snapshot.insights.map((insight) => (
              <li
                key={insight.id}
                className="flex items-start gap-2 rounded-md bg-gray-50/70 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-gray-800">{insight.title}</p>
                  <p className="mt-0.5 text-[10px] text-gray-500 leading-relaxed">{insight.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2">
          <RankingList
            title="Top eventos"
            rows={snapshot.topEvents}
            currency={kpis.currency}
            emptyLabel="Sin ventas por evento."
          />
          <AlbumRanking
            active={snapshot.topAlbums}
            history={snapshot.historyAlbums}
            currency={kpis.currency}
          />
          <RankingList
            title="Top tipos"
            rows={snapshot.topSaleTypes}
            currency={kpis.currency}
            emptyLabel="Sin tipos de venta."
          />
        </div>
      </div>
    </section>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center px-3 text-center text-[11px] text-gray-400">
      {message}
    </div>
  );
}
