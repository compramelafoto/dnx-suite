import { acabadoQueSeVende } from "@/lib/pricing/acabado-que-se-vende";
import { productsForAlbum } from "@/lib/pricing/album-scoped-products";
import { NextRequest, NextResponse } from "next/server";
import { applyPrintGiftToOrder } from "@/lib/album-packs/print-gift/apply-print-gift-to-order";
import { HIDDEN_ALBUM_GRANT_COOKIE, readHiddenAlbumGuestId } from "@/lib/hidden-album-audit";
import { isVideoMvpEnabled } from "@/lib/videos/video-feature-flag";
import { loadCartVideos } from "@/lib/videos/create-video-order";
import { quoteVideoCart } from "@/lib/videos/video-cart";
import { addVideosToOrderTotals } from "@/lib/videos/mixed-order-totals";
import { parseVideoIdsFromBody } from "@/lib/videos/video-ids";
import { prisma } from "@/lib/prisma";
import { CheckoutPaymentSource, OrderOrigin, Prisma } from "@prisma/client";
import { computeCheckoutTotals } from "@/lib/pricing/pricing-engine";
import { isPreventaPacksV1Enabled } from "@/lib/preventa-canjeable/feature-flag";
import {
  buildStandardLinesFromAlbumCheckout,
  mergeStandardAlbumCheckoutPricingSnapshotV1,
} from "@/lib/preventa-canjeable/pricing-snapshot-v1";
import { isAlbumOpenByLink } from "@/lib/album-helpers";
import {
  albumSalesNotReadyResponse,
  isAlbumReadyToSellForCheckout,
} from "@/lib/albums/album-sales-readiness-server";
import { getAuthUser } from "@/lib/auth";
import { loadCollaborativeEventPricingSnapshot } from "@/lib/events/collaborative-event-pricing-lock";
import { denyIfTestAlbumNotOwnerPreview } from "@/lib/public-album-test-access";
import { albumPhotoFileKey, stripCartCopySuffix } from "@/lib/album-photo-ref";
import { buildAlbumOrderMercadoPagoCheckoutSplit } from "@/lib/event-organizer-commission-mp-checkout";
import { resolveAlbumOrderMercadoPagoCredentials } from "@/lib/mercadopago/resolve-album-order-mp-credentials";
import {
  buildMercadoPagoUnauthorizedRefresher,
  isMercadoPagoUnauthorizedError,
  MP_TOKEN_EXPIRED_BUYER_ERROR,
  MP_TOKEN_EXPIRED_CODE,
} from "@/lib/mercadopago/mp-oauth-token-refresh";
import { resolveClientMarketplaceFeePercent } from "@/lib/pricing/client-price";
import { resolvePlatformCommissionPercent } from "@/lib/services/commissionService";
import { applyAndPersistSellerReferralDiscount } from "@/lib/referral/referral-marketplace-fee";
import { registerAuditEvent, getRequestMetadata } from "@/lib/antifraud/audit";
import { buildCheckoutTermsAcceptanceMetadata } from "@/lib/legal/checkout-terms";
import {
  createAlbumOrderPrintOrderMirror,
  syncAlbumOrderPrintMirrorContact,
} from "@/lib/orders/create-album-order-print-order-mirror";
import { applyPrepaidPrintCredit } from "@/lib/canje-externo/prepaid-print-credit";
import {
  attachVoucherToOrder,
  EXTERNAL_VOUCHER_ERROR_MESSAGES,
  loadExternalVoucherByToken,
  type ExternalVoucher,
} from "@/lib/canje-externo/external-voucher";
import { completePrepaidAlbumOrder } from "@/lib/canje-externo/complete-prepaid-order";
import { vincularPedidoConBot } from "@/lib/bot/comprador/vincular-pedido";
import { getDemoActiva } from "@/lib/demos/sesion-demo";
import { actorPuedeUsarPagoSimulado, albumUsaPagoSimulado } from "@/lib/demos/pago-simulado-galeria";
import { desviarAlPilotoSiCorresponde } from "@/lib/split-1n-piloto/desvio";
import { leerMarcaPiloto } from "@/lib/split-1n-piloto/snapshot";
import { esPedidoDeCarrito, opcionesPedidoDeCarrito } from "@/lib/split-1n-carrito-evento/pedido-interno";
import { leerMarcaGrupo } from "@/lib/split-1n-carrito-evento/marca";
import {
  avisarCompraSinCobro,
  COMPRA_SIN_COBRO_ERROR,
  puedeCobrarPorPiloto,
} from "@/lib/mercadopago/aviso-compra-sin-cobro";
import { shouldUseIntlFlow, intlBlockMessage } from "@/lib/international/intl-order";
import { createIntlAlbumOrder } from "@/lib/international/intl-order-service";
import { ensureAlbumOrderMpPreference } from "@/lib/mercadopago/album-order-mp-preference";
import {
  PRODUCT_DESIGNS_SNAPSHOT_KEY,
  validarDisenosDelPedido,
  type ProductDesignSnapshotV1,
} from "@/lib/compra-directa/compra-directa";
import { plantillasCargadasDelAlbum } from "@/lib/compra-directa/productos-del-album";
import { consultaPuntosDeRetiro, elegirPuntoDeRetiro, puntosDeRetiroDelAlbum, retiraElCliente, type PuntoDeRetiro } from "@/lib/print-batches/puntos-de-retiro";
import { recordPhotographerNewsConsent } from "@/lib/email-marketing/photographer-news-consent";

function normalizePercent(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(100, Math.max(0, parsed));
}

function normalizeIdempotencyKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 120);
}

function buildOrderItemsSignature(
  rows: Array<{
    photoId: number;
    productType: string;
    size?: string | null;
    finish?: string | null;
    quantity: number;
    priceCents: number;
    subtotalCents: number;
  }>
): string {
  return rows
    .map((row) =>
      [
        row.photoId,
        row.productType,
        row.size ?? "",
        row.finish ?? "",
        row.quantity,
        row.priceCents,
        row.subtotalCents,
      ].join(":")
    )
    .sort()
    .join("|");
}


/**
 * «Con cualquier impresa, todas las fotos donde aparece van de regalo»: si el álbum lo tiene y el
 * pedido trae una impresa, ata la selfie del comprador y suma las fotos ya reconocidas.
 * Nunca frena la compra: si algo falla, el pedido sigue igual (sin regalo) y queda en el log.
 */
