import { CheckoutPaymentSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { activeIntlProvidersForPhotographer, resolveIntlCollectors } from "./intl-collector-token";
import { currencyForMpSite, INTL_COMMISSION_PERCENT, isIntlPilotUser } from "./pilot";
import { ensureFxRate } from "./fx-store";
import { isStale } from "./fx";
import { ensureAdvanceGranted, getWalletState } from "./wallet-store";
import {
  buildIntlSnapshot,
  canSellIntl,
  computeIntlTotalsFromSubtotal,
  INTL_CHOOSE_PROVIDER_MESSAGE,
  intlBlockMessage,
  intlPaymentOptions,
  pickIntlProvider,
  WOMPI_CURRENCY,
  type IntlPaymentOption,
  type IntlSaleBlock,
} from "./intl-order";
import { loadCartVideos } from "@/lib/videos/create-video-order";
import { intlVideoItemCommission, quoteIntlVideoCart } from "./intl-video";
import { intlLineFromCheckoutItem, intlPrintProductsForAlbum, priceIntlLines, type IntlLineInput } from "./intl-print";
import {
  consultaPuntosDeRetiro,
  elegirPuntoDeRetiro,
  puntosDeRetiroDelAlbum,
  retiraElCliente,
} from "@/lib/print-batches/puntos-de-retiro";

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

/**
 * Medios que ve el comprador en la compra internacional (sin claves y sin descifrar nada):
 * los que el fotógrafo tiene activos en el entorno actual y cobran en la moneda del álbum.
 */
export async function intlPaymentOptionsForPhotographer(
  userId: number,
  albumCurrency: string,
): Promise<IntlPaymentOption[]> {
  return intlPaymentOptions(
    (await activeIntlProvidersForPhotographer(userId)).map((provider) => ({ provider })),
    albumCurrency,
  );
}

export type IntlOrderItemInput = {
  fileKey: unknown;
  tipo?: unknown;
  size?: unknown;
  productId?: unknown;
  quantity?: unknown;
  includedWithPrint?: boolean;
};

export type CreateIntlOrderResult =
  | { ok: false; status: number; body: { error: string; code: string } }
  | { ok: true; orderId: number; totalStored: number };

/**
 * Crea el pedido de un álbum en moneda local (piloto internacional): fotos digitales, impresas
 * y videos, precio del fotógrafo + 15 %. No pasa por el motor de precios argentino.
 * Las impresas no se reparten con un laboratorio: el fotógrafo cobra todo y se las encarga al suyo.
 */
export async function createIntlAlbumOrder(params: {
  album: {
    id: number;
    userId: number;
    currency: string;
    digitalPhotoPriceCents: number | null;
    eventId: number | null;
    enableDigitalPhotos?: boolean | null;
    enablePrintedPhotos?: boolean | null;
    pickupBy?: string | null;
  };
  items: IntlOrderItemInput[];
  photoIdForFileKey: (fileKey: string) => number | null;
  buyer: { email: string; userId: number | null; name: string | null; phone: string | null };
  /** Videos del álbum que se suman al pedido (o el pedido entero, si no hay fotos). */
  videoIds?: number[];
  /** Punto de retiro elegido por el cliente para las impresas (de la agenda del fotógrafo). */
  pickupLabContactId?: unknown;
  /** Medio que eligió el comprador ("WOMPI_OWN" | "MERCADOPAGO_OWN"), si tenía más de uno. */
  intlPaymentProvider?: string | null;
}): Promise<CreateIntlOrderResult> {
  const { album } = params;
  const paused = (block: IntlSaleBlock): CreateIntlOrderResult => {
    console.info("[intl-order] venta pausada", { albumId: album.id, userId: album.userId, block });
    return { ok: false, status: 409, body: { error: intlBlockMessage(block), code: "INTL_SALE_PAUSED" } };
  };

  const pilot = isIntlPilotUser(album.userId);
  if (!pilot) return paused("NOT_PILOT");

  const lineInputs: IntlLineInput[] = [];
  for (const it of params.items) {
    const id = typeof it.fileKey === "string" ? params.photoIdForFileKey(it.fileKey) : null;
    if (id == null) {
      return { ok: false, status: 400, body: { error: "Una de las fotos ya no está disponible.", code: "PHOTO_NOT_FOUND" } };
    }
    const line = intlLineFromCheckoutItem(id, it);
    if (!line) {
      return {
        ok: false,
        status: 400,
        body: { error: "Uno de los productos elegidos no es válido. Volvé a elegirlo.", code: "INVALID_ITEM" },
      };
    }
    lineInputs.push(line);
  }
  const hasPrint = lineInputs.some((l) => l.kind === "print");
  const printProducts = hasPrint
    ? intlPrintProductsForAlbum(
        await prisma.photographerProduct.findMany({
          where: { userId: album.userId },
          select: { id: true, name: true, size: true, acabado: true, retailPrice: true, currency: true, isActive: true, albumId: true },
        }),
        album.id,
        album.currency,
      )
    : [];
  const priced = priceIntlLines(lineInputs, {
    digitalUnitStored: album.digitalPhotoPriceCents,
    digitalEnabled: album.enableDigitalPhotos !== false,
    printEnabled: album.enablePrintedPhotos !== false,
    products: printProducts,
  });
  if (!priced.ok) return { ok: false, status: 400, body: { error: priced.error, code: "INVALID_ITEM" } };
  const digitalCount = priced.lines.filter((l) => l.kind === "digital").length;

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
  if (priced.lines.length === 0 && (!videoQuote || videoQuote.items.length === 0)) {
    return { ok: false, status: 400, body: { error: "Elegí al menos una foto o un video.", code: "EMPTY_CART" } };
  }

  await ensureAdvanceGranted(album.userId);
  // Los medios con los que se cobra: las cuentas propias del fotógrafo (Mercado Pago de su
  // aplicación propia —la conexión de siempre es de la app argentina de DNX y Mercado Pago
  // rechaza ese cobro— y, en Colombia, Wompi).
  const collectors = await resolveIntlCollectors(album.userId);
  const options = intlPaymentOptions(collectors, album.currency);
  const provider = pickIntlProvider(options, params.intlPaymentProvider ?? null);
  // Sin elección todavía, se revisa si se puede vender con el primer medio ofrecido: así, si la
  // venta está pausada, el comprador ve eso y no se le pide elegir un medio para nada.
  const checkProvider = provider ?? options[0]?.provider ?? null;
  const collector = collectors.find((c) => c.provider === checkProvider) ?? null;
  const collectorConnected = options.length > 0;
  // Wompi cobra en pesos colombianos; la moneda de Mercado Pago depende del país de la cuenta.
  const collectorCurrency =
    collector?.provider === "WOMPI_OWN"
      ? WOMPI_CURRENCY
      : collector?.provider === "MERCADOPAGO_OWN"
        ? await mpAccountCurrency(album.userId, collector.accessToken)
        : null;
  const wallet = await getWalletState(album.userId);
  // Si nunca se trajo la cotización de esta moneda, se trae ahora (antes la venta quedaba pausada).
  const fx = await ensureFxRate(album.currency).catch(() => null);
  if (fx && isStale(fx.fetchedAt, new Date())) {
    console.warn("[intl] cotización vieja (más de 48 h): revisar el cron intl-fx-rates", {
      currency: album.currency,
      fetchedAt: fx.fetchedAt.toISOString(),
    });
  }

  const check = canSellIntl({
    pilot,
    collectorConnected,
    collectorCurrency,
    albumCurrency: album.currency,
    balanceUsdCents: wallet.balanceUsdCents,
    hasFx: fx != null,
    // Los ítems ya se validaron arriba (digitales o impresas de la lista del fotógrafo).
    allDigital: true,
    unitPriceStored: album.digitalPhotoPriceCents,
    inEvent: album.eventId != null,
    photoCount: digitalCount,
  });
  if (!check.ok) return paused(check.block);
  if (provider == null) {
    return { ok: false, status: 400, body: { error: INTL_CHOOSE_PROVIDER_MESSAGE, code: "INTL_PAYMENT_PROVIDER_REQUIRED" } };
  }

  const videoItems = videoQuote?.items ?? [];
  const totals = computeIntlTotalsFromSubtotal(priced.subtotalStored + (videoQuote?.subtotalStored ?? 0), album.currency);

  // Dónde retira el cliente sus copias: un punto de la agenda del fotógrafo, si el álbum
  // es de retiro por el cliente y hay puntos. Sin elección válida queda nulo (coordina con el fotógrafo).
  let pickupLabContactId: number | null = null;
  if (hasPrint && retiraElCliente(album.pickupBy ?? null)) {
    try {
      const contactos = await prisma.photographerLabContact.findMany(consultaPuntosDeRetiro(album.userId));
      pickupLabContactId = elegirPuntoDeRetiro(
        puntosDeRetiroDelAlbum(album.pickupBy ?? null, contactos),
        params.pickupLabContactId,
      ).id;
    } catch (err) {
      console.error("[intl-order] puntos de retiro", err);
    }
  }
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
        checkoutPaymentSource:
          provider === "WOMPI_OWN" ? CheckoutPaymentSource.WOMPI : CheckoutPaymentSource.MERCADO_PAGO,
        ...(pickupLabContactId != null ? { pickupLabContactId } : {}),
        pricingSnapshot: buildIntlSnapshot({
          currency: album.currency,
          subtotalStored: totals.subtotalStored,
          commissionStored: totals.commissionStored,
        }),
        items: {
          create: priced.lines.map((l) =>
            l.kind === "digital"
              ? {
                  photoId: l.photoId,
                  productType: "DIGITAL" as const,
                  size: null,
                  finish: null,
                  quantity: 1,
                  priceCents: l.unitStored,
                  subtotalCents: l.subtotalStored,
                }
              : {
                  photoId: l.photoId,
                  productType: "PRINT" as const,
                  size: l.product.size,
                  finish: l.product.acabado ? l.product.acabado.trim().toUpperCase() : null,
                  quantity: l.quantity,
                  priceCents: l.unitStored,
                  subtotalCents: l.subtotalStored,
                  // Igual que en Argentina: el nombre del producto viaja a la carpeta del laboratorio.
                  metadata: { productId: l.product.id, productName: l.product.name },
                },
          ),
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
