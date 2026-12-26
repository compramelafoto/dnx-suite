import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { shouldUseIntlFlow, computeIntlTotalsFromSubtotal } from "@/lib/international/intl-order";
import { parseIntlCheckoutPhotoIds } from "@/lib/international/intl-gallery";
import { parseIntlCheckoutVideoIds, quoteIntlVideoCart } from "@/lib/international/intl-video";
import { intlPrintProductLabel, intlPrintProductsForAlbum } from "@/lib/international/intl-print";
import { formatMoney } from "@/lib/international/money";
import { loadCartVideos } from "@/lib/videos/create-video-order";
import { isVideoMvpEnabled } from "@/lib/videos/video-feature-flag";
import { buildPhotoViewApiUrl } from "@/lib/images/public-photo-view-url";
import { consultaPuntosDeRetiro, puntosDeRetiroDelAlbum } from "@/lib/print-batches/puntos-de-retiro";
import { intlPaymentOptionsForPhotographer } from "@/lib/international/intl-order-service";
import IntlCheckoutClient from "./IntlCheckoutClient";

export const dynamic = "force-dynamic";

/** CLF internacional (piloto): compra de fotos digitales, impresas y videos en la moneda del álbum. */
export default async function ComprarIntlPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fotos?: string; videos?: string }>;
}) {
  const { id } = await params;
  const { fotos, videos } = await searchParams;
  const albumId = Number(id);
  if (!Number.isInteger(albumId) || albumId <= 0) notFound();

  const album = await prisma.album.findUnique({
    where: { id: albumId },
    select: {
      id: true,
      title: true,
      userId: true,
      currency: true,
      digitalPhotoPriceCents: true,
      enableDigitalPhotos: true,
      enablePrintedPhotos: true,
      pickupBy: true,
    },
  });
  if (!album || !shouldUseIntlFlow(album.currency)) notFound();
  const currency = album.currency;

  const requested = parseIntlCheckoutPhotoIds(fotos ?? null);
  const photos = requested.length
    ? await prisma.photo.findMany({
        where: { id: { in: requested }, albumId, isRemoved: false },
        select: { id: true },
      })
    : [];
  // Mismo orden en el que el cliente las eligió.
  const photoIds = requested.filter((pid) => photos.some((p) => p.id === pid));

  const digitalUnit =
    album.enableDigitalPhotos !== false && (album.digitalPhotoPriceCents ?? 0) > 0 ? album.digitalPhotoPriceCents! : null;

  const printProducts =
    album.enablePrintedPhotos !== false && photoIds.length > 0
      ? intlPrintProductsForAlbum(
          await prisma.photographerProduct.findMany({
            where: { userId: album.userId },
            select: { id: true, name: true, size: true, acabado: true, retailPrice: true, currency: true, isActive: true, albumId: true },
          }),
          album.id,
          currency,
        )
      : [];

  const pickupPoints =
    printProducts.length > 0
      ? puntosDeRetiroDelAlbum(album.pickupBy, await prisma.photographerLabContact.findMany(consultaPuntosDeRetiro(album.userId)))
      : [];

  const requestedVideos = isVideoMvpEnabled() ? parseIntlCheckoutVideoIds(videos ?? null) : [];
  const videoQuote = requestedVideos.length
    ? quoteIntlVideoCart(await loadCartVideos(prisma, albumId, requestedVideos), currency)
    : null;

  // Cómo puede pagar el comprador (Wompi primero en Colombia). Solo medio y etiqueta, nunca claves.
  const intlPaymentOptions = await intlPaymentOptionsForPhotographer(album.userId, currency);

  // Precios que ve el cliente: los del fotógrafo + 15 %, por unidad.
  const client = (stored: number) => computeIntlTotalsFromSubtotal(stored, currency).totalStored;

  return (
    <IntlCheckoutClient
      albumId={album.id}
      albumTitle={album.title}
      currency={currency}
      photos={photoIds.map((pid) => ({ id: pid, thumbUrl: buildPhotoViewApiUrl(pid, album.id, "thumb") }))}
      digitalUnitStored={digitalUnit}
      digitalLabel={digitalUnit ? formatMoney(client(digitalUnit), currency) : null}
      printOptions={printProducts.map((p) => ({
        id: p.id,
        label: intlPrintProductLabel(p),
        size: p.size,
        unitStored: p.unitStored,
        priceLabel: formatMoney(client(p.unitStored), currency),
      }))}
      pickupPoints={pickupPoints}
      videos={(videoQuote?.items ?? []).map((v) => ({
        id: v.videoId,
        title: v.videoTitle,
        priceStored: v.priceStored,
        priceLabel: formatMoney(client(v.priceStored), currency),
      }))}
      unavailableVideos={(videoQuote?.rejected ?? []).length}
      videosInUrl={typeof videos === "string" && videos.trim() !== ""}
      intlPaymentOptions={intlPaymentOptions}
    />
  );
}
