/**
 * Página pública de un evento (`/e/<shareSlug>`). Vive en la misma carpeta dinámica que el QR de
 * entrega (`/e/<codigo>`): Next no admite dos nombres de parámetro en el mismo nivel, así que
 * `page.tsx` decide cuál mostrar. El parámetro que recibe sigue llamándose `shareSlug` acá adentro.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { resolveEventPhotographerTerms } from "@/lib/events/terms";
import { getAuthUser } from "@/lib/auth";
import { EventMemberRole, EventMemberStatus, Role } from "@prisma/client";
import { getR2PublicUrl } from "@/lib/r2-client";
import EventJoinBlock from "./EventJoinBlock";
import EventGallery from "./EventGallery";
import EventLocationMapSection from "./EventLocationMapSection";
import EventAlbumShareBlock from "./EventAlbumShareBlock";
import { ensureEventAlbumTitles } from "@/lib/events/event-album";
import { cargarConfigPiloto } from "@/lib/split-1n-piloto/receptores-clf";
import { eventoListoParaCarrito } from "@/lib/split-1n-carrito-evento/evento-listo";
import { carritoActivoParaEvento, resolveCarritoConfig } from "@/lib/split-1n-carrito-evento/config";
import {
  eventPhotoPricingEnrollmentCopy,
  eventPhotoPricingPhotoPickerLine,
  normalizedPricingFromEventDb,
} from "@/lib/event-photo-pricing";
import Link from "next/link";
import { canAccessEventByShareSlug } from "@/lib/public/public-events";

const EVENT_TYPE_LABELS: Record<string, string> = {
  PUBLIC_SESSION: "Sesión pública",
  PRIVATE_SESSION: "Sesión privada",
  SPORTS: "Evento deportivo",
  PUBLIC_PHOTOGRAPHY: "Fotografías públicas",
  THEMATIC_SESSIONS: "Sesiones temáticas",
  COMMERCIAL_SESSIONS: "Sesiones comerciales",
  SCHOOL: "Eventos escolares",
  RELIGIOUS: "Eventos religiosos",
  FESTIVAL: "Festival / Fiesta popular",
  CONFERENCE: "Conferencia / Charla",
  CONCERT: "Recital / Concierto",
  CORPORATE: "Corporativo",
  OTHER: "Otro",
  WEDDING: "Boda",
  BIRTHDAY: "Cumpleaños",
  GRADUATION: "Graduación",
};

const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://compramelafoto.com";

export async function generateEventoMetadata({
  params,
}: {
  params: Promise<{ shareSlug: string }>;
}): Promise<Metadata> {
  const { shareSlug } = await Promise.resolve(params);
  if (!shareSlug) return { title: "Evento no encontrado" };

  const event = await prisma.event.findUnique({
    where: { shareSlug },
    select: { title: true, description: true, coverImageKey: true },
  });
  if (!event) return { title: "Evento no encontrado" };

  const title = `Evento Publicado - ${event.title}`;
  const descriptionText = event.description?.trim()
    ? `${event.title}. ${event.description.trim()}`
    : event.title;
  const coverUrl = event.coverImageKey
    ? getR2PublicUrl(event.coverImageKey)
    : null;

  return {
    title,
    description: descriptionText,
    openGraph: {
      title,
      description: descriptionText,
      url: `${baseUrl}/e/${shareSlug}`,
      siteName: "ComprameLaFoto",
      ...(coverUrl && {
        images: [{ url: coverUrl, width: 1200, height: 630, alt: event.title }],
      }),
    },
    twitter: {
      card: coverUrl ? "summary_large_image" : "summary",
      title,
      description: descriptionText,
      ...(coverUrl && { images: [coverUrl] }),
    },
  };
}

export default async function EventoPublico({
  params,
}: {
  params: Promise<{ shareSlug: string }>;
}) {
  const { shareSlug } = await Promise.resolve(params);
  if (!shareSlug) return notFound();

  const event = await prisma.event.findUnique({
    where: { shareSlug },
    include: {
      invitedPhotographers: { select: { userId: true } },
    },
  });
  if (!event || !canAccessEventByShareSlug(event)) return notFound();

  await ensureEventAlbumTitles(event.id, event.title);

  // Carrito de evento (Split 1:N): sólo si está encendido y todas las partes del evento
  // aceptaron el cobro dividido en Mercado Pago. Si no, la galería lleva a cada álbum.
  const carritoConfig = resolveCarritoConfig();
  const pilotoConfig = carritoConfig.enabled ? await cargarConfigPiloto() : null;
  const carritoEvento =
    pilotoConfig != null &&
    carritoActivoParaEvento(carritoConfig, pilotoConfig, event.id) &&
    (await eventoListoParaCarrito({ piloto: pilotoConfig, carrito: carritoConfig, eventId: event.id }));

  const user = await getAuthUser();
  const isPhotographer =
    !!user &&
    (user.role === Role.PHOTOGRAPHER || user.role === Role.LAB_PHOTOGRAPHER);
  const isPrivateOrInviteOnly =
    event.visibility === "PRIVATE" || event.joinPolicy === "INVITE_ONLY";
  const invitedUserIds = (event.invitedPhotographers ?? []).map((i) => i.userId);
  const isInvited = !!user && invitedUserIds.includes(user.id);
  let membershipStatus: EventMemberStatus | null = null;
  const activePhotographersCount = await prisma.eventMember.count({
    where: {
      eventId: event.id,
      role: EventMemberRole.PHOTOGRAPHER,
      status: EventMemberStatus.ACTIVE,
    },
  });

  if (user) {
    const member = await prisma.eventMember.findUnique({
      where: {
        eventId_userId: { eventId: event.id, userId: user.id },
      },
    });
    membershipStatus = member?.status ?? null;
  }

  const coverUrl = event.coverImageKey
    ? getR2PublicUrl(event.coverImageKey)
    : null;
  const typeLabel = EVENT_TYPE_LABELS[event.type] ?? event.type;
  const uploadsRuleText =
    "El organizador recibe 5 fotos en alta por cada fotógrafo que efectivamente suba fotos al evento.";

  const normalizedPricing = normalizedPricingFromEventDb(event);
  const photoPricingLine = eventPhotoPricingPhotoPickerLine(normalizedPricing);
  const pricingEnrollment = eventPhotoPricingEnrollmentCopy(normalizedPricing);

  const formatDate = (d: Date) =>
    new Date(d).toLocaleString("es-AR", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Argentina/Buenos_Aires",
    });

  return (
    <div className="min-h-screen bg-gray-50">
      {coverUrl && (
        <div className="w-full aspect-[2/1] max-h-[40vh] bg-gray-200">
          <img
            src={coverUrl}
            alt=""
            className="w-full h-full object-cover object-center"
          />
        </div>
      )}
      <header className="bg-white border-b border-gray-200">
        <div className="w-full max-w-4xl mx-auto px-4 py-4 flex items-center justify-between min-w-0">
          <Link href="/" className="text-gray-600 hover:text-gray-900 text-sm truncate min-w-0">
            ← Volver al inicio
          </Link>
          <span className="text-sm text-gray-500 flex-shrink-0">compramelafoto</span>
        </div>
      </header>

      <main className="w-full max-w-4xl mx-auto px-4 py-8 min-w-0 box-border">
        <h1 className="text-2xl font-bold text-gray-900 mb-2 break-words">{event.title}</h1>
        <p className="text-sm text-gray-500 mb-4 break-words">
          {typeLabel}
          {event.city ? ` · ${event.city}` : ""}
        </p>
        <p className="text-gray-600 mb-2 break-words">
          {formatDate(event.startsAt)}
          {event.endsAt ? ` – ${formatDate(event.endsAt)}` : ""}
        </p>
        {event.locationName && (
          <p className="text-gray-600 mb-4 break-words">{event.locationName}</p>
        )}
        <div className="min-w-0">
          <EventLocationMapSection
            latitude={event.latitude}
            longitude={event.longitude}
            locationName={event.locationName}
          />
        </div>
        {event.description && (
          <div className="prose prose-sm text-gray-700 mb-6 min-w-0 max-w-full">
            <p className="whitespace-pre-wrap break-words">{event.description}</p>
          </div>
        )}
        {event.accreditationNotes && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 mb-6 min-w-0">
            <p className="text-sm font-medium text-amber-900 mb-1">
              Instrucciones para acreditarse
            </p>
            <p className="text-sm text-amber-800 whitespace-pre-wrap break-words">
              {event.accreditationNotes}
            </p>
          </div>
        )}

        <p className="text-sm text-gray-500 mb-4">
          {activePhotographersCount} fotógrafo(s) inscrito(s)
          {event.maxPhotographers != null
            ? ` · Cupo: ${event.maxPhotographers}`
            : ""}
          {event.expectedAttendees != null && event.expectedAttendees > 0
            ? ` · Aprox. ${event.expectedAttendees.toLocaleString("es-AR")} asistentes`
            : ""}
        </p>
        {event.expectedAttendees != null && event.expectedAttendees > 0 && (
          <p className="text-sm text-gray-600 mb-4">
            {event.expectedAttendees >= 500
              ? "Evento multitudinario."
              : event.expectedAttendees >= 100
                ? "Evento con gran afluencia de público."
                : "Evento de afluencia moderada."}
          </p>
        )}

        <EventJoinBlock
          shareSlug={shareSlug}
          isLoggedIn={!!user}
          isPhotographer={isPhotographer}
          membershipStatus={membershipStatus}
          joinPolicy={event.joinPolicy}
          maxPhotographers={event.maxPhotographers}
          activePhotographersCount={activePhotographersCount}
          isPrivateOrInviteOnly={isPrivateOrInviteOnly}
          isInvited={isInvited}
          termsText={resolveEventPhotographerTerms(event)}
          uploadsRuleText={uploadsRuleText}
          photoPricingLine={photoPricingLine}
          pricingEnrollment={pricingEnrollment}
        />
        <EventAlbumShareBlock
          shareUrl={`${baseUrl}/e/${shareSlug}`}
          title="Link de invitación para fotógrafos"
          description="Usá este link para invitar fotógrafos al evento y que puedan inscribirse."
          qrLabel="Escaneá o descargá este QR para compartir la invitación."
        />
        <EventAlbumShareBlock
          shareUrl={`${baseUrl}/g/${shareSlug}`}
          title="Link público de la galería"
          description="Este es el link único para compartir la galería del evento con clientes."
          qrLabel="Escaneá o descargá este QR para compartir la galería."
        />
        <EventGallery
          shareSlug={shareSlug}
          carritoEvento={carritoEvento}
        />
      </main>
    </div>
  );
}
