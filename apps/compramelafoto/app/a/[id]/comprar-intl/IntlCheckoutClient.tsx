"use client";

import { useEffect, useState } from "react";
import { readVideoCart } from "@/lib/videos/video-cart-storage";
import { buildIntlCheckoutUrl } from "@/lib/international/intl-gallery";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { DsField } from "@/components/ui/DsField";
import CheckoutTermsAcceptance from "@/components/checkout/CheckoutTermsAcceptance";

export default function IntlCheckoutClient(props: {
  albumId: number;
  albumTitle: string;
  photoIds: number[];
  videos: { id: number; title: string | null; priceLabel: string }[];
  /** Videos del carrito que ya no se pueden comprar (vencidos, sin precio, sacados de la venta). */
  unavailableVideos: number;
  /** La URL ya traía `?videos=`: no hay que completarla con el carrito guardado. */
  videosInUrl: boolean;
  unitLabel: string;
  totalLabel: string;
  canBuy: boolean;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Se puede llegar sin `?videos=` (el botón de la galería de videos lleva a /comprar, que
  // redirige acá): en ese caso se completa la URL con el carrito de videos del navegador.
  useEffect(() => {
    if (props.videosInUrl) return;
    const cart = readVideoCart(props.albumId);
    if (cart.length > 0) window.location.replace(buildIntlCheckoutUrl(props.albumId, props.photoIds, cart));
  }, [props.videosInUrl, props.albumId, props.photoIds]);

  const n = props.photoIds.length;
  const nv = props.videos.length;
  const ready = props.canBuy && email.trim() !== "" && phone.replace(/\D/g, "").length >= 8 && terms;

  async function pagar() {
    setBusy(true);
    setError(null);
    try {
      // Sólo videos: el pedido de fotos exige al menos una foto, así que va por el camino de video.
      const soloVideos = props.photoIds.length === 0;
      const res = await fetch(soloVideos ? `/api/a/${props.albumId}/video-orders` : `/api/a/${props.albumId}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: email.trim(),
          buyerPhone: phone.trim(),
          buyerName: name.trim() || null,
          termsAccepted: true,
          videoIds: props.videos.map((v) => v.id),
          items: props.photoIds.map((id) => ({
            fileKey: `photo:${id}`,
            tipo: "digital",
            size: "DIGITAL",
            quantity: 1,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data?.initPoint === "string") {
        window.location.href = data.initPoint;
        return;
      }
      setError(typeof data?.error === "string" ? data.error : "No pudimos iniciar el pago. Probá de nuevo.");
    } catch {
      setError("No pudimos conectarnos. Revisá tu conexión y probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-semibold text-[#1a1a1a]">
        {nv > 0 && n === 0 ? "Comprar videos" : nv > 0 ? "Comprar fotos y videos" : "Comprar fotos digitales"}
      </h1>
      <Card className="space-y-2">
        <p className="font-medium text-[#1a1a1a] break-words">{props.albumTitle}</p>
        {n > 0 || nv > 0 ? (
          <>
            {n > 0 ? (
              <p className="text-sm text-[#374151]">
                {n} foto{n === 1 ? "" : "s"} · {props.unitLabel} cada una
              </p>
            ) : null}
            {props.videos.map((v) => (
              <p key={v.id} className="text-sm text-[#374151] break-words">
                Video{v.title ? ` «${v.title}»` : ""} · {v.priceLabel}
              </p>
            ))}
            <p className="text-xl font-semibold text-[#1a1a1a]">Total: {props.totalLabel}</p>
          </>
        ) : (
          <p className="text-sm text-[#374151]">No elegiste fotos ni videos. Volvé al álbum y seleccioná lo que quieras.</p>
        )}
        {props.unavailableVideos > 0 ? (
          <p className="text-sm text-red-700">
            {props.unavailableVideos === 1
              ? "Uno de los videos que elegiste ya no está a la venta."
              : `${props.unavailableVideos} de los videos que elegiste ya no están a la venta.`}{" "}
            Volvé al álbum y sacalos del carrito para seguir.
          </p>
        ) : null}
      </Card>

      <Card className="space-y-4">
        <DsField label="Nombre" htmlFor="intl-nombre">
          <Input id="intl-nombre" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </DsField>
        <DsField label={nv > 0 ? "Email (te mandamos el link de descarga acá)" : "Email (te mandamos las fotos acá)"} htmlFor="intl-email">
          <Input id="intl-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </DsField>
        <DsField label="WhatsApp (con código de país)" htmlFor="intl-telefono">
          <Input id="intl-telefono" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        </DsField>
        <CheckoutTermsAcceptance checked={terms} onChange={setTerms} disabled={busy} error={null} />
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <Button variant="secondary" onClick={() => window.history.back()} disabled={busy}>
            ← Volver al álbum
          </Button>
          <Button variant="primary" onClick={pagar} disabled={busy || !ready}>
            {busy ? "Abriendo Mercado Pago…" : "Pagar con Mercado Pago"}
          </Button>
        </div>
      </Card>
    </main>
  );
}
