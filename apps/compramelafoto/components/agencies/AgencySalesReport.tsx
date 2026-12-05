"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";

type Row = {
  userId: number; name: string; isOwner: boolean; commissionBps: number; photosUploaded: number; photosSold: number;
  digitalLines: number; printLines: number; orders: number; paidByClientsCents: number; digitalNetCents: number; payableCents: number;
  autoPaidCents?: number; pendingCents?: number;
};
type Sale = {
  orderId: number; createdAt: string; albumId: number; albumTitle: string; buyerName: string | null; totalCents: number;
  photos: Array<{ photoId: number; authorName: string; productType: string }>;
};
type Data = {
  desde: string; hasta: string; rows: Row[]; sales: Sale[];
  totals: { orders: number; paidByClientsCents: number; platformCommissionCents: number; agencyNetCents: number; payableCents: number; autoPaidCents?: number; pendingCents?: number };
};

const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const pct = (bps: number) => `${(bps / 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;
const fechaAr = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function csv(data: Data): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    ["Fotógrafo", "Porcentaje", "Fotos subidas", "Fotos vendidas", "Pedidos", "Pagaron los clientes", "Le queda a la agencia (digital)", "Le corresponde", "Ya cobró por Mercado Pago", "Falta pagarle"].map(esc).join(";"),
    ...data.rows.map((r) =>
      [r.name + (r.isOwner ? " (dueño)" : ""), r.isOwner ? "-" : pct(r.commissionBps), r.photosUploaded, r.photosSold, r.orders, r.paidByClientsCents, r.digitalNetCents, r.payableCents, r.autoPaidCents ?? 0, r.pendingCents ?? r.payableCents]
        .map(esc)
        .join(";")
    ),
  ];
  return "﻿" + lines.join("\n");
}

/** Lo que Diego pidió: ver qué saca y qué vende cada fotógrafo, quién compró y cuánto le toca pagar a cada uno. */
export default function AgencySalesReport() {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [author, setAuthor] = useState<string>("");

  const load = useCallback(async (d?: string, h?: string) => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams();
    if (d) qs.set("desde", d);
    if (h) qs.set("hasta", h);
    try {
      const res = await fetch(`/api/fotografo/agencias/mi-agencia/reporte?${qs}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "No pudimos armar el reporte.");
      setData(json);
      setDesde(json.desde);
      setHasta(json.hasta);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const sales = useMemo(
    () => (data?.sales ?? []).filter((s) => !author || s.photos.some((p) => p.authorName === author)),
    [data, author]
  );

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-xl font-medium text-[#1a1a1a]">Ventas por fotógrafo</h2>
        <p className="text-sm text-[#6b7280]">
          Lo que subió y vendió cada uno en los álbumes de la agencia, y cuánto le corresponde. Los montos son antes de la comisión de Mercado Pago.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Desde<input type="date" className="mt-1 block rounded-xl border px-3 py-2" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="text-sm">Hasta<input type="date" className="mt-1 block rounded-xl border px-3 py-2" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <Button size="sm" disabled={loading} onClick={() => load(desde, hasta)}>{loading ? "Cargando..." : "Ver"}</Button>
        {data && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const blob = new Blob([csv(data)], { type: "text/csv;charset=utf-8" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `ventas-por-fotografo-${data.desde}-al-${data.hasta}.csv`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Descargar planilla
          </Button>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Pedidos", String(data.totals.orders)],
              ["Pagaron los clientes", pesos(data.totals.paidByClientsCents)],
              ["Comisión de la plataforma", pesos(data.totals.platformCommissionCents)],
              ["Le queda a la agencia", pesos(data.totals.agencyNetCents)],
              ...((data.totals.autoPaidCents ?? 0) > 0 ? [["Ya cobró el equipo directo", pesos(data.totals.autoPaidCents ?? 0)]] : []),
              ["Falta pagarle al equipo", pesos(data.totals.pendingCents ?? data.totals.payableCents)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-gray-50 p-3">
                <p className="text-xs text-[#6b7280]">{label}</p>
                <p className="text-lg font-medium">{value}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-[#6b7280]">
                  <th className="py-2 pr-3">Fotógrafo</th>
                  <th className="py-2 pr-3 text-right">Subió</th>
                  <th className="py-2 pr-3 text-right">Vendió</th>
                  <th className="py-2 pr-3 text-right">Pedidos</th>
                  <th className="py-2 pr-3 text-right">Pagaron</th>
                  <th className="py-2 pr-3 text-right">Falta pagarle</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.userId} className="border-b last:border-0">
                    <td className="py-2 pr-3">
                      <button className="text-left underline-offset-2 hover:underline" onClick={() => setAuthor(author === r.name ? "" : r.name)}>
                        {r.name}
                      </button>
                      <span className="ml-1 text-xs text-[#6b7280]">{r.isOwner ? "(vos)" : pct(r.commissionBps)}</span>
                    </td>
                    <td className="py-2 pr-3 text-right">{r.photosUploaded}</td>
                    <td className="py-2 pr-3 text-right">
                      {r.photosSold}
                      {r.photosUploaded > 0 && (
                        <span className="ml-1 text-xs text-[#6b7280]">({Math.round((r.photosSold / r.photosUploaded) * 100)} %)</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right">{r.orders}</td>
                    <td className="py-2 pr-3 text-right">{pesos(r.paidByClientsCents)}</td>
                    <td className="py-2 pr-3 text-right font-medium">
                      {r.isOwner ? "—" : pesos(r.pendingCents ?? r.payableCents)}
                      {!r.isOwner && (r.autoPaidCents ?? 0) > 0 && (
                        <span className="block text-xs font-normal text-[#6b7280]">ya cobró {pesos(r.autoPaidCents ?? 0)} directo</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[#6b7280]">
            «Falta pagarle» es su porcentaje sobre lo que le queda a la agencia por sus fotos digitales, menos lo que ya cobró directo por Mercado Pago (si tiene su cuenta conectada al cobro dividido). Las impresiones se cuentan como vendidas pero no suman, porque incluyen el costo del laboratorio.
            Tocá un nombre para ver sólo sus ventas.
          </p>

          <div className="space-y-3">
            <h3 className="text-base font-medium">
              Ventas {author ? `con fotos de ${author}` : "del período"} ({sales.length}{data.sales.length >= 200 ? "+" : ""})
            </h3>
            {sales.length === 0 && <p className="text-sm text-[#6b7280]">No hay ventas en estas fechas.</p>}
            {sales.map((s) => (
              <div key={s.orderId} className="space-y-2 rounded-xl border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <strong>{s.buyerName || "Cliente sin nombre"}</strong> · {fechaAr(s.createdAt)} · {s.albumTitle}
                  </span>
                  <span className="font-medium">{pesos(s.totalCents)} · pedido #{s.orderId}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {s.photos
                    .filter((p) => !author || p.authorName === author)
                    .map((p, i) => (
                      <figure key={`${p.photoId}-${i}`} className="w-20">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/photos/${p.photoId}/view?albumId=${s.albumId}&mode=thumb`}
                          alt={`Foto ${p.photoId}`}
                          loading="lazy"
                          className="h-20 w-20 rounded-lg object-cover"
                        />
                        <figcaption className="truncate text-[10px] text-[#6b7280]">
                          {p.productType === "PRINT" ? "Impresa · " : ""}
                          {p.authorName}
                        </figcaption>
                      </figure>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