async function aplicarRegaloPorImpresa(
  req: NextRequest,
  params: {
    orderId: number;
    albumId: number;
    items: Array<{ productType: string; quantity?: number | null; photoId?: number | null }>;
    faceKey: unknown;
    userId: number | null;
  }
): Promise<void> {
  try {
    const result = await applyPrintGiftToOrder({
      orderId: params.orderId,
      albumId: params.albumId,
      items: params.items,
      faceKey: params.faceKey,
      buyer: {
        grantCookie: req.cookies.get(HIDDEN_ALBUM_GRANT_COOKIE)?.value ?? null,
        guestId: readHiddenAlbumGuestId(req),
        userId: params.userId,
      },
    });
    if (result.applied) {
      console.info("[order] regalo por impresa", { orderId: params.orderId, ...result });
    }
  } catch (err) {
    console.error("[order] no se pudo aplicar el regalo por impresa", {
      orderId: params.orderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * POST /api/a/[id]/orders
 * Crea un pedido de álbum con fotos digitales e impresas.
 * Body: { buyerEmail, buyerName?, buyerPhone?, items: [{ fileKey, tipo, size?, finish?, quantity?, priceCents }] } (pesos)
 * `printGiftFaceKey?`: selfie para el regalo por impresa (ver `aplicarRegaloPorImpresa`).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await Promise.resolve(params);
    const albumId = parseInt(id, 10);
    if (!Number.isFinite(albumId)) {
      return NextResponse.json({ error: "ID de álbum inválido" }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const { buyerName, buyerPhone, items } = body;
    // Pedido de un carrito de evento (Split 1:N): mismo armado, pero sólo fotos y sin cobro acá.
    // Sólo lo puede marcar el carrito desde el servidor; para cualquier otro pedido es `false`.
    const carritoEvento = esPedidoDeCarrito(req);
    const idempotencyKey = carritoEvento
      ? null
      : normalizeIdempotencyKey(req.headers.get("x-idempotency-key")) ??
        normalizeIdempotencyKey(body?.idempotencyKey);
    const rawPack = carritoEvento ? undefined : body.faceBulkPackPhotoIds;
    const faceBulkPackPhotoIds = Array.isArray(rawPack)
      ? rawPack
          .map((n: unknown) => parseInt(String(n), 10))
          .filter((n: number) => Number.isFinite(n) && n > 0)
      : undefined;
    const rawBuyerEmail = ((body.buyerEmail ?? "") as string).toString();
    const normalizedBuyerEmail = rawBuyerEmail.trim().toLowerCase();
    const rawBuyerPhone = ((buyerPhone ?? "") as string).toString().trim();
    const trimmedBuyerName = buyerName ? String(buyerName).trim() || null : null;

    if (!normalizedBuyerEmail) {
      return NextResponse.json({ error: "buyerEmail es requerido" }, { status: 400 });
    }

    const { isValidPhoneForPurchase } = await import("@/lib/phone-validation");
    if (!rawBuyerPhone) {
      return NextResponse.json({ error: "El teléfono de WhatsApp es obligatorio para contactarte" }, { status: 400 });
    }
    if (!isValidPhoneForPurchase(rawBuyerPhone)) {
      return NextResponse.json({
        error: "Ingresá un número de teléfono o WhatsApp (mínimo 8 dígitos)",
      }, { status: 400 });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: "items debe ser un array no vacío" }, { status: 400 });
    }

    if (body.termsAccepted !== true) {
      return NextResponse.json(
        { error: "Para continuar necesitás aceptar los términos." },
        { status: 400 }
      );
    }

    // Verificar que el álbum existe
    let album: any;
    try {
      album = await prisma.album.findUnique({
        where: { id: albumId },
        select: {
          id: true,
          userId: true,
          eventId: true,
          isTest: true,
          isPublic: true,
          isHidden: true,
          enablePrintedPhotos: true,
          enableDigitalPhotos: true,
          selectedLabId: true,
          albumProfitMarginPercent: true,
          pickupBy: true,
          digitalPhotoPriceCents: true,
          currency: true,
          termsAcceptedAt: true,
          termsVersion: true,
          photos: {
            where: { isRemoved: false },
            select: { id: true, originalKey: true, userId: true },
          },
        },
      });
    } catch (err: any) {
      // Si falla por isRemoved, cargar todas y filtrar manualmente
      if (err?.message?.includes("isRemoved")) {
        album = await prisma.album.findUnique({
          where: { id: albumId },
          select: {
            id: true,
            userId: true,
            eventId: true,
            isTest: true,
            isPublic: true,
            isHidden: true,
            enablePrintedPhotos: true,
            enableDigitalPhotos: true,
            selectedLabId: true,
            albumProfitMarginPercent: true,
            pickupBy: true,
            digitalPhotoPriceCents: true,
            currency: true,
            termsAcceptedAt: true,
            termsVersion: true,
            photos: {
              select: { id: true, originalKey: true, isRemoved: true, userId: true },
            },
          },
        });
        if (album && album.photos) {
          album.photos = album.photos.filter((p: { id: number; originalKey: string; isRemoved: boolean }) => !p.isRemoved);
        }
      } else {
        throw err;
      }
    }

    if (!album) {
      return NextResponse.json({ error: "Álbum no encontrado" }, { status: 404 });
    }

    const testDenyOrders = await denyIfTestAlbumNotOwnerPreview({
      isTest: album.isTest,
      userId: album.userId,
    });
    if (testDenyOrders) return testDenyOrders;

    const salesReady = await isAlbumReadyToSellForCheckout({
      userId: album.userId,
      enableDigitalPhotos: album.enableDigitalPhotos,
      enablePrintedPhotos: album.enablePrintedPhotos,
      digitalPhotoPriceCents: album.digitalPhotoPriceCents,
      albumProfitMarginPercent: album.albumProfitMarginPercent,
      selectedLabId: album.selectedLabId,
      pickupBy: album.pickupBy,
      printPricingSource: album.printPricingSource,
      termsAcceptedAt: album.termsAcceptedAt,
      termsVersion: album.termsVersion,
      // En un evento colaborativo con precio fijo del organizador el álbum no guarda precio
      // digital propio: sin esto, el pedido se rechazaba aunque la galería dejaba elegir fotos.
      eventCollaborativePhotoPricing: await loadCollaborativeEventPricingSnapshot(album.eventId),
    });
    if (!salesReady) {
      return albumSalesNotReadyResponse();
    }

    const authUser = await getAuthUser();

    // Demos grabables: el álbum de un usuario demo nunca cobra por Mercado Pago. El pedido queda
    // `isTest` y va al pago simulado. Solo lo compra su dueño o quien tiene la demo activa.
    const albumOwner = album.userId
      ? await prisma.user.findUnique({ where: { id: album.userId }, select: { id: true, tags: true } })
      : null;
    const pagoSimulado = albumUsaPagoSimulado(albumOwner);
    if (pagoSimulado && carritoEvento) {
      return NextResponse.json(
        { error: "Este es un álbum de demostración: sus fotos no están a la venta.", code: "ALBUM_DEMO" },
        { status: 409 }
      );
    }
    if (pagoSimulado) {
      const demoActiva = (await getDemoActiva()) != null;
      if (!actorPuedeUsarPagoSimulado(albumOwner, { userId: authUser?.id ?? null, demoActiva })) {
        return NextResponse.json(
          { error: "Este es un álbum de demostración: sus fotos no están a la venta.", code: "ALBUM_DEMO" },
          { status: 403 }
        );
      }
    }

    // El link de canje lo da el fotógrafo: alcanza para comprar aunque el álbum no esté
    // listado (si no, la familia que entra con su link quedaba en "Álbum no disponible").
    const canjeToken =
      !carritoEvento && typeof body.canjeToken === "string" ? body.canjeToken.trim() : "";
    let canjeVoucher: ExternalVoucher | null = null;
    if (canjeToken) {
      const lookup = await loadExternalVoucherByToken(canjeToken, albumId);
      if (!lookup.ok) {
        return NextResponse.json(
          { error: EXTERNAL_VOUCHER_ERROR_MESSAGES[lookup.error], code: "CANJE_INVALIDO" },
          { status: 400 }
        );
      }
      if (lookup.voucher.redeemed) {
        return NextResponse.json(
          { error: EXTERNAL_VOUCHER_ERROR_MESSAGES.redeemed, code: "CANJE_USADO" },
          { status: 409 }
        );
      }
      canjeVoucher = lookup.voucher;
    }

    if (!isAlbumOpenByLink(album) && !canjeVoucher) {
      const isOwner = authUser?.id === album.userId;
      const hasAccess = authUser
        ? await prisma.albumAccess.findUnique({
            where: { albumId_userId: { albumId, userId: authUser.id } },
          })
        : null;
      if (!isOwner && !hasAccess) {
        return NextResponse.json({ error: "Álbum no disponible" }, { status: 404 });
      }
    }

    // Mapa fileKey -> photo: referencia opaca `photo:{id}` (cliente) y originalKey R2 (sesiones antiguas).
    const fileKeyToPhoto = new Map<string, { id: number; uploaderId: number | null }>();
    album.photos.forEach((photo: { id: number; originalKey: string; userId?: number | null }) => {
      const uploaderId = photo.userId ?? album.userId ?? null;
      const row = { id: photo.id, uploaderId };
      fileKeyToPhoto.set(photo.originalKey, row);
      fileKeyToPhoto.set(albumPhotoFileKey(photo.id), row);
    });
    const resolveFileKey = (fileKey: string): string => stripCartCopySuffix(fileKey);

    const normalizedItems = items.map((item: any) => ({
      fileKey: typeof item.fileKey === "string" ? resolveFileKey(item.fileKey) : item.fileKey,
      originalName: typeof item.originalName === "string" ? item.originalName : null,
      size: item.size ?? null,
      finish: item.finish ?? item.acabado ?? null,
      quantity: item.quantity,
      tipo: item.tipo,
      productId: item.productId ?? null,
      productName: item.productName ?? null,
      includedWithPrint: Boolean(item.includedWithPrint),
      uploaderId: item.uploaderId ?? null,
      uploaderDigitalPriceCents: item.uploaderDigitalPriceCents ?? null,
    }));

    // El acabado de cada copia sale de lo que vende el fotógrafo, no del navegador. Con precios
    // de laboratorio (o laboratorio a elección del cliente) los productos son otros: no se toca.
    const origenDeProductos = await prisma.album.findUnique({
      where: { id: albumId },
      select: { printPricingSource: true, allowClientLabSelection: true },
    });
    if (origenDeProductos?.printPricingSource === "PHOTOGRAPHER" && !origenDeProductos.allowClientLabSelection) {
      const esImpresa = (it: { tipo?: unknown; size?: unknown; includedWithPrint?: boolean }) =>
        it.tipo !== "digital" && it.size !== "DIGITAL" && !it.includedWithPrint;
      const vendedorDe = (it: { fileKey?: unknown }) =>
        fileKeyToPhoto.get(String(it.fileKey ?? ""))?.uploaderId ?? album.userId;
      const vendedores = Array.from(
        new Set(normalizedItems.filter(esImpresa).map(vendedorDe))
      ) as number[];
      const productos = vendedores.length
        ? await prisma.photographerProduct.findMany({
            where: { userId: { in: vendedores }, isActive: true },
            select: { id: true, userId: true, name: true, size: true, acabado: true, albumId: true },
            orderBy: [{ name: "asc" }, { size: "asc" }],
          })
        : [];
      for (const it of normalizedItems) {
        if (!esImpresa(it)) continue;
        const delVendedor = productos.filter((p) => p.userId === vendedorDe(it));
        it.finish = acabadoQueSeVende(it, productsForAlbum(delVendedor, albumId));
      }
    }

    // CLF internacional (piloto): un álbum en otra moneda no pasa por el motor de precios argentino.
    // Fotos digitales, impresas y videos: precio del fotógrafo + 15 %, cobro con su propio Mercado Pago.
    if (shouldUseIntlFlow(album.currency)) {
      if (carritoEvento || canjeVoucher || pagoSimulado) {
        return NextResponse.json(
          { error: intlBlockMessage("NOT_DIGITAL_ONLY"), code: "INTL_SALE_PAUSED" },
          { status: 409 }
        );
      }
      const intl = await createIntlAlbumOrder({
        album: {
          id: album.id,
          userId: album.userId,
          currency: album.currency,
          digitalPhotoPriceCents: album.digitalPhotoPriceCents ?? null,
          eventId: album.eventId ?? null,
          enableDigitalPhotos: album.enableDigitalPhotos,
          enablePrintedPhotos: album.enablePrintedPhotos,
          pickupBy: album.pickupBy ?? null,
        },
        items: normalizedItems,
        pickupLabContactId: body?.pickupLabContactId,
        // Medio elegido por el comprador cuando el fotógrafo tiene más de uno (Wompi o Mercado Pago).
        intlPaymentProvider: typeof body?.intlPaymentProvider === "string" ? body.intlPaymentProvider : null,
        photoIdForFileKey: (fileKey) => fileKeyToPhoto.get(fileKey)?.id ?? null,
        videoIds: isVideoMvpEnabled() ? parseVideoIdsFromBody(body?.videoIds) : [],
        buyer: {
          email: normalizedBuyerEmail,
          userId: authUser?.id ?? null,
          name: trimmedBuyerName,
          phone: rawBuyerPhone || null,
        },
      });
      if (!intl.ok) return NextResponse.json(intl.body, { status: intl.status });

      await vincularPedidoConBot(intl.orderId, req.headers.get("cookie"));
      const intlMeta = getRequestMetadata(req);
      await registerAuditEvent({
        actorUserId: authUser?.id ?? null,
        actorRole: authUser?.role ?? "GUEST",
        targetOrderType: "ALBUM_ORDER",
        targetOrderId: intl.orderId,
        targetAlbumId: albumId,
        eventType: "TERMS_ACCEPTED",
        ipAddress: intlMeta.ipAddress,
        userAgent: intlMeta.userAgent,
        metadata: {
          ...buildCheckoutTermsAcceptanceMetadata(new Date()),
          buyerEmail: normalizedBuyerEmail,
        },
      });

      const pref = await ensureAlbumOrderMpPreference(intl.orderId);
      if (!pref.ok && pref.httpStatus === 409) {
        // No se puede abrir el pago ahora (un pago con Wompi todavía se está confirmando, venta
        // pausada, …): se responde 409 con el mensaje para el comprador.
        return NextResponse.json({ id: intl.orderId, error: pref.error, code: pref.code }, { status: 409 });
      }
      if (!pref.ok) {
        console.error("[intl-order] no se pudo crear la preferencia", { orderId: intl.orderId, error: pref.error });
        return NextResponse.json(
          { id: intl.orderId, totalCents: intl.totalStored, error: pref.error, code: pref.code },
          { status: 201 }
        );
      }
      return NextResponse.json(
        { id: intl.orderId, totalCents: intl.totalStored, initPoint: pref.initPoint },
        { status: 201 }
      );
    }

    let totals = await computeCheckoutTotals({
      flow: "ALBUM_ORDER",
      albumId,
      items: normalizedItems,
      faceBulkPackPhotoIds,
      // Carrito de evento: packs del evento repartidos por foto (sólo lo pone el servidor).
      digitalBasePesosPorFoto: carritoEvento ? opcionesPedidoDeCarrito(req)?.basePorFoto ?? null : null,
    });

    // Canje de un combo cobrado por fuera (link único de la familia): las impresas del
    // combo y su digital salen en $0 y el resto se cobra normal. Ver lib/canje-externo.
    let voucher: ExternalVoucher | null = null;
    if (canjeVoucher) {
      const applied = applyPrepaidPrintCredit(totals, normalizedItems, canjeVoucher.refs);
      // Un combo de impresas aplica si cubrió alguna impresa; el regalo de "todas las
      // digitales" (allDigital) no cubre impresas, así que alcanza con que descuente algo.
      if (applied.creditedPrintUnits > 0 || (canjeVoucher.refs.allDigital === true && applied.discountArs > 0)) {
        voucher = canjeVoucher;
        totals = applied.totals;
      }
    }

    if (totals.displayTotalCents <= 0 && !voucher) {
      return NextResponse.json({ error: "El total debe ser mayor a 0" }, { status: 400 });
    }

    const extensionSurchargeCents = Number(
      (totals.snapshot as any)?.extensionSurchargeCents ?? 0
    );

    const orderItemsData: Array<{
      photoId: number;
      productType: "DIGITAL" | "PRINT";
      size?: string | null;
      finish?: string | null;
      quantity: number;
      priceCents: number;
      subtotalCents: number;
      metadata?: Prisma.InputJsonValue;
    }> = [];

    // Producto que eligió el cliente para cada impresa (p. ej. "Foto grupal" vs "Foto
    // impresa", mismo tamaño): queda en el ítem para que la carpeta de impresión lleve el
    // nombre correcto. Se toma de la lista del dueño del álbum, no del texto del navegador.
    const chosenProductIds = Array.from(
      new Set(
        normalizedItems
          .map((it: { productId?: unknown }) => Number(it.productId))
          .filter((n: number) => Number.isInteger(n) && n > 0)
      )
    ) as number[];
    const chosenProducts = chosenProductIds.length
      ? await prisma.photographerProduct.findMany({
          where: { id: { in: chosenProductIds }, userId: album.userId },
          select: { id: true, name: true },
        })
      : [];
    const productNameById = new Map(chosenProducts.map((p) => [p.id, p.name] as const));

    totals.items.forEach((computed) => {
      const original = normalizedItems[computed.inputIndex];
      const fileKey = original?.fileKey;
      if (!fileKey || typeof fileKey !== "string") {
        throw new Error("fileKey es requerido en cada item");
      }
      const photoData = fileKeyToPhoto.get(fileKey);
      if (!photoData?.id || !Number.isFinite(photoData.id)) {
        throw new Error(`Foto no encontrada: ${fileKey}`);
      }

      const isDigital = original?.tipo === "digital" || original?.size === "DIGITAL" || original?.includedWithPrint;
      // Siempre crear OrderItem para digitales (incluso si $0 incluido con impresión) para que se genere el ZIP
      const rawFinish = original?.finish;
      const finishValue =
        isDigital || rawFinish == null || String(rawFinish).trim() === ""
          ? null
          : String(rawFinish).trim().toUpperCase();
      orderItemsData.push({
        photoId: photoData.id,
        productType: isDigital ? "DIGITAL" : "PRINT",
        size: isDigital ? null : (original?.size ?? null)?.trim() || null,
        finish: finishValue as string | null,
        quantity: computed.quantity,
        priceCents: computed.unitPriceCents,
        subtotalCents: computed.subtotalCents,
        ...(!isDigital && productNameById.has(Number(original?.productId))
          ? {
              metadata: {
                productId: Number(original?.productId),
                productName: productNameById.get(Number(original?.productId)),
              },
            }
          : {}),
      });
    });

    // Compra directa con librito (`/a/[id]/llevar`): cada librito se cobra como un ítem impreso de
    // su producto y viaja con las fotos de sus lugares. Se valida acá y se guarda en el pedido
    // para armar el diseño al aprobarse el pago. Sin `productDesigns`, nada cambia.
    let productDesigns: ProductDesignSnapshotV1[] = [];
    if (body?.productDesigns != null && !carritoEvento && !canjeVoucher) {
      const pedidosConDiseno = Array.isArray(body.productDesigns)
        ? (body.productDesigns as Array<{ productId?: unknown }>)
            .map((d) => Number(d?.productId))
            .filter((n) => Number.isInteger(n) && n > 0)
        : [];
      const plantillas =
        pedidosConDiseno.length > 0 && productNameById.size > 0
          ? await plantillasCargadasDelAlbum(
              albumId,
              pedidosConDiseno.filter((n) => productNameById.has(n))
            )
          : new Map();
      const validacion = validarDisenosDelPedido({
        raw: body.productDesigns,
        alumno: body.alumno,
        items: orderItemsData.map((it) => {
          const meta = (it.metadata ?? null) as { productId?: unknown } | null;
          const pid = Number(meta?.productId);
          return {
            photoId: it.photoId,
            productId: Number.isInteger(pid) && pid > 0 ? pid : null,
            quantity: it.quantity,
            tipo: it.productType === "DIGITAL" ? ("digital" as const) : ("impresa" as const),
          };
        }),
        albumPhotoIds: new Set(album.photos.map((ph: { id: number }) => ph.id)),
        plantillas,
      });
      if (!validacion.ok) {
        return NextResponse.json({ error: validacion.error, code: "PRODUCT_DESIGN_INVALID" }, { status: 400 });
      }
      productDesigns = validacion.designs;
    }

    // Dónde retira el cliente sus copias (diseño §4.2): sólo la compra común con impresas en un
    // álbum donde retira el cliente. Canje y carrito de evento no lo guardan; sin puntos, nada cambia.
    // El servidor nunca devuelve error por esto (p. ej. CanjeExtrasStep no manda la elección).
    let pickupLabContactId: number | null = null;
    const pickupByAlbum = album.pickupBy ?? null;
    if (
      !carritoEvento &&
      !canjeVoucher &&
      retiraElCliente(pickupByAlbum) &&
      album.userId &&
      orderItemsData.some((it) => it.productType === "PRINT")
    ) {
      let puntos: PuntoDeRetiro[] = [];
      try {
        const contactos = await prisma.photographerLabContact.findMany(consultaPuntosDeRetiro(album.userId));
        puntos = puntosDeRetiroDelAlbum(pickupByAlbum, contactos);
      } catch (err) {
        // Si la consulta falla no se frena la venta: el pedido queda sin punto elegido.
        console.error("[order] puntos de retiro", err);
      }
      // Nunca frena la venta: sin una elección válida queda nulo y el lote usa el predeterminado.
      pickupLabContactId = elegirPuntoDeRetiro(puntos, body?.pickupLabContactId).id;
    }

    const marketplaceFeeCents = Math.round(Number(totals.marketplaceFeeCents) || 0);
    const engineSnapshot = totals.snapshot as Record<string, unknown>;
    let pricingSnapshotForOrder: Prisma.InputJsonValue =
      totals.snapshot as Prisma.InputJsonValue;
    const orderV1Fields: Partial<{
      origin: OrderOrigin;
      checkoutPaymentSource: CheckoutPaymentSource;
    }> = {};
    if (isPreventaPacksV1Enabled()) {
      const v1Lines = buildStandardLinesFromAlbumCheckout(
        orderItemsData.map((r) => ({ subtotalCents: r.subtotalCents })),
        marketplaceFeeCents
      );
      pricingSnapshotForOrder = mergeStandardAlbumCheckoutPricingSnapshotV1(
        engineSnapshot,
        {
          marketplaceFeeCents,
          displayTotalCents: totals.displayTotalCents,
          lines: v1Lines,
        }
      ) as Prisma.InputJsonValue;
      orderV1Fields.origin = OrderOrigin.STANDARD_CHECKOUT;
      orderV1Fields.checkoutPaymentSource = CheckoutPaymentSource.MERCADO_PAGO;
    }
    if (productDesigns.length > 0) {
      pricingSnapshotForOrder = {
        ...((pricingSnapshotForOrder && typeof pricingSnapshotForOrder === "object"
          ? pricingSnapshotForOrder
          : {}) as Record<string, unknown>),
        [PRODUCT_DESIGNS_SNAPSHOT_KEY]: productDesigns,
      } as Prisma.InputJsonValue;
    }
    if (voucher) {
      // Origen y tipo de pago explícitos aunque el flag de preventa esté apagado: el
      // panel y las reconciliaciones los leen para saber que esto no es un cobro de MP.
      orderV1Fields.origin = OrderOrigin.STANDARD_CHECKOUT;
    }

    // ── Videos en el mismo pedido ──────────────────────────────────────────
    // El cliente elige fotos y videos juntos, paga una vez y lo descarga del
    // mismo lugar. Por dentro viven en tablas separadas; desde afuera no se nota.
    //
    // Sin videoIds, todo lo que sigue devuelve los mismos números que antes:
    // addVideosToOrderTotals tiene un test que lo garantiza.
    const requestedVideoIds = !carritoEvento ? parseVideoIdsFromBody(body?.videoIds) : [];

    let videoQuote: Awaited<ReturnType<typeof quoteVideoCart>> | null = null;
    let videoFeePercent = 0;
    if (requestedVideoIds.length > 0 && isVideoMvpEnabled()) {
      videoFeePercent = await resolveClientMarketplaceFeePercent({
        photographerId: album.userId,
        labId: album.selectedLabId ?? null,
      });
      const cartVideos = await loadCartVideos(prisma, albumId, requestedVideoIds);
      videoQuote = quoteVideoCart(cartVideos, videoFeePercent);
      if (videoQuote.rejected.length > 0) {
        console.warn("[order] videos rechazados en el carrito", {
          albumId,
          rejected: videoQuote.rejected,
        });
      }
    }

    const mixedTotals = addVideosToOrderTotals({
      photoTotalArs: Math.round(totals.displayTotalCents),
      photoMarketplaceFeeArs: Math.round(Number(totals.marketplaceFeeCents || 0)),
      videoQuote,
    });
    // El combo cubrió todo: no hay nada que cobrar por Mercado Pago.
    const coveredByVoucher = voucher != null && mixedTotals.totalArs <= 0;
    if (coveredByVoucher) {
      orderV1Fields.checkoutPaymentSource = CheckoutPaymentSource.PREPAID_PACK;
    }

    // Crear el pedido
    const baseData: any = {
      albumId,
      buyerEmail: normalizedBuyerEmail,
      buyerUserId: authUser?.id ?? null,
      buyerName: trimmedBuyerName,
      buyerPhone: rawBuyerPhone || null,
      totalCents: mixedTotals.totalArs,
      status: "PENDING",
      items: {
        create: orderItemsData,
      },
      pricingSnapshot: pricingSnapshotForOrder,
      ...orderV1Fields,
    };

    if (extensionSurchargeCents > 0) {
      baseData.extensionSurchargeCents = extensionSurchargeCents;
    }
    if (pagoSimulado) {
      baseData.isTest = true;
    }
    if (pickupLabContactId != null) {
      baseData.pickupLabContactId = pickupLabContactId;
    }

    const mpCredsPrecheck = await resolveAlbumOrderMercadoPagoCredentials({
      photographerUserId: album?.userId ?? null,
      eventId: album?.eventId ?? null,
    });

    // Sin nadie que pueda cobrar no se arma el pedido: quedaba pendiente para siempre y el
    // comprador volvía a intentarlo. El carrito de evento cobra aparte, en su propia página.
    const frenarSiNadiePuedeCobrar = async (): Promise<NextResponse | null> => {
      if (mpCredsPrecheck.ok || coveredByVoucher || pagoSimulado) return null;
      const esOrganizador = mpCredsPrecheck.code === "ORGANIZER_MP_NOT_CONNECTED";
      if (!esOrganizador) {
        if (carritoEvento) return null;
        if (await puedeCobrarPorPiloto(albumId, album?.userId ?? null)) return null;
      }
      await avisarCompraSinCobro({
        albumId,
        photographerUserId: album?.userId ?? null,
        eventId: album?.eventId ?? null,
        code: mpCredsPrecheck.code,
        buyer: { email: normalizedBuyerEmail, name: trimmedBuyerName, phone: rawBuyerPhone || null },
      });
      return NextResponse.json(
        { error: COMPRA_SIN_COBRO_ERROR, code: mpCredsPrecheck.code },
        { status: 409 }
      );
    };

    const orderItemsSignature = buildOrderItemsSignature(orderItemsData);
    const recentThreshold = new Date(Date.now() - 10 * 60 * 1000);
    // Con canje no se reutiliza un pedido anterior: el combo se reserva para el pedido nuevo.
    // Pago simulado: tampoco, cada compra de la demo arranca un pedido de prueba nuevo.
    // Carrito de evento: tampoco, cada carrito arma su grupo de pedidos nuevo.
    // Con libritos tampoco: el pedido anterior puede tener otras fotos en la tapa o la contratapa.
    const recentCandidates = voucher || pagoSimulado || carritoEvento || productDesigns.length > 0 ? [] : await prisma.order.findMany({
      where: {
        albumId,
        buyerEmail: normalizedBuyerEmail,
        status: "PENDING",
        origin: OrderOrigin.STANDARD_CHECKOUT,
        createdAt: { gte: recentThreshold },
        totalCents: Math.round(totals.displayTotalCents),
        ...(idempotencyKey ? { preCompraPaymentRef: idempotencyKey } : {}),
      },
      orderBy: { id: "desc" },
      take: 10,
      select: {
        id: true,
        totalCents: true,
        mpInitPoint: true,
        mpPreferenceId: true,
        pricingSnapshot: true,
        items: {
          select: {
            photoId: true,
            productType: true,
            size: true,
            finish: true,
            quantity: true,
            priceCents: true,
            subtotalCents: true,
          },
        },
      },
    });
    const reusableOrder = recentCandidates.find((candidate) => {
      // Un pedido del piloto Split 1:N no se reutiliza: si el piloto se apagó o ya no aplica,
      // la compra nueva se vuelve a evaluar y puede ir por Checkout Pro.
      if (leerMarcaPiloto(candidate.pricingSnapshot)) return false;
      // Tampoco uno de un carrito de evento: se paga sólo junto con su grupo.
      if (leerMarcaGrupo(candidate.pricingSnapshot)) return false;
      const candidateSignature = buildOrderItemsSignature(
        candidate.items.map((item) => ({
          photoId: item.photoId,
          productType: item.productType,
          size: item.size,
          finish: item.finish,
          quantity: item.quantity,
          priceCents: item.priceCents,
          subtotalCents: item.subtotalCents,
        }))
      );
      return candidateSignature === orderItemsSignature;
    });
    if (reusableOrder) {
      const frenado = reusableOrder.mpInitPoint ? null : await frenarSiNadiePuedeCobrar();
      if (frenado) return frenado;
      await aplicarRegaloPorImpresa(req, {
        orderId: reusableOrder.id,
        albumId,
        items: reusableOrder.items,
        faceKey: body?.printGiftFaceKey,
        userId: authUser?.id ?? null,
      });
      await prisma.order.update({
        where: { id: reusableOrder.id },
        data: {
          buyerEmail: normalizedBuyerEmail,
          buyerPhone: rawBuyerPhone || null,
          buyerName: trimmedBuyerName,
          ...(pickupLabContactId != null ? { pickupLabContactId } : {}),
        },
      });
      try {
        await syncAlbumOrderPrintMirrorContact(prisma, {
          albumOrderId: reusableOrder.id,
          customerName: trimmedBuyerName,
          customerEmail: normalizedBuyerEmail,
          customerPhone: rawBuyerPhone || null,
        });
      } catch (mirrorErr) {
        console.error("Error actualizando contacto en PrintOrder espejo:", mirrorErr);
      }
      return NextResponse.json(
        {
          id: reusableOrder.id,
          totalCents: reusableOrder.totalCents,
          initPoint: reusableOrder.mpInitPoint,
          preferenceId: reusableOrder.mpPreferenceId,
          reused: true,
        },
        { status: 200 }
      );
    }

    const frenado = await frenarSiNadiePuedeCobrar();
    if (frenado) return frenado;

    if (idempotencyKey) {
      baseData.preCompraPaymentRef = idempotencyKey;
    }

    // Solo items: `photo: true` fuerza SELECT de todas las columnas Photo (p.ej. exifMetadataStatus)
    // y rompe staging cuando el schema Prisma adelanta a la DB.
    const orderCreateInclude = { items: true } as const;

    let order;
    try {
      order = await prisma.order.create({
        data: baseData,
        include: orderCreateInclude,
      });
    } catch (createErr: any) {
      const msg = String(createErr?.message ?? "");
      const fallbackData = { ...baseData };
      if (msg.includes("extensionSurchargeCents") && (msg.includes("Unknown argument") || msg.includes("Unknown column"))) {
        delete fallbackData.extensionSurchargeCents;
      }
      if (msg.includes("pricingSnapshot") && (msg.includes("Unknown argument") || msg.includes("Unknown column"))) {
        delete fallbackData.pricingSnapshot;
      }
      if (msg.includes("buyerUserId") && (msg.includes("Unknown argument") || msg.includes("does not exist"))) {
        delete fallbackData.buyerUserId;
      }
      if (msg.includes("buyerPhone") && (msg.includes("Unknown argument") || msg.includes("Unknown column"))) {
        delete fallbackData.buyerPhone;
      }
      if (msg.includes("buyerName") && (msg.includes("Unknown argument") || msg.includes("Unknown column"))) {
        delete fallbackData.buyerName;
      }
      if (fallbackData !== baseData) {
        order = await prisma.order.create({
          data: fallbackData,
          include: orderCreateInclude,
        });
      } else {
        throw createErr;
      }
    }

    // Medición de DNX Bot: nunca lanza y sin la cookie del bot no consulta la base.
    await vincularPedidoConBot(order.id, req.headers.get("cookie"));

    // Permiso opcional de novedades de este fotógrafo (casilla sin marcar). Nunca lanza.
    if (!carritoEvento) {
      await recordPhotographerNewsConsent(prisma, {
        optIn: body?.photographerNewsOptIn,
        photographerId: album.userId,
        email: normalizedBuyerEmail,
        userId: authUser?.id ?? null,
        albumId,
        orderId: order.id,
      });
    }

    if (voucher) {
      try {
        await attachVoucherToOrder(voucher, order.id);
      } catch (attachErr) {
        console.error("[order] no se pudo reservar el combo", { orderId: order.id, attachErr });
        await prisma.order.update({ where: { id: order.id }, data: { status: "FAILED" } });
        return NextResponse.json(
          { error: EXTERNAL_VOUCHER_ERROR_MESSAGES.redeemed, code: "CANJE_USADO" },
          { status: 409 }
        );
      }
    }

    // Las líneas de video del pedido. Si esto falla, el pedido de fotos ya está
    // creado y sigue siendo válido: se avisa y no se cobran los videos.
    if (videoQuote && videoQuote.items.length > 0) {
      try {
        await prisma.videoOrderItem.createMany({
          data: videoQuote.items.map((item) => ({
            orderId: order.id,
            videoId: item.videoId,
            priceArs: item.priceArs,
            feeArs: item.feeArs,
            subtotalArs: item.subtotalArs,
            feePercent: item.feePercent,
            videoTitle: item.videoTitle,
          })),
          skipDuplicates: true,
        });
        console.info("[order] videos agregados al pedido", {
          orderId: order.id,
          videos: videoQuote.items.length,
          videoTotalArs: videoQuote.clientTotalArs,
        });
      } catch (videoErr: unknown) {
        console.error("[order] no se pudieron agregar los videos al pedido", {
          orderId: order.id,
          error: videoErr instanceof Error ? videoErr.message : String(videoErr),
        });
      }
    }

    // Regalo por impresa (sólo pedidos del comprador: el carrito de evento no trae sus cookies).
    if (!carritoEvento) {
      await aplicarRegaloPorImpresa(req, {
        orderId: order.id,
        albumId,
        items: order.items,
        faceKey: body?.printGiftFaceKey,
        userId: authUser?.id ?? null,
      });
    }

    // Si hay ítems impresos, crear un PrintOrder espejo para el flujo de impresión
    try {
      const printItems = totals.items
        .filter((computed) => computed.component === "PRINT")
        .map((computed) => {
          const original = normalizedItems[computed.inputIndex];
          const fileKey = String(original?.fileKey || "").trim();
          const originalNameRaw = original?.originalName || "";
          const originalName = originalNameRaw
            ? String(originalNameRaw).trim()
            : (fileKey.split("/").pop() || fileKey);
          const finishRaw = original?.finish ?? "BRILLO";
          const acabado = String(finishRaw).trim().toUpperCase() || "BRILLO";
          return {
            fileKey,
            originalName,
            size: String(original?.size || "").trim(),
            acabado,
            quantity: computed.quantity,
            unitPrice: computed.unitPriceCents,
            subtotal: computed.subtotalCents,
          };
        })
        .filter((it) => it.fileKey && it.size && Number.isFinite(it.quantity) && it.quantity > 0);

      if (printItems.length > 0) {
        await createAlbumOrderPrintOrderMirror(prisma, {
          albumOrderId: order.id,
          photographerId: album.userId ?? null,
          customerName: trimmedBuyerName,
          customerEmail: normalizedBuyerEmail,
          customerPhone: rawBuyerPhone || null,
          printItems,
          pricingSnapshot: pricingSnapshotForOrder,
        });
      }
    } catch (err: any) {
      console.error("Error creando PrintOrder espejo para pedido de álbum:", err);
    }

    const { ipAddress, userAgent } = getRequestMetadata(req);
    const termsAcceptedAt = new Date();
    await registerAuditEvent({
      actorUserId: authUser?.id ?? null,
      actorRole: authUser?.role ?? "GUEST",
      targetOrderType: "ALBUM_ORDER",
      targetOrderId: order.id,
      targetAlbumId: albumId,
      eventType: "TERMS_ACCEPTED",
      ipAddress,
      userAgent,
      metadata: {
        ...buildCheckoutTermsAcceptanceMetadata(termsAcceptedAt),
        buyerEmail: normalizedBuyerEmail,
      },
    });

    // El carrito de evento cobra todos sus pedidos juntos en su propia página: acá no se crea
    // ningún cobro (ni Checkout Pro, ni piloto, ni pago simulado).
    if (carritoEvento) {
      return NextResponse.json(
        { id: order.id, totalCents: order.totalCents, carritoEvento: true },
        { status: 201 }
      );
    }

    if (coveredByVoucher && voucher) {
      await prisma.order.update({
        where: { id: order.id },
        data: { status: "PAID", platformCommissionCents: 0 },
      });
      const baseUrl = (process.env.APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
      const { downloadUrl } = await completePrepaidAlbumOrder(order.id, voucher.orderId, baseUrl);
      return NextResponse.json(
        { id: order.id, totalCents: 0, paid: true, coveredByVoucher: true, downloadUrl },
        { status: 201 }
      );
    }

    if (pagoSimulado) {
      // La pantalla de compra sigue igual que con Mercado Pago: va a `initPoint`, que acá es la
      // pantalla del pago simulado (`/pago-simulado/[orderId]`).
      const simulatedInitPoint = `/pago-simulado/${order.id}`;
      console.info("[DEMO] pedido de galería con pago simulado", { orderId: order.id, albumId });
      return NextResponse.json(
        { id: order.id, totalCents: order.totalCents, initPoint: simulatedInitPoint, simulated: true },
        { status: 201 }
      );
    }

    // Piloto Split 1:N: un álbum de la lista cobra con tarjeta y reparto en el momento, en su
    // propia página. Si no corresponde o algo falla, sigue Checkout Pro como siempre.
    const urlPiloto = await desviarAlPilotoSiCorresponde({
      order,
      photographerUserId: album.userId ?? null,
      eventId: album.eventId ?? null,
      items: totals.items.map((it) => ({ productType: it.component })),
      tieneVideos: Boolean(videoQuote && videoQuote.items.length > 0),
      esCanje: voucher != null,
      esPagoSimulado: pagoSimulado,
    });
    if (urlPiloto) {
      return NextResponse.json(
        { id: order.id, totalCents: order.totalCents, initPoint: urlPiloto, split1nPiloto: true },
        { status: 201 }
      );
    }

    // Crear preferencia de pago en Mercado Pago
    try {
      const { createPreference } = await import("@/lib/mercadopago");
      // Usar el total persistido del pedido para evitar desfasajes
      const totalArs = Math.round(order.totalCents);

      const mpCreds = mpCredsPrecheck.ok
        ? mpCredsPrecheck
        : await resolveAlbumOrderMercadoPagoCredentials({
            photographerUserId: album?.userId ?? null,
            eventId: album?.eventId ?? null,
          });
      if (!mpCreds.ok) {
        return NextResponse.json(
          {
            id: order.id,
            totalCents: order.totalCents,
            // El motivo real (ej. "el vendedor tiene que conectar Mercado Pago") es
            // más útil para el comprador que un "error al generar link de pago".
            error: mpCreds.error || "Pedido creado pero error al generar link de pago",
            mpError: mpCreds.error,
            code: mpCreds.code,
          },
          { status: 201 }
        );
      }
      const accessTokenOverride = mpCreds.accessToken;
      const tokenSource =
        mpCreds.collectorType === "ORGANIZER" ? "event_organizer_oauth" : "album_owner_oauth";

      console.log("ORDER MP: creando preferencia", {
        orderId: order.id,
        tokenSource,
        collectorType: mpCreds.collectorType,
      });

      const hasPrint = order.items.some((it) => it.productType === "PRINT");
      let marketplaceFeePlatformOnly = Math.round(Number(totals.marketplaceFeeCents || 0));
      if (album?.userId && marketplaceFeePlatformOnly > 0) {
        const referralDiscount = await applyAndPersistSellerReferralDiscount({
          sellerUserId: album.userId,
          marketplaceFeeCents: marketplaceFeePlatformOnly,
          persist: { orderType: "ALBUM_ORDER", orderId: order.id },
        });
        marketplaceFeePlatformOnly = referralDiscount.marketplaceFeeCents;
      }
      const platformPercentOrder = hasPrint
        ? await resolvePlatformCommissionPercent({
            photographerId: album.userId,
            labId: album.selectedLabId ?? null,
          })
        : await resolveClientMarketplaceFeePercent({
            photographerId: album.userId,
            labId: album.selectedLabId ?? null,
          });
      const checkoutSplit = await buildAlbumOrderMercadoPagoCheckoutSplit({
        orderId: order.id,
        albumId,
        eventId: album.eventId ?? null,
        totalPaidPesos: order.totalCents,
        extensionSurchargePesos: Number(order.extensionSurchargeCents ?? 0),
        platformPercent: platformPercentOrder,
        marketplaceFeePlatformOnlyPesos: marketplaceFeePlatformOnly,
        paymentCollectorType: mpCreds.collectorType,
      });
      // El fee de los videos se suma al del split de fotos: es el mismo 15% y
      // viaja al mismo destino, pero el split de fotos no lo conoce.
      //
      // Sin videos queda EXACTAMENTE el valor que calculó el split de siempre:
      // el tope sólo se aplica cuando efectivamente se sumó algo, para no
      // cambiarle el comportamiento a un pedido de fotos en ningún caso borde.
      const videoFeeArs = videoQuote ? Math.round(videoQuote.feeTotalArs) : 0;
      const marketplaceFee =
        videoFeeArs > 0
          ? Math.min(checkoutSplit.marketplaceFeePesos + videoFeeArs, Math.round(order.totalCents))
          : checkoutSplit.marketplaceFeePesos;
      const component = hasPrint ? "PRINT" : "DIGITAL";

      const { initPoint, preferenceId } = await createPreference(
        {
          title: `Compra de fotos - Pedido #${order.id}`,
          total: totalArs,
          marketplaceFee,
          externalReference: String(order.id),
          metadata: {
            orderType: "ALBUM_ORDER",
            orderId: order.id,
            albumId,
            component,
          },
        },
        {
          accessTokenOverride,
          refreshAccessTokenOnUnauthorized: buildMercadoPagoUnauthorizedRefresher({
            ownerType: "USER",
            ownerId: mpCreds.collectorUserId,
          }),
        }
      );

      await prisma.order.update({
        where: { id: order.id },
        data: {
          mpInitPoint: initPoint,
          mpPreferenceId: preferenceId,
        },
      });

      return NextResponse.json(
        {
          id: order.id,
          totalCents: order.totalCents,
          initPoint,
          preferenceId,
        },
        { status: 201 }
      );
    } catch (mpError: any) {
      // Si falla la creación de preferencia, igual retornamos el pedido creado
      console.error("Error creando preferencia MP para Order:", mpError);
      // Token OAuth vencido/revocado y sin poder renovarlo: el vendedor tiene que reconectar.
      const tokenExpired = isMercadoPagoUnauthorizedError(mpError);
      return NextResponse.json(
        {
          id: order.id,
          totalCents: order.totalCents,
          error: tokenExpired
            ? MP_TOKEN_EXPIRED_BUYER_ERROR
            : "Pedido creado pero error al generar link de pago",
          code: tokenExpired ? MP_TOKEN_EXPIRED_CODE : undefined,
          mpError: String(mpError?.message ?? mpError),
        },
        { status: 201 }
      );
    }
  } catch (err: any) {
    console.error("POST /api/a/[id]/orders ERROR >>>", err);
    return NextResponse.json(
      { error: "Error creando pedido", detail: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}
