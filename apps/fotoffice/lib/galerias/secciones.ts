import "server-only";
import { prisma } from "@repo/db";
import { OPCIONES_TRANSACCION } from "@/lib/circuitos/recorridos";
import { MENSAJES_GALERIA as M, puedeGestionarGalerias, type CtxGalerias } from "./acceso";
import { registrarEvento } from "./eventos";
import { MAX_NOMBRE_SECCION, MAX_TEXTO_SECCION } from "./presentacion";

/** Secciones de una galería ("Ceremonia", "Fiesta"…): agrupan las fotos para el cliente. */
export type SeccionGaleria = { id: string; nombre: string; texto: string | null; orden: number };
export type ResultadoSeccion = { ok: true; seccion: SeccionGaleria } | { ok: false; error: string };
export type ResultadoSimpleSeccion = { ok: true } | { ok: false; error: string };

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_FOTOS_A_ASIGNAR = 3000;
/** Tope de secciones por galería (lo valida el código, no la base). */
export const MAX_SECCIONES_POR_GALERIA = 30;
const no = (error: string) => ({ ok: false as const, error });
const idValido = (v: unknown): v is string => typeof v === "string" && ID_VALIDO.test(v);

export const MENSAJES_SECCION = {
  nombre: `El nombre de la sección tiene que tener entre 1 y ${MAX_NOMBRE_SECCION} letras.`,
  texto: `El texto de la sección puede tener hasta ${MAX_TEXTO_SECCION} letras.`,
  noExiste: "No encontramos esa sección.",
  orden: "El orden indicado no es válido.",
  fotos: "Alguna de las fotos no es de esta galería.",
  tope: `Una galería puede tener hasta ${MAX_SECCIONES_POR_GALERIA} secciones.`,
} as const;

type Fila = { id: string; name: string; text: string | null; order: number };
const aSeccion = (f: Fila): SeccionGaleria => ({ id: f.id, nombre: f.name, texto: f.text ?? null, orden: f.order });
const SELECT = { id: true, name: true, text: true, order: true } as const;

function validarDatos(datos: unknown): { ok: true; nombre: string; texto: string | null } | { ok: false; error: string } {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return no(M.datosInvalidos);
  const d = datos as Record<string, unknown>;
  const nombre = typeof d.nombre === "string" ? d.nombre.trim() : "";
  if (nombre.length < 1 || nombre.length > MAX_NOMBRE_SECCION) return no(MENSAJES_SECCION.nombre);
  if (d.texto != null && typeof d.texto !== "string") return no(MENSAJES_SECCION.texto);
  const texto = typeof d.texto === "string" ? d.texto.trim() : "";
  if (texto.length > MAX_TEXTO_SECCION) return no(MENSAJES_SECCION.texto);
  return { ok: true, nombre, texto: texto === "" ? null : texto };
}

/** Las secciones de la galería en su orden. Exige Gestionar y filtra por workspace. */
export async function listarSecciones(ctx: CtxGalerias, galeriaId: string): Promise<SeccionGaleria[]> {
  if (!puedeGestionarGalerias(ctx) || !idValido(galeriaId)) return [];
  const filas = await prisma.fotofficeGaleriaSeccion.findMany({
    where: { galeriaId, workspaceId: ctx.workspaceId },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: SELECT,
  });
  return (filas as Fila[]).map(aSeccion);
}

/** Crea una sección al final de la lista (orden = cantidad máxima + 1), hasta `MAX_SECCIONES_POR_GALERIA`. */
export async function crearSeccion(ctx: CtxGalerias, galeriaId: unknown, datos: unknown): Promise<ResultadoSeccion> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  const v = validarDatos(datos);
  if (!v.ok) return no(v.error);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const galeria = await tx.fotofficeGaleria.findFirst({ where: { id: galeriaId, workspaceId }, select: { id: true } });
      if (!galeria) return no(M.noExiste);
      const cantidad = await tx.fotofficeGaleriaSeccion.count({ where: { galeriaId, workspaceId } });
      if (cantidad >= MAX_SECCIONES_POR_GALERIA) return no(MENSAJES_SECCION.tope);
      const max = await tx.fotofficeGaleriaSeccion.aggregate({ where: { galeriaId, workspaceId }, _max: { order: true } });
      const orden = ((max._max.order as number | null) ?? -1) + 1;
      const fila = await tx.fotofficeGaleriaSeccion.create({
        data: { workspaceId, galeriaId, name: v.nombre, text: v.texto, order: orden },
        select: SELECT,
      });
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_SECCIONES_EDITADAS", actorUserId: ctx.userId, data: { accion: "CREADA" } });
      return { ok: true as const, seccion: aSeccion(fila as Fila) };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}

