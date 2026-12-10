import "server-only";
import { prisma } from "@repo/db";
import { OPCIONES_TRANSACCION } from "@/lib/circuitos/recorridos";
import { MENSAJES_GALERIA as M, puedeGestionarGalerias, type CtxGalerias } from "./acceso";
import { registrarEvento } from "./eventos";
import {
  MAX_VIDEOS_YOUTUBE_POR_GALERIA,
  MENSAJES_VIDEO_YOUTUBE,
  leerDatosVideoYoutube,
  type VideoYoutubeGaleria,
} from "./videos-youtube-reglas";

export type ResultadoVideoYoutube = { ok: true; videos: VideoYoutubeGaleria[] } | { ok: false; error: string };

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
const idValido = (v: unknown): v is string => typeof v === "string" && ID_VALIDO.test(v);
const no = (error: string) => ({ ok: false as const, error });
const SELECT = { id: true, youtubeId: true, title: true } as const;
type Fila = { id: string; youtubeId: string; title: string | null };
const aVideo = (f: Fila): VideoYoutubeGaleria => ({ id: f.id, youtubeId: f.youtubeId, titulo: f.title ?? null });
const ORDEN = [{ order: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function leer(db: Tx | typeof prisma, workspaceId: string, galeriaId: string): Promise<VideoYoutubeGaleria[]> {
  const filas = await db.fotofficeGaleriaVideoYoutube.findMany({ where: { workspaceId, galeriaId }, orderBy: ORDEN, select: SELECT });
  return (filas as Fila[]).map(aVideo);
}

/** Los videos de la galería en su orden, para el panel. Exige ver galerías y filtra por workspace. */
export async function listarVideosYoutube(ctx: CtxGalerias, galeriaId: string): Promise<VideoYoutubeGaleria[]> {
  if (!idValido(galeriaId)) return [];
  return leer(prisma, ctx.workspaceId, galeriaId);
}

/** Los videos que ve el cliente en su enlace (el token ya se resolvió antes). */
export async function videosYoutubeDeGaleria(workspaceId: string, galeriaId: string): Promise<VideoYoutubeGaleria[]> {
  return leer(prisma, workspaceId, galeriaId);
}

/** Suma un video al final de la lista. Exige Gestionar. */
export async function agregarVideoYoutube(ctx: CtxGalerias, galeriaId: unknown, datos: unknown): Promise<ResultadoVideoYoutube> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  const v = leerDatosVideoYoutube(datos);
  if (!v.ok) return no(v.error);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const galeria = await tx.fotofficeGaleria.findFirst({ where: { id: galeriaId, workspaceId }, select: { id: true } });
      if (!galeria) return no(M.noExiste);
      const actuales = await tx.fotofficeGaleriaVideoYoutube.findMany({ where: { workspaceId, galeriaId }, select: { youtubeId: true, order: true } });
      if (actuales.some((x) => x.youtubeId === v.youtubeId)) return no(MENSAJES_VIDEO_YOUTUBE.repetido);
      if (actuales.length >= MAX_VIDEOS_YOUTUBE_POR_GALERIA) return no(MENSAJES_VIDEO_YOUTUBE.tope);
      const orden = actuales.reduce((m, x) => Math.max(m, x.order), -1) + 1;
      await tx.fotofficeGaleriaVideoYoutube.create({ data: { workspaceId, galeriaId, youtubeId: v.youtubeId, title: v.titulo, order: orden } });
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_VIDEOS_EDITADOS", actorUserId: ctx.userId, data: { accion: "AGREGADO" } });
      return { ok: true as const, videos: await leer(tx, workspaceId, galeriaId) };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}

/** Quita un video de la galería (en YouTube no se toca nada). */
export async function quitarVideoYoutube(ctx: CtxGalerias, galeriaId: unknown, videoId: unknown): Promise<ResultadoVideoYoutube> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId) || !idValido(videoId)) return no(M.datosInvalidos);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const borrados = await tx.fotofficeGaleriaVideoYoutube.deleteMany({ where: { id: videoId, galeriaId, workspaceId } });
      if (borrados.count === 0) return no(MENSAJES_VIDEO_YOUTUBE.noExiste);
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_VIDEOS_EDITADOS", actorUserId: ctx.userId, data: { accion: "QUITADO" } });
      return { ok: true as const, videos: await leer(tx, workspaceId, galeriaId) };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}

/** Sube o baja un video un lugar en la lista. */
export async function moverVideoYoutube(ctx: CtxGalerias, galeriaId: unknown, videoId: unknown, direccion: unknown): Promise<ResultadoVideoYoutube> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId) || !idValido(videoId) || (direccion !== "ARRIBA" && direccion !== "ABAJO")) return no(M.datosInvalidos);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const lista = await leer(tx, workspaceId, galeriaId);
      const i = lista.findIndex((x) => x.id === videoId);
      if (i < 0) return no(MENSAJES_VIDEO_YOUTUBE.noExiste);
      const j = direccion === "ARRIBA" ? i - 1 : i + 1;
      if (j < 0 || j >= lista.length) return { ok: true as const, videos: lista };
      const nueva = [...lista];
      [nueva[i], nueva[j]] = [nueva[j], nueva[i]];
      // Se renumera toda la lista: así dos videos nunca quedan con el mismo orden.
      for (const [orden, x] of nueva.entries()) {
        await tx.fotofficeGaleriaVideoYoutube.updateMany({ where: { id: x.id, galeriaId, workspaceId }, data: { order: orden } });
      }
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_VIDEOS_EDITADOS", actorUserId: ctx.userId, data: { accion: "ORDENADO" } });
      return { ok: true as const, videos: nueva };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}
