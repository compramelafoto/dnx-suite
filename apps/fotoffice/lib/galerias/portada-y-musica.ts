import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@repo/db";
import { MENSAJES_GALERIA as M, puedeGestionarGalerias, type CtxGalerias } from "./acceso";
import {
  borrarObjetoFoto, guardarObjeto, leerObjeto, tamanoDeObjeto, urlDeSubidaMusica, urlDeSubidaPortada,
} from "./almacen";
import { analizarClave, claveDeMusica, claveDePortada, claveDePortadaOriginal, claveEsDe } from "./claves";
import { MAX_BYTES_MUSICA, TAMANO_MAXIMO_ORIGINAL, esTipoFotoPermitido, esTipoMusicaPermitido } from "./constantes";
import type { ResultadoSimpleGaleria } from "./galerias";
import { FotoNoProcesable, generarVariantes } from "./procesar";

/**
 * Portada subida aparte y música de la presentación de una galería. Mismo flujo que las fotos: el navegador pide
 * una URL firmada, sube directo al bucket PRIVADO y después confirma. La portada se procesa en el servidor
 * (vista JPEG) y se guarda en `portada/<id>.jpg`; la subida original es una clave temporal que se borra.
 * La música (MP3, hasta 20 MB) se guarda tal cual en `musica/<id>.mp3`. Las claves quedan en `coverUploadKey` y `musicKey`.
 * Todo exige Gestionar y se acota al workspace del ctx.
 */

export const MENSAJES_PORTADA_Y_MUSICA = {
  tipoPortada: "La portada tiene que ser una foto JPG o PNG.",
  tamanoPortada: "La portada puede pesar hasta 50 MB.",
  tipoMusica: "La música tiene que ser un MP3.",
  tamanoMusica: "La música puede pesar hasta 20 MB.",
  preparar: M.preparar,
  claveInvalida: "El archivo no corresponde a esta galería.",
  noLlego: M.subidaIncompleta,
  verificar: M.verificar,
  procesar: "No pudimos procesar la imagen. Probá con otra.",
} as const;

export type ResultadoSubida = { ok: true; clave: string; url: string } | { ok: false; error: string };
type ArchivoAnunciado = { tipo: string; tamano: number };

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
const no = (error: string) => ({ ok: false as const, error });
const idValido = (v: unknown): v is string => typeof v === "string" && ID_VALIDO.test(v);

async function galeriaDe(ctx: { workspaceId: string }, galeriaId: string) {
  return prisma.fotofficeGaleria.findFirst({
    where: { id: galeriaId, workspaceId: ctx.workspaceId },
    select: { id: true, coverUploadKey: true, musicKey: true },
  });
}

/** Borra un objeto sin que un fallo rompa la operación: un huérfano no molesta, una portada que no cambia sí. */
async function borrarSinFallar(clave: string | null | undefined, ctx: { workspaceId: string }, galeriaId: string): Promise<void> {
  if (!clave || !claveEsDe(clave, ctx.workspaceId, galeriaId)) return;
  try {
    await borrarObjetoFoto(clave);
  } catch {
    // se limpia en otra oportunidad
  }
}

function archivoValido(archivo: unknown): archivo is ArchivoAnunciado {
  return !!archivo && typeof archivo === "object";
}

// --- Portada ------------------------------------------------------------------------------------------------

/** PUT firmado (15 min) para subir la portada a una clave temporal. Sólo JPEG o PNG de hasta 50 MB. */
export async function pedirSubidaPortada(ctx: CtxGalerias, galeriaId: unknown, archivo: ArchivoAnunciado): Promise<ResultadoSubida> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId) || !archivoValido(archivo)) return no(M.datosInvalidos);
  if (!esTipoFotoPermitido(archivo.tipo)) return no(MENSAJES_PORTADA_Y_MUSICA.tipoPortada);
  const { tamano } = archivo;
  if (typeof tamano !== "number" || !Number.isInteger(tamano) || tamano <= 0 || tamano > TAMANO_MAXIMO_ORIGINAL) return no(MENSAJES_PORTADA_Y_MUSICA.tamanoPortada);
  if (!(await galeriaDe(ctx, galeriaId))) return no(M.noExiste);
  const clave = claveDePortadaOriginal(ctx.workspaceId, galeriaId, randomUUID());
  try {
    return { ok: true, clave, url: await urlDeSubidaPortada(clave, archivo.tipo, tamano) };
  } catch {
    return no(MENSAJES_PORTADA_Y_MUSICA.preparar);
  }
}

/**
 * Procesa la portada subida: vista JPEG en `portada/<id>.jpg`, borra la temporal, deja `coverUploadKey` con la nueva, suelta
 * `coverFotoId` (una sola portada a la vez) y borra la portada subida anterior.
 */
