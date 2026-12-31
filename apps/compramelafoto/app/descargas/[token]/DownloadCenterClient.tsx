"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Images,
  Package,
  UserRound,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import type { DownloadCenterData } from "@/lib/digital-download/load-download-center";
import type { DownloadAvailabilityStatus } from "@/lib/digital-download/download-link-policy";

type Props = {
  data: DownloadCenterData;
};

function AvailabilityBadge({ status }: { status: DownloadAvailabilityStatus }) {
  if (status === "expired") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-900">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Vencido
      </span>
    );
  }

  if (status === "expiring_soon") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Próximo a vencer
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Disponible
    </span>
  );
}

function DownloadCenterHeader({ data }: { data: DownloadCenterData }) {
  const albumName = data.albumTitle?.trim() || "Tu álbum";
  const photographer = data.photographerName?.trim() || data.photographerEmail?.trim() || null;
  const photoLabel =
    data.photoCount === 1
      ? "1 fotografía digital comprada"
      : `${data.photoCount} fotografías digitales compradas`;

  return (
    <header className="space-y-6">
      <div className="flex justify-center sm:justify-start">
        <Image
          src="/watermark.png"
          alt="ComprameLaFoto"
          width={40}
          height={40}
          className="h-10 w-10 shrink-0 rounded-full opacity-90 ring-1 ring-black/8"
          priority
        />
      </div>

      <div className="space-y-4 text-center sm:text-left">
        <div className="space-y-2">
          <p className="inline-flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#111827]/45 sm:justify-start">
            <Camera className="h-4 w-4 shrink-0" aria-hidden />
            Tus fotografías ya están listas
          </p>
          <h1 className="text-[1.75rem] font-bold leading-tight tracking-tight text-[#111827] md:text-[2.125rem]">
            {albumName}
          </h1>
        </div>

        <div className="flex flex-col items-center gap-3 sm:items-start">
          <p className="inline-flex items-center gap-2 text-sm text-[#111827]/70">
            <Images className="h-4 w-4 shrink-0 text-[#111827]/45" aria-hidden />
            {photoLabel}
          </p>

          <p className="inline-flex items-center gap-2 text-sm text-[#111827]/70">
            <CalendarDays className="h-4 w-4 shrink-0 text-[#111827]/45" aria-hidden />
            Comprada el{" "}
            <span className="font-medium text-[#111827]">{data.purchasedAtLabel}</span>
          </p>

          {photographer ? (
            <p className="text-sm leading-relaxed text-[#111827]/70">
              <span className="inline-flex items-center gap-1.5">
                <UserRound className="h-4 w-4 shrink-0 text-[#111827]/45" aria-hidden />
                Fotografías realizadas por:
              </span>{" "}
              <span className="font-semibold text-[#111827]">{photographer}</span>
            </p>
          ) : null}

          <AvailabilityBadge status={data.availability.status} />
        </div>
      </div>
    </header>
  );
}

