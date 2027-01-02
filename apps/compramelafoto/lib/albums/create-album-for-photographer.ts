/**
 * Creación de un álbum por un fotógrafo: todas las reglas de POST /api/dashboard/albums
 * (Mercado Pago vinculado, laboratorio con álbumes habilitados, precio mínimo, impresas con
 * productos cargados, escuela propia, comisión, etc.). La usan el panel y el conector con Claude,
 * así ninguna regla se duplica. Devuelve el estado HTTP y el cuerpo tal como los respondía la ruta.
 */
import crypto from "crypto";
import type { AuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AlbumMode, EventType, OrganizerCommissionAppliesTo, Role } from "@/lib/prisma";
import { parseHiddenSelfieRetentionDays } from "@/lib/albums/hidden-selfie-retention";
import { ensureAlbumPhotosQueuedForHiddenMode } from "@/lib/hidden-album/prepare-hidden-album-photos";
import { resolveNewAlbumCurrency } from "@/lib/international/album-currency";
import { TERMS_VERSION } from "@/lib/terms/photographerTerms";
import { encodeGeohash } from "@/lib/geo";
import { eventPhotographerAlbumVisibilityForEventJoin } from "@/lib/events/event-photographer-album-visibility";
import { decodeCourseSlotKey } from "@/lib/school-roster/course-slot-key";
import { ensureAlbumRosterFromEnrollments } from "@/lib/school-roster/ensure-album-roster-from-enrollments";
import { resolveCreateAlbumSaleChannels } from "@/lib/albums/resolve-create-album-sale-channels";
import {
  LAST_ALBUM_SCAN_PROTECTION_QUERY,
  pickDefaultScanProtectionEnabled,
} from "@/lib/albums/default-scan-protection";
import {
  parseAlbumEventScheduleInput,
  validateAlbumEventSchedule,
} from "@/lib/albums/album-event-datetime";
import { MP_SETTINGS_URL, missingCollectionMessage, photographerCanCollect } from "@/lib/international/own-mp-account";
import { shouldUseIntlFlow } from "@/lib/international/intl-order";

export type CreateAlbumResult = {
  status: number;
  body: Record<string, unknown>;
  /** Sólo cuando se creó un álbum nuevo (no al sumarse a uno existente). */
  createdAlbumId?: number;
};

function json(body: Record<string, unknown>, init?: { status?: number }): CreateAlbumResult {
  return { status: init?.status ?? 200, body };
}

function parseSelectedCourseKeysFromBody(raw: unknown): { ok: false; error: string } | { ok: true; keys: string[] } {
  if (raw === undefined || raw === null) return { ok: true, keys: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: "selectedCourseKeys debe ser un arreglo de textos" };
  }
  const keys: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      return { ok: false, error: "Cada clave de curso debe ser texto" };
    }
    const t = item.trim();
    if (!t) continue;
    if (decodeCourseSlotKey(t) === null) {
      return { ok: false, error: "Clave de curso inválida" };
    }
    keys.push(t);
  }
  return { ok: true, keys: [...new Set(keys)] };
}

async function photographerHasActiveProducts(userId: number): Promise<boolean> {
  const prismaAny = prisma as any;
  if (!prismaAny.photographerProduct?.findFirst) {
    return true;
  }
  const product = await prismaAny.photographerProduct.findFirst({
    where: { userId, isActive: true },
    select: { id: true },
  });
  return Boolean(product);
}


// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function createAlbumForPhotographer(user: Pick<AuthUser, "id" | "role">, body: any): Promise<CreateAlbumResult> {
  // Conexión de siempre o, fuera de Argentina, la cuenta propia de «Cobros internacionales».
  if (!(await photographerCanCollect(user.id))) {
    return json(
      {
        error: await missingCollectionMessage(user.id, "Debés vincular tu cuenta de Mercado Pago para crear álbumes."),
        redirectUrl: MP_SETTINGS_URL,
      },
      { status: 403 }
    );
  }

  // Si es LAB_PHOTOGRAPHER, verificar que tenga soyFotografo habilitado
  if (user.role === Role.LAB_PHOTOGRAPHER) {
    const lab = await prisma.lab.findFirst({
      where: { userId: user.id },
      select: { soyFotografo: true },
    });
    if (!lab || !lab.soyFotografo) {
      return json(
        { error: "Debés habilitar la funcionalidad de álbumes en la configuración del laboratorio." },
        { status: 403 }
      );
    }
  }

  const {
    title,
    location,
    eventDate,
    eventStartTime,
    eventEndTime,
    albumProfitMarginPercent,
    printPricingSource,
    digitalPhotoPriceCents,
    selectedLabId,
    pickupBy,
    enablePrintedPhotos,
    enableDigitalPhotos,
    includeDigitalWithPrint,
    digitalWithPrintDiscountPercent,
    showComingSoonMessage,
    isPublic,
    hiddenPhotosEnabled,
    hiddenSelfieRetentionDays,
    termsAccepted,
    digitalDiscount5Plus,
    digitalDiscount10Plus,
    digitalDiscount20Plus,
    digitalDiscount30Plus,
    joinAlbumId,
    eventId: linkEventId,
    mode: bodyMode,
    latitude: bodyLatitude,
    longitude: bodyLongitude,
  } = body;

  // Si se quiere unirse a un álbum existente
  if (joinAlbumId) {
    const albumId = parseInt(String(joinAlbumId));
    if (!isNaN(albumId) && albumId > 0) {
      // Verificar que el álbum existe y es público
      const existingAlbum = await prisma.album.findUnique({
        where: { id: albumId },
        select: {
          id: true,
          title: true,
          isPublic: true,
          isHidden: true,
          userId: true,
          _count: {
            select: {
              photos: { where: { isRemoved: false } },
            },
          },
        },
      });

      if (!existingAlbum) {
        return json(
          { error: "Álbum no encontrado" },
          { status: 404 }
        );
      }

      if (existingAlbum.isHidden || !existingAlbum.isPublic) {
        return json(
          { error: "Este álbum no está disponible para colaboración" },
          { status: 403 }
        );
      }

      if (existingAlbum.userId === user.id) {
        return json(
          { error: "Ya sos el creador de este álbum" },
          { status: 400 }
        );
      }

      // Retornar el álbum existente (el usuario puede empezar a subir fotos)
      return json({
        id: existingAlbum.id,
        title: existingAlbum.title,
        isPublic: existingAlbum.isPublic,
        isHidden: existingAlbum.isHidden,
        userId: existingAlbum.userId,
        photosCount: existingAlbum._count.photos,
        joined: true,
      });
    }
  }

  let linkedEvent: {
    id: number;
    type: EventType;
    latitude: number;
    longitude: number;
    city: string;
    startsAt: Date;
    endsAt: Date | null;
  } | null = null;
  if (linkEventId !== undefined && linkEventId !== null && linkEventId !== "") {
    const eid = parseInt(String(linkEventId), 10);
    if (!Number.isFinite(eid) || eid <= 0) {
      return json({ error: "ID de evento inválido" }, { status: 400 });
    }
    const membership = await prisma.eventMember.findUnique({
      where: { eventId_userId: { eventId: eid, userId: user.id } },
      include: { event: true },
    });
    if (!membership || membership.status !== "ACTIVE" || !membership.event) {
      return json({ error: "No estás inscrito en este evento" }, { status: 403 });
    }
    const ev = membership.event;
    if (ev.archivedAt) {
      return json({ error: "Este evento no está disponible" }, { status: 404 });
    }
    const existingForEvent = await prisma.album.findFirst({
      where: { eventId: eid, userId: user.id, deletedAt: null },
      select: { id: true },
    });
    if (existingForEvent) {
      return json(
        {
          error: "Ya tenés un álbum para este evento.",
          existingAlbumId: existingForEvent.id,
        },
        { status: 409 }
      );
    }
    const now = new Date();
    const ended = ev.endsAt ? ev.endsAt < now : ev.startsAt < now;
    if (!ev.uploadsEnabled && !ended) {
      return json(
        { error: "La subida de fotos todavía no está habilitada para este evento." },
        { status: 400 }
      );
    }
    linkedEvent = {
      id: ev.id,
      type: ev.type,
      latitude: ev.latitude,
      longitude: ev.longitude,
      city: ev.city,
      startsAt: ev.startsAt,
      endsAt: ev.endsAt,
    };
  }

  if (!title || typeof title !== "string" || !title.trim()) {
    return json(
      { error: "El título del álbum es requerido" },
      { status: 400 }
    );
  }

  /** Solo si llega desde clientes nuevos (p. ej. wizard). Omitido ⇒ default del schema (@default(SIMPLE)). */
  let validatedAlbumMode: AlbumMode | undefined;
  if (
    bodyMode !== undefined &&
    bodyMode !== null &&
    !(typeof bodyMode === "string" && bodyMode.trim() === "")
  ) {
    const normalized =
      typeof bodyMode === "string"
        ? bodyMode.trim().toUpperCase()
        : String(bodyMode).trim().toUpperCase();
    const allowed = Object.values(AlbumMode) as string[];
    if (!allowed.includes(normalized)) {
      return json(
        {
          error: `Modo de álbum inválido. Recibido: "${String(bodyMode).trim()}". Valores permitidos: ${allowed.join(", ")}.`,
        },
        { status: 400 }
      );
    }
    validatedAlbumMode = normalized as AlbumMode;
  }

  // Coordenadas opcionales (georeferenciación del álbum fuera de flujo eventId)
  let optionalGeo: { latitude: number; longitude: number; geohash: string } | null = null;
  if (
    bodyLatitude !== undefined &&
    bodyLatitude !== null &&
    bodyLongitude !== undefined &&
    bodyLongitude !== null
  ) {
    const lat = Number(bodyLatitude);
    const lng = Number(bodyLongitude);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      optionalGeo = { latitude: lat, longitude: lng, geohash: encodeGeohash(lat, lng) };
    }
  }

  // Parsear margen de ganancia si viene (mínimo 0% para habilitar)
  let parsedMargin: number | null = null;
  if (albumProfitMarginPercent !== undefined && albumProfitMarginPercent !== null) {
    const parsed = parseFloat(String(albumProfitMarginPercent));
    if (!isNaN(parsed)) {
      parsedMargin = parsed >= 0 ? parsed : null;
    }
  }

  // Moneda del álbum (otra que pesos para fotógrafos de afuera): el mínimo del sistema es en pesos.
  const newAlbumCurrency = await resolveNewAlbumCurrency(user.id);
  // Parsear precio digital si viene (mínimo definido por configuración)
  let parsedDigital: number | null = null;
  if (digitalPhotoPriceCents !== undefined && digitalPhotoPriceCents !== null) {
    const parsed = parseInt(String(digitalPhotoPriceCents));
    if (!isNaN(parsed) && parsed >= 0) {
      // Validar precio mínimo desde AppConfig
      const appConfig = await prisma.appConfig.findUnique({ where: { id: 1 } });
    const minPrice = shouldUseIntlFlow(newAlbumCurrency) ? 0 : appConfig?.minDigitalPhotoPrice ?? 5000;
      parsedDigital = parsed >= minPrice ? parsed : null;
    }
  }

  // Generar slug único
  let publicSlug: string;
  let attempts = 0;
  do {
    const randomString = crypto.randomBytes(4).toString("hex");
    publicSlug = `${title.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${randomString}`;
    attempts++;
    if (attempts > 10) {
      publicSlug = crypto.randomUUID();
      break;
    }
  } while (await prisma.album.findUnique({ where: { publicSlug } }));

  // Fecha/horario del evento (álbumes sin evento vinculado)
  let standaloneSchedule: {
    eventDate: Date | null;
    startsAt: Date | null;
    endsAt: Date | null;
  } | null = null;
  if (!linkedEvent) {
    const scheduleTouched =
      eventDate !== undefined ||
      eventStartTime !== undefined ||
      eventEndTime !== undefined;
    if (scheduleTouched) {
      const scheduleInput = {
        eventDate: eventDate != null ? String(eventDate) : null,
        eventStartTime: eventStartTime != null ? String(eventStartTime) : null,
        eventEndTime: eventEndTime != null ? String(eventEndTime) : null,
      };
      const validation = validateAlbumEventSchedule(scheduleInput);
      if (!validation.ok) {
        return json({ error: validation.error }, { status: 400 });
      }
      standaloneSchedule = parseAlbumEventScheduleInput(scheduleInput);
    } else {
      standaloneSchedule = { eventDate: null, startsAt: null, endsAt: null };
    }
  }

  // Legacy: body.eventDate en álbumes vinculados a evento (sin cambiar flujo linkedEvent)
  let parsedEventDate: Date | null = null;
  if (linkedEvent && eventDate) {
    parsedEventDate = new Date(eventDate);
    if (isNaN(parsedEventDate.getTime())) {
      parsedEventDate = null;
    }
  }

  // Validar selectedLabId si viene
  let parsedSelectedLabId: number | null = null;
  if (selectedLabId !== undefined && selectedLabId !== null) {
    const parsed = parseInt(String(selectedLabId));
    if (!isNaN(parsed) && parsed > 0) {
      // Verificar que el laboratorio existe
      const lab = await prisma.lab.findUnique({ where: { id: parsed } });
      if (lab) {
        parsedSelectedLabId = parsed;
      }
    }
  }

  // Validar pickupBy
  const parsedPickupBy = (pickupBy === "PHOTOGRAPHER" ? "PHOTOGRAPHER" : "CLIENT") as "CLIENT" | "PHOTOGRAPHER";

  const termsAcceptedOk = termsAccepted === true;

  const parsedHiddenPhotosEnabled = Boolean(hiddenPhotosEnabled);
  let parsedHiddenSelfieRetentionDays: number | null = null;
  if (hiddenSelfieRetentionDays !== undefined && hiddenSelfieRetentionDays !== null && hiddenSelfieRetentionDays !== "") {
    parsedHiddenSelfieRetentionDays = parseHiddenSelfieRetentionDays(hiddenSelfieRetentionDays);
  }

  const { enableDigital, enablePrinted } = resolveCreateAlbumSaleChannels({
    enableDigitalPhotos,
    enablePrintedPhotos,
  });

  if (enablePrinted) {
    const hasProducts = await photographerHasActiveProducts(user.id);
    if (!hasProducts) {
      return json(
        { error: "Para habilitar impresas, primero cargá productos en tu lista de precios." },
        { status: 400 }
      );
    }
  }
  const parsedPrintPricingSource = printPricingSource === "LAB_PREFERRED" ? "LAB_PREFERRED" : "PHOTOGRAPHER";
  const parsedDigitalWithPrintDiscount = Number.isFinite(Number(digitalWithPrintDiscountPercent))
    ? Math.min(100, Math.max(0, Number(digitalWithPrintDiscountPercent)))
    : 0;

  /** Escuela y comisión (solo creación modo SCHOOL desde wizard / clientes nuevos). */
  let parsedSchoolId: number | null = null;
  if (validatedAlbumMode === AlbumMode.SCHOOL) {
    const rawSid = body.schoolId;
    if (rawSid !== undefined && rawSid !== null && String(rawSid).trim() !== "") {
      const sid = parseInt(String(rawSid), 10);
      if (!Number.isFinite(sid) || sid <= 0) {
        return json({ error: "schoolId inválido" }, { status: 400 });
      }
      const school = await prisma.school.findUnique({
        where: { id: sid },
        select: { ownerId: true },
      });
      if (!school || school.ownerId !== user.id) {
        return json(
          { error: "Escuela no encontrada o no te pertenece" },
          { status: 400 }
        );
      }
      parsedSchoolId = sid;
    }
  }

  let parsedAcademicYearId: number | null = null;
  let parsedSelectedCourseKeys: string[] = [];
  if (validatedAlbumMode === AlbumMode.SCHOOL && parsedSchoolId != null) {
    const rawAy = (body as { academicYearId?: unknown }).academicYearId;
    if (rawAy !== undefined && rawAy !== null && String(rawAy).trim() !== "") {
      const yid = parseInt(String(rawAy), 10);
      if (!Number.isFinite(yid) || yid <= 0) {
        return json({ error: "academicYearId inválido" }, { status: 400 });
      }
      const ay = await prisma.academicYear.findFirst({
        where: { id: yid, schoolId: parsedSchoolId },
        select: { id: true },
      });
      if (!ay) {
        return json(
          {
            error: "El año lectivo no existe o no pertenece a la escuela seleccionada.",
          },
          { status: 400 }
        );
      }
      parsedAcademicYearId = yid;
    }

    const keysParsed = parseSelectedCourseKeysFromBody(
      (body as { selectedCourseKeys?: unknown }).selectedCourseKeys
    );
    if (!keysParsed.ok) {
      return json({ error: keysParsed.error }, { status: 400 });
    }
    parsedSelectedCourseKeys = keysParsed.keys;
  }

  const organizerCommissionEnabled =
    validatedAlbumMode === AlbumMode.SCHOOL ? Boolean(body.organizerCommissionEnabled) : false;
  let organizerCommissionPct: number | null = null;
  let organizerCommissionApplies: OrganizerCommissionAppliesTo[] = [OrganizerCommissionAppliesTo.PREVENTA];

  if (validatedAlbumMode === AlbumMode.SCHOOL && organizerCommissionEnabled) {
    if (parsedSchoolId == null) {
      return json(
        {
          error: "Para activar la comisión escolar necesitás vincular una escuela a este álbum.",
        },
        { status: 400 }
      );
    }
    const p = Number(body.organizerCommissionPercentage);
    if (!Number.isFinite(p) || p < 0 || p > 100) {
      return json(
        { error: "La comisión escolar debe ser un porcentaje entre 0 y 100." },
        { status: 400 }
      );
    }
    organizerCommissionPct = p;
    if (Array.isArray(body.organizerCommissionAppliesTo)) {
      const allowed = new Set<OrganizerCommissionAppliesTo>([
        OrganizerCommissionAppliesTo.PREVENTA,
        OrganizerCommissionAppliesTo.POST_EVENT,
        OrganizerCommissionAppliesTo.EXTRAS,
      ]);
      const parsedApplies = (body.organizerCommissionAppliesTo as unknown[])
        .map((x) => String(x).trim())
        .filter((x): x is OrganizerCommissionAppliesTo =>
          allowed.has(x as OrganizerCommissionAppliesTo)
        );
      if (parsedApplies.length > 0) organizerCommissionApplies = parsedApplies;
    }
  }

  const albumData: any = {
    currency: newAlbumCurrency,
    userId: user.id,
    title: title.trim(),
    location: location?.trim() || null,
    eventDate: standaloneSchedule?.eventDate ?? parsedEventDate,
    ...(standaloneSchedule
      ? {
          startsAt: standaloneSchedule.startsAt,
          endsAt: standaloneSchedule.endsAt,
        }
      : {}),
    publicSlug,
    albumProfitMarginPercent: parsedMargin,
    printPricingSource: parsedPrintPricingSource,
    digitalPhotoPriceCents: parsedDigital,
    enablePrintedPhotos: enablePrinted,
    enableDigitalPhotos: enableDigital,
    includeDigitalWithPrint: includeDigitalWithPrint !== undefined ? Boolean(includeDigitalWithPrint) : false,
    digitalWithPrintDiscountPercent: includeDigitalWithPrint ? parsedDigitalWithPrintDiscount : 0,
    allowClientLabSelection: false,
    showComingSoonMessage: showComingSoonMessage !== undefined ? Boolean(showComingSoonMessage) : false,
    isPublic: isPublic !== undefined ? Boolean(isPublic) : true,
    hiddenPhotosEnabled: parsedHiddenPhotosEnabled,
    hiddenSelfieRetentionDays: parsedHiddenSelfieRetentionDays,
    scanProtectionEnabled: pickDefaultScanProtectionEnabled(
      await prisma.user.findUnique({ where: { id: user.id }, select: { tags: true } }),
      await prisma.album.findFirst({
        where: { userId: user.id },
        ...LAST_ALBUM_SCAN_PROTECTION_QUERY,
      })
    ),
    ...(termsAcceptedOk && { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION }),
    digitalDiscount5Plus: digitalDiscount5Plus !== undefined && digitalDiscount5Plus !== null ? parseFloat(String(digitalDiscount5Plus)) : null,
    digitalDiscount10Plus: digitalDiscount10Plus !== undefined && digitalDiscount10Plus !== null ? parseFloat(String(digitalDiscount10Plus)) : null,
    digitalDiscount20Plus: digitalDiscount20Plus !== undefined && digitalDiscount20Plus !== null ? parseFloat(String(digitalDiscount20Plus)) : null,
    digitalDiscount30Plus: digitalDiscount30Plus !== undefined && digitalDiscount30Plus !== null ? parseFloat(String(digitalDiscount30Plus)) : null,
    ...(validatedAlbumMode !== undefined ? { mode: validatedAlbumMode } : {}),
    ...(optionalGeo ? { latitude: optionalGeo.latitude, longitude: optionalGeo.longitude, geohash: optionalGeo.geohash } : {}),
    ...(validatedAlbumMode === AlbumMode.SCHOOL && parsedSchoolId != null ? { schoolId: parsedSchoolId } : {}),
    ...(validatedAlbumMode === AlbumMode.SCHOOL
      ? {
          organizerCommissionEnabled,
          organizerCommissionPercentage: organizerCommissionEnabled ? organizerCommissionPct : null,
          organizerCommissionAppliesTo: organizerCommissionApplies,
        }
      : {}),
    ...(validatedAlbumMode === AlbumMode.SCHOOL && parsedAcademicYearId != null
      ? { academicYearId: parsedAcademicYearId }
      : {}),
    ...(validatedAlbumMode === AlbumMode.SCHOOL && parsedSelectedCourseKeys.length > 0
      ? { selectedCourseKeys: parsedSelectedCourseKeys }
      : {}),
  };

  const shouldSyncRosterFromEnrollments =
    validatedAlbumMode === AlbumMode.SCHOOL &&
    parsedSchoolId != null &&
    parsedAcademicYearId != null &&
    parsedSelectedCourseKeys.length > 0;

  // Agregar selectedLabId y pickupBy. FASE 1: sin lab → impresión a cargo del fotógrafo, pickupBy = PHOTOGRAPHER.
  // TODO FASE 2: cuando selectedLabId != null y allowClientLabSelection = true, permitir selección de lab por cliente.
  if (parsedSelectedLabId !== null) {
    albumData.selectedLabId = parsedSelectedLabId;
    albumData.pickupBy = parsedPickupBy;
  } else if (enablePrinted) {
    albumData.pickupBy = "PHOTOGRAPHER";
  } else {
    albumData.pickupBy = parsedPickupBy;
  }

  if (linkedEvent) {
    albumData.eventId = linkedEvent.id;
    albumData.creatorId = user.id;
    albumData.type = linkedEvent.type;
    albumData.latitude = linkedEvent.latitude;
    albumData.longitude = linkedEvent.longitude;
    albumData.geohash = encodeGeohash(linkedEvent.latitude, linkedEvent.longitude);
    albumData.city = linkedEvent.city;
    albumData.startsAt = linkedEvent.startsAt;
    albumData.endsAt = linkedEvent.endsAt;
    const eventAlbumVisibility = eventPhotographerAlbumVisibilityForEventJoin();
    albumData.isPublic = eventAlbumVisibility.isPublic;
    albumData.isHidden = eventAlbumVisibility.isHidden;
  }

  let album;
  try {
    album = await prisma.$transaction(async (tx) => {
      const created = await tx.album.create({
        data: albumData,
      });
      if (shouldSyncRosterFromEnrollments) {
        await ensureAlbumRosterFromEnrollments(tx, {
          albumId: created.id,
          schoolId: parsedSchoolId!,
          academicYearId: parsedAcademicYearId!,
          selectedCourseKeys: parsedSelectedCourseKeys,
        });
      }
      return created;
    });
  } catch (createError: any) {
    // Si falla por campos desconocidos, intentar solo con campos básicos
    const errorMsg = String(createError?.message ?? "");
    if (errorMsg.includes("Unknown argument") || errorMsg.includes("Unknown column")) {
      console.warn("Schema no actualizado, creando álbum solo con campos básicos. Ejecuta: npx prisma db push && npx prisma generate");
      // Solo usar campos básicos que siempre existen en el schema
      const basicData: any = {
        userId: albumData.userId,
        title: albumData.title,
        location: albumData.location,
        eventDate: albumData.eventDate,
        publicSlug: albumData.publicSlug,
        albumProfitMarginPercent: albumData.albumProfitMarginPercent,
        digitalPhotoPriceCents: albumData.digitalPhotoPriceCents,
        ...(validatedAlbumMode !== undefined ? { mode: validatedAlbumMode } : {}),
        ...(optionalGeo
          ? { latitude: optionalGeo.latitude, longitude: optionalGeo.longitude, geohash: optionalGeo.geohash }
          : {}),
      };
      album = await prisma.album.create({
        data: basicData,
      });
    } else {
      throw createError;
    }
  }

  let hiddenColumnsWarning: string | null = null;
  if (
    parsedHiddenPhotosEnabled &&
    album &&
    !(album as { hiddenPhotosEnabled?: boolean }).hiddenPhotosEnabled
  ) {
    hiddenColumnsWarning =
      "No se pudo guardar «fotos ocultas hasta selfie» (columnas pendientes en la base). Ejecutá: npx prisma migrate deploy";
  }

  let hiddenAnalysisQueued = 0;
  if ((album as { hiddenPhotosEnabled?: boolean }).hiddenPhotosEnabled) {
    try {
      hiddenAnalysisQueued = await ensureAlbumPhotosQueuedForHiddenMode(album.id);
    } catch (queueErr) {
      console.warn("No se pudo encolar análisis facial para fotos ocultas:", queueErr);
    }
  }

  return {
    createdAlbumId: album.id,
    ...json({
    ...album,
    photosCount: 0,
    ...(hiddenColumnsWarning ? { _warning: hiddenColumnsWarning } : {}),
    ...(hiddenAnalysisQueued > 0 ? { _hiddenAnalysisQueued: hiddenAnalysisQueued } : {}),
    }),
  };
}
