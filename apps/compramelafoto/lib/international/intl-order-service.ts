import { CheckoutPaymentSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveUserMpAccessTokenDualRead } from "@/lib/mercadopago/financial-identity-dual-read";
import { currencyForMpSite, INTL_COMMISSION_PERCENT, isIntlPilotUser } from "./pilot";
import { latestFxRate } from "./fx-store";
import { ensureAdvanceGranted, getWalletState } from "./wallet-store";
import {
  buildIntlSnapshot,
  canSellIntl,
  computeIntlTotalsFromSubtotal,
  intlBlockMessage,
  type IntlSaleBlock,
} from "./intl-order";
import { loadCartVideos } from "@/lib/videos/create-video-order";
import { intlVideoItemCommission, quoteIntlVideoCart } from "./intl-video";

const MP_SITE_TTL_MS = 24 * 60 * 60 * 1000;
const mpSiteCache = new Map<number, { currency: string | null; at: number }>();

/** Moneda de la cuenta de Mercado Pago conectada (por su site_id). Se guarda 24 h en memoria. */
export async function mpAccountCurrency(
  userId: number,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const cached = mpSiteCache.get(userId);
  if (cached && Date.now() - cached.at < MP_SITE_TTL_MS) return cached.currency;
  try {
    const res = await fetchImpl("https://api.mercadopago.com/users/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { site_id?: string };
    const currency = currencyForMpSite(json.site_id);
    if (currency) mpSiteCache.set(userId, { currency, at: Date.now() });
    return currency;
  } catch {
    return null;
  }
}

export type IntlOrderItemInput = {
  fileKey: unknown;
  tipo?: unknown;
  size?: unknown;
  includedWithPrint?: boolean;
};

export type CreateIntlOrderResult =
  | { ok: false; status: number; body: { error: string; code: string } }
  | { ok: true; orderId: number; totalStored: number };

/**
 * Crea el pedido de un álbum en moneda local (piloto internacional): fotos digitales y videos,
 * precio del fotógrafo + 15 %. No pasa por el motor de precios argentino.
 */
export async function createIntlAlbumOrder(params: {
  album: { id: number; userId: number; currency: string; digitalPhotoPriceCents: number | null; eventId: number | null };
  items: IntlOrderItemInput[];
  photoIdForFileKey: (fileKey: string) => number | null;
  buyer: { email: string; userId: number | null; name: string | null; phone: string | null };
  /** Videos del álbum que se suman al pedido (o el pedido entero, si no hay fotos). */
  videoIds?: number[];
}): Promise<CreateIntlOrderResult> {
  const { album } = params;
  const paused = (block: IntlSaleBlock): CreateIntlOrderResult => {
    console.info("[intl-order] venta pausada", { albumId: album.id, userId: album.userId, block });
    return { ok: false, status: 409, body: { error: intlBlockMessage(block), code: "INTL_SALE_PAUSED" } };
  };

  const pilot = isIntlPilotUser(album.userId);
  if (!pilot) return paused("NOT_PILOT");

  const allDigital = params.items.every(
    (it) => (it.tipo === "digital" || it.size === "DIGITAL") && !it.includedWithPrint,
  );
  const photoIds = new Set<number>();
  for (const it of params.items) {
    const id = typeof it.fileKey === "string" ? params.photoIdForFileKey(it.fileKey) : null;
    if (id == null) {
      return { ok: false, status: 400, body: { error: "Una de las fotos ya no está disponible.", code: "PHOTO_NOT_FOUND" } };
    }
    photoIds.add(id);
  }

  const requestedVideoIds = params.videoIds ?? [];
  const videoQuote = requestedVideoIds.length
    ? quoteIntlVideoCart(await loadCartVideos(prisma, album.id, requestedVideoIds), album.currency)
    : null;
  if (videoQuote && videoQuote.rejected.length > 0) {
    return {
      ok: false,
      status: 400,
      body: {
        error: `No pudimos cobrar estos videos: ${videoQuote.rejected.map((r) => r.reason).join(", ")}. Sacalos del carrito y probá de nuevo.`,
        code: "VIDEO_NOT_SELLABLE",
      },
    };
  }
  // Un id de otro álbum no aparece en loadCartVideos: se trata como no disponible.
  if (videoQuote && videoQuote.items.length !== new Set(requestedVideoIds).size) {
    return { ok: false, status: 400, body: { error: "Uno de los videos ya no está disponible.", code: "VIDEO_NOT_FOUND" } };
  }
  if (photoIds.size === 0 && (!videoQuote || videoQuote.items.length === 0)) {
    return { ok: false, status: 400, body: { error: "Elegí al menos una foto o un video.", code: "EMPTY_CART" } };
  }

  await ensureAdvanceGranted(album.userId);
  // Misma lectura del token que usa la preferencia (incluye el depósito seguro de credenciales).
  const owner = await resolveUserMpAccessTokenDualRead(album.userId);
  const mpConnected = Boolean(owner.accessToken && owner.mpUserId);
  const mpCurrency = mpConnected ? await mpAccountCurrency(album.userId, owner.accessToken!) : null;
  const wallet = await getWalletState(album.userId);
  const fx = await latestFxRate(album.currency);

  const check = canSellIntl({
    pilot,
    mpConnected,
    mpCurrency,
    albumCurrency: album.currency,
    balanceUsdCents: wallet.balanceUsdCents,
    hasFx: fx != null,
    allDigital,
    unitPriceStored: album.digitalPhotoPriceCents,
    inEvent: album.eventId != null,
    photoCount: photoIds.size,
  });
  if (!check.ok) return paused(check.block);

  const unit = photoIds.size > 0 ? album.digitalPhotoPriceCents! : 0;
  const videoItems = videoQuote?.items ?? [];
  const totals = computeIntlTotalsFromSubtotal(
    unit * photoIds.size + (videoQuote?.subtotalStored ?? 0),
    album.currency,
  );
  const order = await prisma.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        albumId: album.id,
        buyerEmail: params.buyer.email,
        buyerUserId: params.buyer.userId,
        buyerName: params.buyer.name,
        buyerPhone: params.buyer.phone,
        totalCents: totals.totalStored,
        currency: album.currency,
        platformCommissionCents: totals.commissionStored,
        status: "PENDING",
        checkoutPaymentSource: CheckoutPaymentSource.MERCADO_PAGO,
        pricingSnapshot: buildIntlSnapshot({
          currency: album.currency,
          subtotalStored: totals.subtotalStored,
          commissionStored: totals.commissionStored,
        }),
        items: {
          create: [...photoIds].map((photoId) => ({
            photoId,
            productType: "DIGITAL" as const,
            size: null,
            finish: null,
            quantity: 1,
            priceCents: unit,
            subtotalCents: unit,
          })),
        },
      },
      select: { id: true },
    });
    if (videoItems.length > 0) {
      // Las columnas se llaman *Ars por historia: en un pedido internacional van en la moneda del pedido.
      await tx.videoOrderItem.createMany({
        data: videoItems.map((v) => {
          const fee = intlVideoItemCommission(v.priceStored, album.currency);
          return {
            orderId: created.id,
            videoId: v.videoId,
            priceArs: v.priceStored,
            feeArs: fee,
            subtotalArs: v.priceStored + fee,
            feePercent: INTL_COMMISSION_PERCENT,
            videoTitle: v.videoTitle,
          };
        }),
      });
    }
    return created;
  });
  return { ok: true, orderId: order.id, totalStored: totals.totalStored };
}