export async function confirmarPortada(ctx: CtxGalerias, galeriaId: unknown, clave: unknown): Promise<ResultadoSimpleGaleria> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  const a = analizarClave(clave);
  if (!a || a.tipo !== "portada-original" || !claveEsDe(clave, ctx.workspaceId, galeriaId)) return no(MENSAJES_PORTADA_Y_MUSICA.claveInvalida);
  const temporal = clave as string;
  const galeria = await galeriaDe(ctx, galeriaId);
  if (!galeria) return no(M.noExiste);
  const real = await tamanoDeObjeto(temporal);
  if (real === null) return no(MENSAJES_PORTADA_Y_MUSICA.noLlego);
  if (real > TAMANO_MAXIMO_ORIGINAL) {
    await borrarSinFallar(temporal, ctx, galeriaId);
    return no(MENSAJES_PORTADA_Y_MUSICA.tamanoPortada);
  }
  const destino = claveDePortada(ctx.workspaceId, galeriaId, a.fotoId);
  try {
    const v = await generarVariantes(await leerObjeto(temporal));
    await guardarObjeto(destino, v.vista, "image/jpeg");
  } catch (err) {
    if (err instanceof FotoNoProcesable) {
      if (err.definitivo) await borrarSinFallar(temporal, ctx, galeriaId);
      return no(err.message);
    }
    return no(MENSAJES_PORTADA_Y_MUSICA.procesar);
  }
  const r = await prisma.fotofficeGaleria.updateMany({
    where: { id: galeriaId, workspaceId: ctx.workspaceId },
    // El punto de foco era de la imagen anterior: vuelve al centro.
    data: { coverUploadKey: destino, coverFotoId: null, coverFocusX: null, coverFocusY: null },
  });
  if (r.count !== 1) return no(M.guardar);
  await borrarSinFallar(temporal, ctx, galeriaId);
  if (galeria.coverUploadKey !== destino) await borrarSinFallar(galeria.coverUploadKey as string | null, ctx, galeriaId);
  return { ok: true };
}

/** Quita la portada subida aparte y borra su archivo (la galería vuelve a mostrar su foto elegida o la primera). */
export async function quitarPortadaSubida(ctx: CtxGalerias, galeriaId: unknown): Promise<ResultadoSimpleGaleria> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  const galeria = await galeriaDe(ctx, galeriaId);
  if (!galeria) return no(M.noExiste);
  const r = await prisma.fotofficeGaleria.updateMany({ where: { id: galeriaId, workspaceId: ctx.workspaceId }, data: { coverUploadKey: null } });
  if (r.count !== 1) return no(M.guardar);
  await borrarSinFallar(galeria.coverUploadKey as string | null, ctx, galeriaId);
  return { ok: true };
}

// --- Música -------------------------------------------------------------------------------------------------

/** PUT firmado (15 min) para subir un MP3 de hasta 20 MB. */
export async function pedirSubidaMusica(ctx: CtxGalerias, galeriaId: unknown, archivo: ArchivoAnunciado): Promise<ResultadoSubida> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId) || !archivoValido(archivo)) return no(M.datosInvalidos);
  if (!esTipoMusicaPermitido(archivo.tipo)) return no(MENSAJES_PORTADA_Y_MUSICA.tipoMusica);
  const { tamano } = archivo;
  if (typeof tamano !== "number" || !Number.isInteger(tamano) || tamano <= 0 || tamano > MAX_BYTES_MUSICA) return no(MENSAJES_PORTADA_Y_MUSICA.tamanoMusica);
  if (!(await galeriaDe(ctx, galeriaId))) return no(M.noExiste);
  const clave = claveDeMusica(ctx.workspaceId, galeriaId, randomUUID());
  try {
    return { ok: true, clave, url: await urlDeSubidaMusica(clave, archivo.tipo, tamano) };
  } catch {
    return no(MENSAJES_PORTADA_Y_MUSICA.preparar);
  }
}

/** Comprueba que el MP3 llegó con tamaño válido, lo deja en `musicKey` y borra la música anterior. */
export async function confirmarMusica(ctx: CtxGalerias, galeriaId: unknown, clave: unknown): Promise<ResultadoSimpleGaleria> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  if (analizarClave(clave)?.tipo !== "musica" || !claveEsDe(clave, ctx.workspaceId, galeriaId)) return no(MENSAJES_PORTADA_Y_MUSICA.claveInvalida);
  const nueva = clave as string;
  const galeria = await galeriaDe(ctx, galeriaId);
  if (!galeria) return no(M.noExiste);
  const real = await tamanoDeObjeto(nueva);
  if (real === null) return no(MENSAJES_PORTADA_Y_MUSICA.noLlego);
  if (real <= 0 || real > MAX_BYTES_MUSICA) {
    await borrarSinFallar(nueva, ctx, galeriaId);
    return no(MENSAJES_PORTADA_Y_MUSICA.tamanoMusica);
  }
  const r = await prisma.fotofficeGaleria.updateMany({ where: { id: galeriaId, workspaceId: ctx.workspaceId }, data: { musicKey: nueva } });
  if (r.count !== 1) return no(M.guardar);
  if (galeria.musicKey !== nueva) await borrarSinFallar(galeria.musicKey as string | null, ctx, galeriaId);
  return { ok: true };
}

/** Quita la música y borra su archivo. */
export async function quitarMusica(ctx: CtxGalerias, galeriaId: unknown): Promise<ResultadoSimpleGaleria> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  const galeria = await galeriaDe(ctx, galeriaId);
  if (!galeria) return no(M.noExiste);
  const r = await prisma.fotofficeGaleria.updateMany({ where: { id: galeriaId, workspaceId: ctx.workspaceId }, data: { musicKey: null } });
  if (r.count !== 1) return no(M.guardar);
  await borrarSinFallar(galeria.musicKey as string | null, ctx, galeriaId);
  return { ok: true };
}
