import "server-only";
import { prisma } from "@repo/db";
import { exhibitorLinkState, temporalStatus } from "@repo/muestras";
import { esTokenConForma } from "@/lib/curaduria/token";
import { conPermiso } from "@/lib/equipo/permisos";
import { baseUrlPublica } from "@/lib/fichas/cargar";
import type { Usuario } from "@/lib/usuario";

type Quien = Pick<Usuario, "id" | "esSuperAdmin">;

/**
 * El enlace de expositores de una muestra para quien tiene `exhibitors` (dueño, coorganización o
 * super admin). `null` si no existe o no puede: la página responde 404.
 */
export async function enlaceDeExpositores(activityId: string, usuario: Quien) {
  const a = await prisma.culturalActivity.findFirst({
    where: conPermiso({ id: activityId, type: "MUESTRA" }, usuario, "exhibitors"),
    select: {
      id: true, slug: true, title: true, type: true, reviewStatus: true, isCancelled: true, startsAt: true, endsAt: true,
      galleryMode: true, visibility: true, primaryDiscipline: true,
      exhibitorLink: {
        select: { token: true, status: true, closesAt: true, maxWorksPerExhibitor: true, maxExhibitors: true, instructions: true, rotatedAt: true },
      },
      _count: { select: { exhibitors: { where: { status: "ACTIVE" } } } },
    },
  });
  if (!a) return null;
  const { exhibitorLink: enlace, _count, visibility, ...muestra } = a;
  const ahora = new Date();
  return {
    cerrada: temporalStatus(a, ahora) === "CLOSED",
    muestra,
    tieneAjuste: visibility != null,
    // Sin ajuste y con "todas las obras" (como hasta la etapa 5): para avisar que lo publicado ya circuló.
    todoALaVista: visibility == null && a.galleryMode === "FULL",
    enlace,
    estado: exhibitorLinkState(enlace, a, ahora),
    url: enlace ? `${baseUrlPublica(undefined, a.primaryDiscipline)}/expositores/${enlace.token}` : null,
    expositores: _count.exhibitors,
  };
}

/**
 * El enlace de expositores por su token, para la página pública `/expositores/<token>` (spec D3).
 * `null` si el token no tiene forma (ni se consulta la base) o no existe. Nunca devuelve el token:
 * lo que sale de acá puede llegar a componentes cliente.
 */
export async function enlacePorToken(token: string) {
  if (!esTokenConForma(token)) return null;
  const e = await prisma.culturalExhibitorLink.findUnique({
    where: { token },
    select: {
      status: true, closesAt: true, maxWorksPerExhibitor: true, maxExhibitors: true, instructions: true,
      activity: {
        select: {
          id: true, slug: true, title: true, type: true, reviewStatus: true, isCancelled: true, startsAt: true, endsAt: true,
          coverImageUrl: true, organizersText: true, venueName: true, city: true, province: true, isVirtualOnly: true,
          _count: { select: { exhibitors: { where: { status: "ACTIVE" } } } },
        },
      },
    },
  });
  if (!e) return null;
  const { activity: { _count, ...muestra }, ...enlace } = e;
  return { enlace, muestra, estado: exhibitorLinkState(e, e.activity, new Date()), expositores: _count.exhibitors };
}

/** La participación propia en una muestra (cualquier estado), o `null`. Siempre por la cuenta. */
export async function miFilaEnMuestra(activityId: string, userId: number) {
  return prisma.culturalExhibitor.findUnique({
    where: { activityId_userId: { activityId, userId } },
    select: { id: true, status: true },
  });
}

/** "Dónde expongo": las muestras donde esta persona se sumó, con el estado de sus obras. */
export async function misParticipaciones(usuario: Quien) {
  const filas = await prisma.culturalExhibitor.findMany({
    where: { userId: usuario.id },
    select: {
      id: true, status: true, displayName: true, joinedAt: true,
      activity: { select: { id: true, slug: true, title: true, startsAt: true, endsAt: true, isCancelled: true } },
      works: { select: { status: true, activityId: true } },
    },
    orderBy: { joinedAt: "desc" },
    take: 200,
  });
  return filas.map((e) => ({ ...e, works: e.works.filter((w) => w.activityId === e.activity.id) }));
}

/**
 * Una participación propia con sus obras, para `/panel/expositor/<id>`. Siempre filtrada por la
 * cuenta: la de otra persona "no existe" (spec D11). Sólo trae lo propio, precio incluido.
 */
