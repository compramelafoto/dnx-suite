import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { shouldUseIntlFlow, computeIntlDigitalTotals, computeIntlTotalsFromSubtotal } from "@/lib/international/intl-order";
import { parseIntlCheckoutPhotoIds } from "@/lib/international/intl-gallery";
import { parseIntlCheckoutVideoIds, quoteIntlVideoCart } from "@/lib/international/intl-video";
import { formatMoney } from "@/lib/international/money";
import { loadCartVideos } from "@/lib/videos/create-video-order";
import { isVideoMvpEnabled } from "@/lib/videos/video-feature-flag";
import IntlCheckoutClient from "./IntlCheckoutClient";

export const dynamic = "force-dynamic";

/** CLF internacional (piloto): compra de fotos digitales y videos en la moneda del álbum. */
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
    select: { id: true, title: true, currency: true, digitalPhotoPriceCents: true },
  });
  if (!album || !shouldUseIntlFlow(album.currency)) notFound();

  const requested = parseIntlCheckoutPhotoIds(fotos ?? null);
  const photos = requested.length
    ? await prisma.photo.findMany({
        where: { id: { in: requested }, albumId, isRemoved: false },
        select: { id: true },
      })
    : [];
  const photoIds = photos.map((p) => p.id);
  const unit = album.digitalPhotoPriceCents ?? 0;

  const requestedVideos = isVideoMvpEnabled() ? parseIntlCheckoutVideoIds(videos ?? null) : [];
  const videoQuote = requestedVideos.length
    ? quoteIntlVideoCart(await loadCartVideos(prisma, albumId, requestedVideos), album.currency)
    : null;
  const videoLines = (videoQuote?.items ?? []).map((v) => ({
    id: v.videoId,
    title: v.videoTitle,
    priceLabel: formatMoney(computeIntlTotalsFromSubtotal(v.priceStored, album.currency).totalStored, album.currency),
  }));

  const totals = computeIntlTotalsFromSubtotal(
    (photoIds.length > 0 ? unit * photoIds.length : 0) + (videoQuote?.subtotalStored ?? 0),
    album.currency,
  );
  const photosOk = photoIds.length === 0 || unit > 0;
  const hasSomething = photoIds.length > 0 || videoLines.length > 0;

  return (
    <IntlCheckoutClient
      albumId={album.id}
      albumTitle={album.title}
      photoIds={photoIds}
      videos={videoLines}
      unavailableVideos={(videoQuote?.rejected ?? []).length}
      videosInUrl={typeof videos === "string" && videos.trim() !== ""}
      unitLabel={formatMoney(computeIntlDigitalTotals({ unitPriceStored: unit, photoCount: 1, currency: album.currency }).totalStored, album.currency)}
      totalLabel={formatMoney(totals.totalStored, album.currency)}
      canBuy={hasSomething && photosOk && (videoQuote?.rejected.length ?? 0) === 0}
    />
  );
}
