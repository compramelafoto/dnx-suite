"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import AgencyPageFrame from "@/components/agencies/AgencyPageFrame";
import type { MemberPhotos } from "@/lib/agencies/member-photos";

const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

function Miniatura({ id, albumId, vendida }: { id: number; albumId: number; vendida?: boolean }) {
  return (
    <figure className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/photos/${id}/view?albumId=${albumId}&mode=thumb`}
        alt={`Foto ${id}`}
        loading="lazy"
        className="aspect-square w-full rounded-lg bg-gray-100 object-cover"
      />
      {vendida && (
        <figcaption className="absolute left-1 top-1 rounded-full bg-green-700 px-2 py-0.5 text-xs font-medium text-white">Vendida</figcaption>
      )}
    </figure>
  );
}

/** Sólo lectura: el miembro mira sus fotos y sus ventas, pero no puede borrar ni cambiar nada. */
export default function MisFotosAgenciaPage() {
  const { agencyId } = useParams<{ agencyId: string }>();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<MemberPhotos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/fotografo/agencias/mis-agencias/${agencyId}/mis-fotos?pagina=${page}`, { credentials: "include" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!active) return;
        if (r.ok) setData(d);
        else setError(d.error || "No pudimos cargar tus fotos.");
      })
      .catch(() => active && setError("No pudimos cargar tus fotos."));
    return () => {
      active = false;
    };
  }, [agencyId, page]);

  return (
    <AgencyPageFrame title="Mis fotos y ventas" subtitle="Las fotos que subiste a esta agencia y cuáles se vendieron. Es sólo para mirar: no se pueden borrar ni cambiar desde acá.">
      <div className="space-y-6">
        <Link className="text-sm underline" href="/fotografo/agencias/mis-agencias">Volver a Mis agencias</Link>
        {error && <Card>{error}</Card>}
        {!data && !error && <Card>Cargando…</Card>}
        {data && (
          <>
            <Card className="space-y-3">
              <h2 className="text-lg font-medium">Tus ventas ({data.sales.length}{data.sales.length >= 100 ? "+" : ""})</h2>
              {data.sales.length === 0 && <p className="text-sm text-[#6b7280]">Todavía no se vendió ninguna foto tuya.</p>}
              {data.sales.map((s) => (
                <div key={s.orderId} className="space-y-2 rounded-xl border p-3">
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    <span>{fecha(s.createdAt)} · pedido #{s.orderId}</span>
                    <span className="font-medium">Te corresponde {pesos(s.payableCents)}</span>
                  </div>
                  <p className="text-xs text-[#6b7280]">
                    {s.autoPaidCents > 0
                      ? `Mercado Pago te mandó ${pesos(s.autoPaidCents)} directo a tu cuenta, menos su comisión.`
                      : "Te lo paga la agencia."}
                  </p>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                    {s.photoIds.map((id) => <Miniatura key={id} id={id} albumId={s.albumId} />)}
                  </div>
                </div>
              ))}
            </Card>
            <Card className="space-y-3">
              <h2 className="text-lg font-medium">Tus fotos ({data.total})</h2>
              {data.total === 0 && <p className="text-sm text-[#6b7280]">Todavía no subiste fotos.</p>}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {data.photos.map((p) => <Miniatura key={p.id} id={p.id} albumId={p.albumId} vendida={p.sold} />)}
              </div>
              {data.pages > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <Button size="sm" variant="outline" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Más nuevas</Button>
                  <span className="text-sm">Página {data.page} de {data.pages}</span>
                  <Button size="sm" variant="outline" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>Más viejas</Button>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </AgencyPageFrame>
  );
}