/** Cambia el nombre y el texto de una sección. */
export async function editarSeccion(ctx: CtxGalerias, seccionId: unknown, datos: unknown): Promise<ResultadoSeccion> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(seccionId)) return no(M.datosInvalidos);
  const v = validarDatos(datos);
  if (!v.ok) return no(v.error);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const actual = await tx.fotofficeGaleriaSeccion.findFirst({ where: { id: seccionId, workspaceId }, select: { id: true, galeriaId: true } });
      if (!actual) return no(MENSAJES_SECCION.noExiste);
      await tx.fotofficeGaleriaSeccion.updateMany({ where: { id: seccionId, workspaceId }, data: { name: v.nombre, text: v.texto } });
      const fila = await tx.fotofficeGaleriaSeccion.findFirst({ where: { id: seccionId, workspaceId }, select: SELECT });
      await registrarEvento(tx, { workspaceId, galeriaId: actual.galeriaId as string, tipo: "GALERIA_SECCIONES_EDITADAS", actorUserId: ctx.userId, data: { accion: "EDITADA" } });
      return { ok: true as const, seccion: aSeccion(fila as Fila) };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}

/** Borra la sección. Sus fotos no se borran: quedan sin sección (se limpia `seccionId` a propósito, aunque la base ya lo haga). */
export async function borrarSeccion(ctx: CtxGalerias, seccionId: unknown): Promise<ResultadoSimpleSeccion> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(seccionId)) return no(M.datosInvalidos);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const actual = await tx.fotofficeGaleriaSeccion.findFirst({ where: { id: seccionId, workspaceId }, select: { id: true, galeriaId: true } });
      if (!actual) return no(MENSAJES_SECCION.noExiste);
      await tx.fotofficeGaleriaFoto.updateMany({ where: { seccionId, workspaceId }, data: { seccionId: null } });
      await tx.fotofficeGaleriaSeccion.deleteMany({ where: { id: seccionId, workspaceId } });
      await registrarEvento(tx, { workspaceId, galeriaId: actual.galeriaId as string, tipo: "GALERIA_SECCIONES_EDITADAS", actorUserId: ctx.userId, data: { accion: "BORRADA" } });
      return { ok: true as const };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}

/** Reordena: `ids` tiene que ser exactamente el conjunto de secciones de la galería, sin repetir. */
export async function ordenarSecciones(ctx: CtxGalerias, galeriaId: unknown, ids: unknown): Promise<ResultadoSimpleSeccion> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  if (!Array.isArray(ids) || !ids.every(idValido) || new Set(ids).size !== ids.length) return no(MENSAJES_SECCION.orden);
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await tx.fotofficeGaleria.findFirst({ where: { id: galeriaId, workspaceId }, select: { id: true } }))) return no(M.noExiste);
      const filas = await tx.fotofficeGaleriaSeccion.findMany({ where: { galeriaId, workspaceId }, select: { id: true } });
      const existentes = new Set((filas as { id: string }[]).map((f) => f.id));
      if (existentes.size !== ids.length || !ids.every((i) => existentes.has(i as string))) return no(MENSAJES_SECCION.orden);
      for (const [i, id] of (ids as string[]).entries()) {
        await tx.fotofficeGaleriaSeccion.updateMany({ where: { id, galeriaId, workspaceId }, data: { order: i } });
      }
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_SECCIONES_EDITADAS", actorUserId: ctx.userId, data: { accion: "ORDENADA" } });
      return { ok: true as const };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}

/** Mueve fotos a una sección (o las deja sin sección con `null`). Todas tienen que ser de la galería. */
export async function asignarFotosASeccion(ctx: CtxGalerias, galeriaId: unknown, fotoIds: unknown, seccionId: unknown | null): Promise<ResultadoSimpleSeccion> {
  if (!puedeGestionarGalerias(ctx)) return no(M.sinPermiso);
  if (!idValido(galeriaId)) return no(M.datosInvalidos);
  if (seccionId !== null && !idValido(seccionId)) return no(M.datosInvalidos);
  if (!Array.isArray(fotoIds) || fotoIds.length === 0 || fotoIds.length > MAX_FOTOS_A_ASIGNAR || !fotoIds.every(idValido)) return no(M.datosInvalidos);
  const unicas = [...new Set(fotoIds as string[])];
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await tx.fotofficeGaleria.findFirst({ where: { id: galeriaId, workspaceId }, select: { id: true } }))) return no(M.noExiste);
      if (seccionId !== null && !(await tx.fotofficeGaleriaSeccion.findFirst({ where: { id: seccionId, galeriaId, workspaceId }, select: { id: true } }))) {
        return no(MENSAJES_SECCION.noExiste);
      }
      const propias = await tx.fotofficeGaleriaFoto.count({ where: { id: { in: unicas }, galeriaId, workspaceId } });
      if (propias !== unicas.length) return no(MENSAJES_SECCION.fotos);
      await tx.fotofficeGaleriaFoto.updateMany({ where: { id: { in: unicas }, galeriaId, workspaceId }, data: { seccionId } });
      await registrarEvento(tx, { workspaceId, galeriaId, tipo: "GALERIA_SECCIONES_EDITADAS", actorUserId: ctx.userId, data: { accion: "FOTOS_ASIGNADAS", fotos: unicas.length } });
      return { ok: true as const };
    }, OPCIONES_TRANSACCION);
  } catch {
    return no(M.guardar);
  }
}
