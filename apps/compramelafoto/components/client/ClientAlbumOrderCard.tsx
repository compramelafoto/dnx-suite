"use client";

import { useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import type { ClientAlbumOrderRow } from "@/lib/client-panel/album-orders";

const MAX_THUMBS = 6;

function plural(n: number, uno: string, varios: string): string {
  return n === 1 ? `1 ${uno}` : `${n} ${varios}`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-AR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

function formatARS(n: number): string {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(n);
}

/** Un pedido de álbum o un canje de preventa en la cuenta de la familia. */
export default function ClientAlbumOrderCard({ order }: { order: ClientAlbumOrderRow }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // En álbumes con fotos ocultas la miniatura puede no estar permitida: se saca, sin ícono roto.
  const [failedThumbs, setFailedThumbs] = useState<number[]>([]);

  const thumbs = order.chosenPhotoIds
    .slice(0, MAX_THUMBS)
    .filter((id) => !failedThumbs.includes(id));
  const expired = order.download?.status === "expired";

  async function openPhotos() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${order.orderId}/refresh-download-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      const url = data?.downloadCenterUrl ?? data?.downloadUrl;
      if (!res.ok || !url) {
        setError(data?.error || "No pudimos abrir tus fotos. Probá de nuevo en un rato.");
        return;
      }
      window.location.href = url;
    } catch {
      setError("No pudimos abrir tus fotos. Probá de nuevo en un rato.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h3 className="text-lg font-medium text-[#1a1a1a]">Pedido #{order.orderId}</h3>
            <span className="rounded-full bg-[#10b981]/10 px-3 py-1 text-xs font-medium text-[#10b981]">
              {order.isRedemption ? "Canje confirmado" : "Pagado"}
            </span>
          </div>
          <div className="space-y-1 text-sm text-[#6b7280]">
            <p>
              <span className="font-medium">Álbum:</span> {order.albumTitle}
            </p>
            {order.photographerName ? (
              <p>
                <span className="font-medium">Fotógrafo:</span> {order.photographerName}
              </p>
            ) : null}
            <p>
              <span className="font-medium">Fecha:</span> {formatDate(order.orderCreatedAt)}
            </p>
            {order.printCount > 0 ? (
              <p>
                <span className="font-medium">Para imprimir:</span>{" "}
                {plural(order.printCount, "copia o producto", "copias o productos")}
              </p>
            ) : null}
            {order.digitalCount > 0 ? (
              <p>
                <span className="font-medium">En digital:</span>{" "}
                {plural(order.digitalCount, "foto", "fotos")}
              </p>
            ) : null}
            {order.searchingGift ? (
              <p>
                Estamos buscando tus fotos digitales de regalo con la selfie que subiste. Van a
                aparecer acá.
              </p>
            ) : null}
          </div>

          {thumbs.length > 0 ? (
            <div className="mt-4">
              <p className="mb-2 text-sm font-medium text-[#6b7280]">Fotos elegidas</p>
              <div className="flex flex-wrap gap-2">
                {thumbs.map((id) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={id}
                    src={`/api/photos/${id}/view?albumId=${order.albumId}&mode=thumb`}
                    alt="Foto elegida"
                    loading="lazy"
                    className="h-20 w-20 rounded-lg bg-[#f3f4f6] object-cover"
                    onError={() => setFailedThumbs((prev) => [...prev, id])}
                  />
                ))}
                {order.chosenPhotoIds.length > MAX_THUMBS ? (
                  <span className="flex h-20 w-20 items-center justify-center rounded-lg bg-[#f3f4f6] text-sm text-[#6b7280]">
                    +{order.chosenPhotoIds.length - MAX_THUMBS}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 md:items-end">
          <p className="text-2xl font-medium text-[#1a1a1a] md:text-right">
            {order.isRedemption && order.totalArs === 0
              ? "Incluido en tu pack"
              : formatARS(order.totalArs)}
          </p>
          {order.download ? (
            <>
              <Button
                variant="primary"
                size="md"
                className="w-full whitespace-nowrap md:w-auto"
                disabled={busy || expired}
                onClick={openPhotos}
              >
                {busy
                  ? "Abriendo..."
                  : order.download.downloadCenter
                    ? "Ver mis fotos"
                    : "Descargar fotos"}
              </Button>
              <p className="text-xs text-[#6b7280] md:text-right">
                {expired
                  ? "El período de descarga online finalizó."
                  : `Disponibles hasta el ${order.download.expiresAtLabel}`}
              </p>
            </>
          ) : null}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
        </div>
      </div>
    </Card>
  );
}
