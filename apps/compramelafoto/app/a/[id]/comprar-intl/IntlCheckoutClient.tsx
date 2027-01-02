"use client";

import { useEffect, useMemo, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { DsField } from "@/components/ui/DsField";
import CheckoutTermsAcceptance from "@/components/checkout/CheckoutTermsAcceptance";
import { readVideoCart } from "@/lib/videos/video-cart-storage";
import { buildIntlCheckoutUrl } from "@/lib/international/intl-gallery";
import { computeIntlTotalsFromSubtotal } from "@/lib/international/intl-order";
import { formatMoney } from "@/lib/international/money";

type PrintOption = { id: number; label: string; size: string | null; unitStored: number; priceLabel: string };
type PickupPoint = { id: number; nombre: string; direccion: string; horario: string | null };

/** Una línea del carrito: una foto en digital o en un tamaño impreso (con copias). */
type Line = { key: number; photoId: number; format: "digital" | number; quantity: number };

const MAX_COPIES = 50;

export default function IntlCheckoutClient(props: {
  albumId: number;
  albumTitle: string;
  currency: string;
  photos: { id: number; thumbUrl: string }[];
  /** Precio del fotógrafo por foto digital (null: el álbum no vende digitales). */
  digitalUnitStored: number | null;
  digitalLabel: string | null;
  printOptions: PrintOption[];
  pickupPoints: PickupPoint[];
  videos: { id: number; title: string | null; priceStored: number; priceLabel: string }[];
  /** Videos del carrito que ya no se pueden comprar (vencidos, sin precio, sacados de la venta). */
  unavailableVideos: number;
  /** La URL ya traía `?videos=`: no hay que completarla con el carrito guardado. */
  videosInUrl: boolean;
  /** Medios con los que puede pagar el comprador (Wompi primero). Con más de uno, tiene que elegir. */
  intlPaymentOptions?: { provider: string; label: string }[];
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paymentOptions = props.intlPaymentOptions ?? [];
  const needsProviderChoice = paymentOptions.length > 1;
  const [provider, setProvider] = useState<string | null>(null);
  // Medio con el que se va a pagar: el elegido o, si hay uno solo, ese.
  const effectiveProvider = needsProviderChoice ? provider : paymentOptions[0]?.provider ?? null;
  // Con Wompi (o sin elegir todavía) el botón no nombra a Mercado Pago.
  const payGeneric = needsProviderChoice || effectiveProvider === "WOMPI_OWN";
  const [pickupId, setPickupId] = useState<number | null>(props.pickupPoints.length === 1 ? props.pickupPoints[0].id : null);

  const firstFormat: Line["format"] | null =
    props.digitalUnitStored != null ? "digital" : props.printOptions[0]?.id ?? null;
  const [lines, setLines] = useState<Line[]>(() =>
    firstFormat == null ? [] : props.photos.map((p, i) => ({ key: i + 1, photoId: p.id, format: firstFormat, quantity: 1 })),
  );
  const [nextKey, setNextKey] = useState(props.photos.length + 1);

  // Se puede llegar sin `?videos=` (el botón de la galería de videos lleva a /comprar, que
  // redirige acá): en ese caso se completa la URL con el carrito de videos del navegador.
  const photoIdsKey = props.photos.map((p) => p.id).join(",");
  useEffect(() => {
    if (props.videosInUrl) return;
    const cart = readVideoCart(props.albumId);
    if (cart.length > 0) {
      const ids = photoIdsKey ? photoIdsKey.split(",").map(Number) : [];
      window.location.replace(buildIntlCheckoutUrl(props.albumId, ids, cart));
    }
  }, [props.videosInUrl, props.albumId, photoIdsKey]);

  const optionById = useMemo(() => new Map(props.printOptions.map((o) => [o.id, o])), [props.printOptions]);
  const thumbById = useMemo(() => new Map(props.photos.map((p) => [p.id, p.thumbUrl])), [props.photos]);

  const subtotalStored =
    lines.reduce((acc, l) => {
      if (l.format === "digital") return acc + (props.digitalUnitStored ?? 0);
      return acc + (optionById.get(l.format)?.unitStored ?? 0) * l.quantity;
    }, 0) + props.videos.reduce((a, v) => a + v.priceStored, 0);
  const totalStored = computeIntlTotalsFromSubtotal(subtotalStored, props.currency).totalStored;

  const hasPrint = lines.some((l) => l.format !== "digital");
  const needsPickupChoice = hasPrint && props.pickupPoints.length > 1 && pickupId == null;
  const hasSomething = lines.length > 0 || props.videos.length > 0;
  const canBuy = hasSomething && props.unavailableVideos === 0 && (props.photos.length === 0 || firstFormat != null);
  const ready =
    canBuy &&
    !needsPickupChoice &&
    (!needsProviderChoice || provider != null) &&
    email.trim() !== "" && phone.replace(/\D/g, "").length >= 8 && terms;

  function update(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function addFormat(photoId: number) {
    const format = props.printOptions[0]?.id ?? "digital";
    setLines((ls) => {
      const lastIdx = ls.map((l) => l.photoId).lastIndexOf(photoId);
      const nueva: Line = { key: nextKey, photoId, format, quantity: 1 };
      return [...ls.slice(0, lastIdx + 1), nueva, ...ls.slice(lastIdx + 1)];
    });
    setNextKey((k) => k + 1);
  }
  function remove(key: number) {
    setLines((ls) => ls.filter((l) => l.key !== key));
  }

  async function pagar() {
    setBusy(true);
    setError(null);
    try {
      // Sólo videos: el pedido de fotos exige al menos una foto, así que va por el camino de video.
      const soloVideos = lines.length === 0;
      const res = await fetch(soloVideos ? `/api/a/${props.albumId}/video-orders` : `/api/a/${props.albumId}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: email.trim(),
          buyerPhone: phone.trim(),
          buyerName: name.trim() || null,
          termsAccepted: true,
          videoIds: props.videos.map((v) => v.id),
          ...(needsProviderChoice && provider ? { intlPaymentProvider: provider } : {}),
          ...(hasPrint && pickupId != null ? { pickupLabContactId: pickupId } : {}),
          items: lines.map((l) =>
            l.format === "digital"
              ? { fileKey: `photo:${l.photoId}`, tipo: "digital", size: "DIGITAL", quantity: 1 }
              : {
                  fileKey: `photo:${l.photoId}`,
                  tipo: "impresa",
                  productId: l.format,
                  size: optionById.get(l.format)?.size ?? null,
                  quantity: l.quantity,
                },
          ),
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

  const hayImpresas = props.printOptions.length > 0;
  const titulo =
    props.photos.length === 0 && props.videos.length > 0
      ? "Comprar videos"
      : props.videos.length > 0
        ? "Comprar fotos y videos"
        : hayImpresas
          ? "Comprar fotos"
          : "Comprar fotos digitales";

  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-semibold text-[#1a1a1a]">{titulo}</h1>
      <Card className="space-y-4">
        <p className="font-medium text-[#1a1a1a] break-words">{props.albumTitle}</p>

        {props.photos.length > 0 && firstFormat == null ? (
          <p className="text-sm text-red-700">Este álbum todavía no tiene precios cargados. Probá más tarde.</p>
        ) : null}

        {lines.length > 0 ? (
          <ul className="space-y-3">
            {lines.map((l) => {
              const opt = l.format === "digital" ? null : optionById.get(l.format);
              return (
                <li key={l.key} className="flex gap-3 border-b border-[#e5e7eb] pb-3 last:border-b-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={thumbById.get(l.photoId)}
                    alt=""
                    className="h-16 w-16 shrink-0 rounded object-cover bg-[#f3f4f6]"
                    loading="lazy"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Select
                      aria-label="Formato de la foto"
                      value={String(l.format)}
                      onChange={(e) =>
                        update(l.key, { format: e.target.value === "digital" ? "digital" : Number(e.target.value), quantity: 1 })
                      }
                      disabled={busy}
                    >
                      {props.digitalUnitStored != null ? (
                        <option value="digital">Digital (descarga) · {props.digitalLabel}</option>
                      ) : null}
                      {props.printOptions.map((o) => (
                        <option key={o.id} value={String(o.id)}>
                          Impresa {o.label} · {o.priceLabel}
                        </option>
                      ))}
                    </Select>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      {opt ? (
                        <label className="flex items-center gap-2 text-[#374151]">
                          Copias
                          <Input
                            type="number"
                            min={1}
                            max={MAX_COPIES}
                            value={l.quantity}
                            onChange={(e) =>
                              update(l.key, {
                                quantity: Math.min(MAX_COPIES, Math.max(1, Math.floor(Number(e.target.value) || 1))),
                              })
                            }
                            className="w-20"
                            disabled={busy}
                          />
                        </label>
                      ) : null}
                      {hayImpresas ? (
                        <button
                          type="button"
                          className="text-[#2563eb] underline"
                          onClick={() => addFormat(l.photoId)}
                          disabled={busy}
                        >
                          + Otro tamaño de esta foto
                        </button>
                      ) : null}
                      <button type="button" className="text-[#6b7280] underline" onClick={() => remove(l.key)} disabled={busy}>
                        Quitar
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        {props.videos.map((v) => (
          <p key={v.id} className="text-sm text-[#374151] break-words">
            Video{v.title ? ` «${v.title}»` : ""} · {v.priceLabel}
          </p>
        ))}

        {hasSomething ? (
          <p className="text-xl font-semibold text-[#1a1a1a]">Total: {formatMoney(totalStored, props.currency)}</p>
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

      {hasPrint ? (
        <Card className="space-y-3">
          <p className="font-medium text-[#1a1a1a]">Entrega de las copias impresas</p>
          {props.pickupPoints.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-[#374151]">Elegí dónde las retirás:</p>
              {props.pickupPoints.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-start gap-2 text-sm text-[#374151]">
                  <input
                    type="radio"
                    name="intl-retiro"
                    checked={pickupId === p.id}
                    onChange={() => setPickupId(p.id)}
                    disabled={busy}
                    className="mt-1"
                  />
                  <span className="min-w-0 break-words">
                    <span className="font-medium text-[#1a1a1a]">{p.nombre}</span> · {p.direccion}
                    {p.horario ? ` · ${p.horario}` : ""}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[#374151]">
              El fotógrafo te va a escribir por WhatsApp o email para coordinar la entrega de tus copias.
            </p>
          )}
        </Card>
      ) : null}

      <Card className="space-y-4">
        <DsField label="Nombre" htmlFor="intl-nombre">
          <Input id="intl-nombre" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </DsField>
        <DsField
          label={
            props.videos.length > 0 || lines.some((l) => l.format === "digital")
              ? "Email (te mandamos el link de descarga acá)"
              : "Email"
          }
          htmlFor="intl-email"
        >
          <Input id="intl-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </DsField>
        <DsField label="WhatsApp (con código de país)" htmlFor="intl-telefono">
          <Input id="intl-telefono" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        </DsField>
        <CheckoutTermsAcceptance checked={terms} onChange={setTerms} disabled={busy} error={null} />
        {needsProviderChoice ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[#1a1a1a]">¿Cómo quieres pagar?</legend>
            {paymentOptions.map((o) => (
              <label key={o.provider} className="flex cursor-pointer items-start gap-2 text-sm text-[#374151]">
                <input
                  type="radio"
                  name="intl-medio-de-pago"
                  checked={provider === o.provider}
                  onChange={() => setProvider(o.provider)}
                  disabled={busy}
                  className="mt-1"
                />
                <span className="min-w-0 break-words">{o.label}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {needsPickupChoice ? <p className="text-sm text-red-700">Elegí dónde retirar tus copias.</p> : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <Button variant="secondary" onClick={() => window.history.back()} disabled={busy}>
            ← Volver al álbum
          </Button>
          <Button variant="primary" onClick={pagar} disabled={busy || !ready}>
            {payGeneric
              ? busy
                ? "Abriendo el pago…"
                : "Ir a pagar"
              : busy
                ? "Abriendo Mercado Pago…"
                : "Pagar con Mercado Pago"}
          </Button>
        </div>
      </Card>
    </main>
  );
}