export async function miParticipacion(id: string, usuario: Quien) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const e = await prisma.culturalExhibitor.findFirst({
    where: { id, userId: usuario.id },
    select: {
      id: true, status: true, displayName: true,
      profile: { select: { slug: true, bio: true } },
      activity: {
        select: {
          id: true, slug: true, title: true, type: true, reviewStatus: true, isCancelled: true, startsAt: true, endsAt: true,
          organizersText: true,
          exhibitorLink: { select: { status: true, closesAt: true, maxWorksPerExhibitor: true, instructions: true } },
        },
      },
      works: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true, activityId: true, status: true, imageUrl: true, title: true, year: true, technique: true, imageWidthCm: true,
          imageHeightCm: true, frameWidthCm: true, frameHeightCm: true, edition: true, editionNumber: true, editionSize: true,
          statement: true, forSale: true, priceArs: true, hangingNotes: true, reviewNote: true, activityWorkId: true,
        },
      },
    },
  });
  if (!e) return null;
  // Sólo las obras de la muestra de esta participación (la base no lo impide: lo controla la app).
  const works = e.works.filter((w) => w.activityId === e.activity.id);
  return { ...e, works, estadoEnlace: exhibitorLinkState(e.activity.exhibitorLink, e.activity, new Date()) };
}

/**
 * Expositores (activos y sacados) de una muestra con su perfil y sus obras, para quien tiene
 * `exhibitors`. La organización ve todo lo de cada obra: precio y notas para el montaje incluidos
 * (spec D5). `null` si no puede: la página responde 404.
 */
export async function expositoresDeMuestra(activityId: string, usuario: Quien) {
  const a = await prisma.culturalActivity.findFirst({
    where: conPermiso({ id: activityId, type: "MUESTRA" }, usuario, "exhibitors"),
    select: {
      id: true,
      exhibitors: {
        orderBy: { joinedAt: "asc" },
        select: {
          id: true, status: true, displayName: true, joinedAt: true,
          profile: { select: { slug: true, displayName: true, avatarUrl: true, _count: { select: { portfolio: true } } } },
          works: {
            // Sólo las de esta muestra (la tabla guarda la muestra en cada obra).
            where: { activityId },
            orderBy: { sortOrder: "asc" },
            select: {
              id: true, status: true, imageUrl: true, title: true, year: true, technique: true, imageWidthCm: true, imageHeightCm: true,
              frameWidthCm: true, frameHeightCm: true, edition: true, editionNumber: true, editionSize: true, statement: true,
              forSale: true, priceArs: true, hangingNotes: true, reviewNote: true, submittedAt: true, activityWorkId: true,
            },
          },
        },
      },
    },
  });
  return a ? a.exhibitors : null;
}

/** Cuántas obras de expositores esperan revisión en cada muestra ("3 obras para revisar"). */
export async function pendientesPorMuestra(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const filas = await prisma.culturalExhibitorWork.groupBy({
    by: ["activityId"],
    where: { activityId: { in: ids }, status: "SUBMITTED", exhibitor: { status: "ACTIVE" } },
    _count: { _all: true },
  });
  return new Map(filas.map((f) => [f.activityId, f._count._all]));
}

/** Para la tarjeta "Dónde expongo" del inicio: obras propias con cambios pedidos. */
export async function misObrasConCambios(usuario: Quien): Promise<number> {
  return prisma.culturalExhibitorWork.count({ where: { status: "CHANGES_REQUESTED", exhibitor: { userId: usuario.id, status: "ACTIVE" } } });
}

/**
 * El perfil de un expositor para que la organización lo vea antes de publicar: el público
 * (`/fotografos/<slug>`) sólo existe cuando el artista tiene una obra en una muestra aprobada.
 * Sólo para quien tiene `exhibitors` en esa muestra; `null` si no puede o no existe (404).
 * `esPublico` dice si ya se puede abrir la página pública.
 */
export async function perfilDeExpositor(activityId: string, exhibitorId: string, usuario: Quien) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(exhibitorId)) return null;
  const a = await prisma.culturalActivity.findFirst({
    where: conPermiso({ id: activityId, type: "MUESTRA" }, usuario, "exhibitors"),
    select: {
      id: true, title: true,
      exhibitors: {
        where: { id: exhibitorId },
        select: {
          id: true, status: true, displayName: true,
          profile: {
            select: {
              id: true, slug: true, displayName: true, bio: true, city: true, province: true, website: true, instagram: true, avatarUrl: true,
              portfolio: { orderBy: { sortOrder: "asc" }, select: { id: true, imageUrl: true, title: true, year: true, technique: true, caption: true } },
            },
          },
        },
      },
    },
  });
  const expositor = a?.exhibitors[0];
  if (!a || !expositor) return null;
  const esPublico = expositor.profile
    ? (await prisma.photographerProfile.count({
        where: { id: expositor.profile.id, works: { some: { activity: { reviewStatus: "APPROVED", type: "MUESTRA" } } } },
      })) > 0
    : false;
  return { muestra: { id: a.id, title: a.title }, expositor, esPublico };
}