function StatusBanner({ data }: { data: DownloadCenterData }) {
  const { status, daysRemaining, expiresAtLabel } = data.availability;

  if (status === "expired") {
    return (
      <Card className="border-red-200/80 bg-red-50/90 !p-5 shadow-none md:!p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
          <span className="mx-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-200 bg-white text-red-700 sm:mx-0">
            <AlertCircle className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-2 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <AvailabilityBadge status="expired" />
              <p className="text-sm font-semibold text-red-950">Período de descarga finalizado</p>
            </div>
            <p className="text-sm leading-relaxed text-red-900/90">
              El acceso online finalizó. Si necesitás ayuda, contactá al fotógrafo
              {data.photographerName || data.photographerEmail
                ? ` (${data.photographerName ?? data.photographerEmail})`
                : ""}{" "}
              o al{" "}
              <Link
                href={data.supportUrl}
                className="rounded-sm font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2"
              >
                soporte de ComprameLaFoto
              </Link>
              .
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const cardTone =
    status === "expiring_soon"
      ? "border-amber-200/80 bg-amber-50/50"
      : "border-emerald-200/70 bg-emerald-50/40";

  const daysLabel =
    daysRemaining === 1 ? "Queda 1 día" : `Quedan ${daysRemaining} días`;

  return (
    <Card className={cn("!p-5 shadow-none md:!p-6", cardTone)}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
          <AvailabilityBadge status={status} />
        </div>

        <dl className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2">
          <div className="min-w-0 rounded-2xl border border-[#111827]/6 bg-white/70 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#111827]/45">
              Disponible hasta
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-[#111827]">
              {expiresAtLabel}
            </dd>
          </div>
          <div className="min-w-0 rounded-2xl border border-[#111827]/6 bg-white/70 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#111827]/45">
              Tiempo restante
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-[#111827]">{daysLabel}</dd>
          </div>
        </dl>

        <p className="text-sm leading-relaxed text-[#111827]/70">
          Las fotografías son tuyas para siempre. La descarga online estará disponible hasta la
          fecha indicada.
        </p>
      </div>
    </Card>
  );
}

function ZipSection({
  data,
  zipState,
}: {
  data: DownloadCenterData;
  zipState: DownloadCenterData["zip"];
}) {
  if (data.availability.status === "expired" || data.photoCount <= 1) {
    return null;
  }

  if (zipState.status === "ready") {
    return (
      <Card className="!p-4 shadow-[0_4px_14px_rgba(17,24,39,0.04)] md:!p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#111827]/8 bg-[#fafafa] text-[#111827]/50">
              <Package className="h-4 w-4" aria-hidden />
            </span>
            <p className="text-sm text-[#111827]/70">
              Descargar todas las fotografías juntas{" "}
              <span className="text-[#111827]/45">(ZIP)</span>
            </p>
          </div>
          <Button
            variant="outline"
            size="md"
            className="w-full shrink-0 whitespace-nowrap sm:w-auto"
            onClick={() => window.location.assign(zipState.downloadUrl)}
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden />
            Descargar ZIP
          </Button>
        </div>
      </Card>
    );
  }

  if (zipState.status === "preparing") {
    return (
      <Card className="!p-4 shadow-[0_4px_14px_rgba(17,24,39,0.04)] md:!p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#111827]/8 bg-[#fafafa] text-[#111827]/50">
            <Package className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#111827]/80">ZIP en preparación</p>
            <p className="mt-1 text-xs leading-relaxed text-[#111827]/55">
              Mientras tanto podés descargar cada foto por separado. El botón ZIP aparecerá cuando
              esté listo.
            </p>
            {typeof zipState.progressPercent === "number" ? (
              <p className="mt-2 text-xs text-[#111827]/45">
                Progreso: {zipState.progressPercent}%
              </p>
            ) : null}
          </div>
        </div>
      </Card>
    );
  }

  if (zipState.status === "error") {
    return (
      <Card className="border-amber-200/80 bg-amber-50/80 !p-4 text-sm text-amber-950 shadow-none md:!p-5">
        No pudimos preparar el ZIP automáticamente. Podés descargar las fotos una por una.
      </Card>
    );
  }

  return null;
}

/** «Con cualquier impresa, todas las fotos donde aparece van de regalo». */
function PrintGiftBanner({ data }: { data: DownloadCenterData }) {
  const gift = data.printGift;
  if (!gift) return null;
  const newCount = data.growingPack?.newCount ?? 0;
  const cuantas =
    gift.giftCount === 1
      ? "1 foto donde aparece va de regalo"
      : `${gift.giftCount} fotos donde aparece van de regalo`;
  return (
    <Card className="border-emerald-200/70 bg-emerald-50/50 !p-4 shadow-none md:!p-5">
      <p className="text-sm font-semibold text-emerald-950">
        {gift.giftCount > 0 ? `🎁 ${cuantas}` : "🎁 Tus fotos de regalo"}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-emerald-900/80">
        Por comprar fotos impresas, te regalamos en digital todas las fotos donde aparece la persona
        de tu selfie. Las marcamos con «De regalo» y se descargan igual que las demás.
      </p>
      {gift.keepsAdding ? (
        <p className="mt-1 text-sm leading-relaxed text-emerald-900/80">
          Si el fotógrafo sube más fotos donde aparece, se suman acá solas y te avisamos por mail.
          Pueden tardar unas horas en aparecer.
        </p>
      ) : null}
      {newCount > 0 ? (
        <p className="mt-2 text-sm font-medium text-emerald-900">
          {newCount === 1
            ? "Hay 1 foto nueva desde tu última visita."
            : `Hay ${newCount} fotos nuevas desde tu última visita.`}
        </p>
      ) : null}
    </Card>
  );
}

/** Pack «Todas mis fotos» de un evento de varios días: cuenta que el panel sigue sumando fotos. */
function GrowingPackBanner({ data }: { data: DownloadCenterData }) {
  if (data.printGift) return <PrintGiftBanner data={data} />;
  const growing = data.growingPack;
  if (!growing) return null;
  const nuevas =
    growing.newCount > 0
      ? growing.newCount === 1
        ? "Hay 1 foto nueva desde tu última visita."
        : `Hay ${growing.newCount} fotos nuevas desde tu última visita.`
      : null;
  return (
    <Card className="border-emerald-200/70 bg-emerald-50/50 !p-4 shadow-none md:!p-5">
      <p className="text-sm font-semibold text-emerald-950">
        {growing.active
          ? "Este evento sigue sumando fotos"
          : "El fotógrafo terminó de subir este evento. Estas son todas tus fotos."}
      </p>
      {growing.active ? (
        <p className="mt-1 text-sm leading-relaxed text-emerald-900/80">
          Cuando el fotógrafo suba fotos nuevas en las que aparezcas, se suman acá solas y te avisamos
          por mail. Pueden tardar unas horas en aparecer.
        </p>
      ) : null}
      {nuevas ? <p className="mt-2 text-sm font-medium text-emerald-900">{nuevas}</p> : null}
    </Card>
  );
}

function PhotoCard({
  photo,
  index,
}: {
  photo: DownloadCenterData["photos"][number];
  index: number;
}) {
  const label = `Foto ${index + 1}`;

  return (
    <li className="min-w-0">
      <Card className="!rounded-2xl !p-0 overflow-hidden">
        <div className="relative aspect-[3/4] w-full bg-[#eceff3]">
          <Image
            src={photo.previewUrl}
            alt={label}
            fill
            className="object-cover"
            sizes="(max-width: 399px) 100vw, (max-width: 639px) 50vw, (max-width: 1023px) 33vw, 25vw"
            unoptimized
          />
          {photo.isNew || photo.isGift ? (
            <span className="absolute left-2 top-2 flex flex-wrap gap-1">
              {photo.isNew ? (
                <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white shadow">
                  Nueva
                </span>
              ) : null}
              {photo.isGift ? (
                <span className="rounded-full bg-[#c27b3d] px-2.5 py-0.5 text-xs font-semibold text-white shadow">
                  De regalo
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
        <div className="p-2.5 sm:p-3">
          <p className="sr-only">{photo.filename}</p>
          <Button
            variant="primary"
            size="md"
            className="w-full whitespace-nowrap"
            onClick={() => window.location.assign(photo.downloadUrl)}
          >
            <Download className="hidden h-4 w-4 shrink-0 min-[400px]:inline" aria-hidden />
            <span className="min-[400px]:hidden">Descargar</span>
            <span className="hidden min-[400px]:inline">Descargar foto</span>
          </Button>
        </div>
      </Card>
    </li>
  );
}

/**
 * Los videos comprados, en la misma pantalla que las fotos.
 *
 * No entran en el zip: cada video pesa cientos de megas y meterlos en un
 * archivo comprimido haría esperar al cliente por algo que ya puede bajar.
 */
function VideosSection({ data }: { data: DownloadCenterData }) {
  if (!data.videos || data.videos.length === 0) return null;

  return (
    <section aria-label="Videos comprados" className="min-w-0">
      <h2 className="mb-3 text-base font-semibold text-[#111827]">
        {data.videos.length === 1 ? "Tu video" : `Tus ${data.videos.length} videos`}
      </h2>
      <ul className="flex flex-col gap-3">
        {data.videos.map((video) => (
          <li
            key={video.videoId}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e5e7eb] bg-white px-4 py-3"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-[#111827]">{video.title}</p>
              <p className="text-xs text-[#6b7280]">
                {video.durationLabel ? `${video.durationLabel} · ` : ""}
                Calidad original, sin marca de agua
              </p>
            </div>
            {video.available && video.downloadUrl ? (
              <a
                href={video.downloadUrl}
                className="whitespace-nowrap rounded-lg bg-[#111827] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#374151]"
              >
                Descargar
              </a>
            ) : (
              <span className="text-xs text-[#b91c1c]">{video.unavailableReason}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Los diseños aprobados por el fotógrafo (carpeta, póster…), con PDF para imprimir y JPG. */
function DesignsSection({ data }: { data: DownloadCenterData }) {
  if (!data.designs || data.designs.length === 0) return null;
  return (
    <section aria-label="Diseños" className="min-w-0">
      <h2 className="mb-3 text-base font-semibold text-[#111827]">
        {data.designs.length === 1 ? "Tu diseño" : `Tus ${data.designs.length} diseños`}
      </h2>
      <ul className="flex flex-col gap-3">
        {data.designs.map((design) => (
          <li key={design.id} className="rounded-lg border border-[#e5e7eb] bg-white p-4">
            <p className="font-medium text-[#111827]">{design.name}</p>
            {design.jpgUrls[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={design.jpgUrls[0]}
                alt={design.name}
                className="mt-3 w-full max-w-xl rounded-md border border-[#e5e7eb]"
              />
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {design.jpgUrls.map((url, i) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="whitespace-nowrap rounded-lg bg-[#111827] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#374151]"
                >
                  {design.jpgUrls.length > 1 ? `Imagen ${i + 1}` : "Descargar imagen"}
                </a>
              ))}
              {design.pdfUrl ? (
                <a
                  href={design.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="whitespace-nowrap rounded-lg border border-[#d1d5db] px-4 py-2 text-sm font-medium text-[#111827] transition hover:bg-[#f9fafb]"
                >
                  PDF para imprimir
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function DownloadCenterClient({ data }: Props) {
  const [isMobile, setIsMobile] = useState(false);
  const [zipState, setZipState] = useState(data.zip);
  const isExpired = data.availability.status === "expired";

  useEffect(() => {
    setZipState(data.zip);
  }, [data.zip]);

  useEffect(() => {
    if (isExpired || data.photoCount <= 1 || zipState.status !== "preparing") {
      return;
    }

    const poll = async () => {
      try {
        const res = await fetch(`/api/orders/${data.orderId}/zip-status`);
        const json = await res.json();
        if (!res.ok || !json?.zip) return;
        if (json.zip.status === "completed" && json.zip.downloadUrl) {
          setZipState({ status: "ready", downloadUrl: json.zip.downloadUrl });
        } else if (json.zip.status === "error") {
          setZipState({ status: "error" });
        } else {
          setZipState({
            status: "preparing",
            progressPercent:
              typeof json.zip.progressPercent === "number" ? json.zip.progressPercent : null,
            currentStep: json.zip.currentStep ?? null,
          });
        }
      } catch {
        // noop
      }
    };

    poll();
    const interval = setInterval(poll, 4000);
    return () => clearInterval(interval);
  }, [data.orderId, data.photoCount, isExpired, zipState.status]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return (
    <main className="ds-page-shell min-h-screen overflow-x-hidden bg-[#fafafa]">
      <div className="container-custom py-8 md:py-12">
        <div className="ds-gallery-inner ds-stack-section">
          <DownloadCenterHeader data={data} />

          <StatusBanner data={data} />
          <GrowingPackBanner data={data} />

          {!isExpired ? (
            <section aria-label="Galería de fotos compradas" className="min-w-0">
              <ul className="ds-gallery-grid">
                {data.photos.map((photo, index) => (
                  <PhotoCard key={photo.photoId} photo={photo} index={index} />
                ))}
              </ul>
            </section>
          ) : null}

          {!isExpired && isMobile ? (
            <p className="text-center text-xs leading-relaxed text-[#111827]/50">
              En el celular, descargá cada foto por separado para guardarlas más fácil en tu
              galería.
            </p>
          ) : null}

          {!isExpired ? <DesignsSection data={data} /> : null}
          {!isExpired ? <VideosSection data={data} /> : null}

          {!isExpired ? <ZipSection data={data} zipState={zipState} /> : null}
        </div>
      </div>
    </main>
  );
}
