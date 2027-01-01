import "server-only";
import { prisma } from "@repo/db";
import { hoyArgentina, medianocheArgentina } from "../../equipo/fechas";
import { buscarRepetido, MAX_TEXTO_FALTANTE, normalizarTexto, type MotivoFaltante } from "./faltantes";

const MOTIVOS: MotivoFaltante[] = ["POCO", "AGOTADO", "PEDIDO_SIN_STOCK"];
const LARGO_MINIMO = 2;
const LARGO_MAXIMO = MAX_TEXTO_FALTANTE;
const COMENTARIO_MAXIMO = 280;
const SEPARADOR = " · ";

export type DatosFaltante = {
  productId?: string;
  texto?: string;
  motivo: MotivoFaltante;
  comentario?: string;
  userId: number | null;
  origen: "MI_DIA" | "TELEGRAM";
};

export type ResultadoFaltante = { ok: true; id: string; repetido: boolean } | { ok: false; error: string };

/** Anota que algo falta. Si la misma persona ya lo anotó hoy, devuelve esa anotación. */
export async function anotarFaltante(ws: string, datos: DatosFaltante): Promise<ResultadoFaltante> {
  if (!MOTIVOS.includes(datos.motivo)) return { ok: false, error: "Elegí qué pasa: queda poco, se terminó o un cliente lo pidió." };

  const productId = datos.productId || null;
  // Con producto, el nombre ya dice qué es: el texto libre sólo vale cuando no está cargado.
  const texto = productId ? null : (datos.texto ?? "").replace(/\s+/g, " ").trim();
  if (productId) {
    const producto = await prisma.product.findFirst({ where: { id: productId, workspaceId: ws }, select: { id: true } });
    if (!producto) return { ok: false, error: "No encontré ese producto." };
  } else if (!texto || texto.length < LARGO_MINIMO || texto.length > LARGO_MAXIMO) {
    return { ok: false, error: `Escribí qué falta, entre ${LARGO_MINIMO} y ${LARGO_MAXIMO} letras.` };
  }

  const comentario = datos.comentario?.trim() || null;
  if (comentario && comentario.length > COMENTARIO_MAXIMO) {
    return { ok: false, error: `El comentario es muy largo (máximo ${COMENTARIO_MAXIMO} caracteres).` };
  }

  const ahora = new Date();
  const delDia = await prisma.fotofficeFaltante.findMany({
    where: {
      workspaceId: ws,
      motivo: datos.motivo,
      creadoPorUserId: datos.userId,
      creadoEn: { gte: medianocheArgentina(hoyArgentina(ahora)) },
    },
    select: { id: true, productId: true, texto: true, comentario: true, creadoEn: true },
  });
  const repetido = buscarRepetido(
    { productId, texto, motivo: datos.motivo, userId: datos.userId },
    delDia.map((f) => ({ ...f, motivo: datos.motivo, userId: datos.userId })),
    ahora,
  );
  if (repetido?.id) {
    // Lo que se agrega al volver a anotarlo no se pierde.
    const anterior = delDia.find((f) => f.id === repetido.id)?.comentario;
    if (comentario && !anterior?.split(SEPARADOR).includes(comentario)) {
      await prisma.fotofficeFaltante.update({
        where: { id: repetido.id },
        data: { comentario: anterior ? `${anterior}${SEPARADOR}${comentario}` : comentario },
      });
    }
    return { ok: true, id: repetido.id, repetido: true };
  }

  const creado = await prisma.fotofficeFaltante.create({
    data: {
      workspaceId: ws,
      productId,
      texto,
      motivo: datos.motivo,
      comentario,
      origen: datos.origen,
      creadoPorUserId: datos.userId,
      creadoEn: ahora,
    },
    select: { id: true },
  });
  return { ok: true, id: creado.id, repetido: false };
}

/**
 * Los productos activos cuyo nombre contiene todas las palabras escritas, con los insumos primero.
 * Se filtra acá y no en la base para que no importen los acentos; son unos cientos por espacio.
 */
export async function candidatos(ws: string, texto: string, limite = 3): Promise<{ id: string; name: string }[]> {
  const q = normalizarTexto(texto);
  if (q.length < LARGO_MINIMO) return [];
  const palabras = q.split(" ");
  const activos = await prisma.product.findMany({
    where: { workspaceId: ws, isActive: true },
    select: { id: true, name: true, kind: true },
  });
  return activos
    .filter((p) => {
      const nombre = normalizarTexto(p.name);
      return palabras.every((palabra) => nombre.includes(palabra));
    })
    .sort((a, b) => Number(b.kind === "INSUMO") - Number(a.kind === "INSUMO") || a.name.localeCompare(b.name, "es"))
    .slice(0, limite)
    .map(({ id, name }) => ({ id, name }));
}

/** Lo que el bot muestra de una anotación (y quién la hizo, para saber quién puede cambiarla). */
export type FaltanteResumido = {
  id: string;
  /** El nombre del producto o, si no está cargado, lo que se escribió. */
  nombre: string;
  motivo: MotivoFaltante;
  productId: string | null;
  texto: string | null;
  creadoPorUserId: number | null;
};

/** Una anotación del espacio (o null si no existe o es de otro espacio). */
export async function faltanteDelEspacio(ws: string, id: string): Promise<FaltanteResumido | null> {
  const f = await prisma.fotofficeFaltante.findFirst({
    where: { id, workspaceId: ws },
    select: { id: true, productId: true, texto: true, motivo: true, creadoPorUserId: true },
  });
  if (!f) return null;
  const producto = f.productId
    ? await prisma.product.findFirst({ where: { id: f.productId, workspaceId: ws }, select: { name: true } })
    : null;
  return {
    id: f.id,
    nombre: producto?.name ?? f.texto ?? "",
    motivo: f.motivo as MotivoFaltante,
    productId: f.productId,
    texto: f.texto,
    creadoPorUserId: f.creadoPorUserId,
  };
}

/**
 * Cambia qué pasa (queda poco, se terminó, un cliente lo pidió). Null si no es del espacio. Si esa
 * persona ya había anotado lo mismo ese día con el motivo nuevo, se juntan: el comentario se suma a
 * esa anotación, esta se borra y se devuelve aquella (como al anotar algo repetido).
 */
export async function cambiarMotivoFaltante(ws: string, id: string, motivo: MotivoFaltante): Promise<FaltanteResumido | null> {
  if (!MOTIVOS.includes(motivo)) return null;
  const f = await faltanteDelEspacio(ws, id);
  if (!f) return null;
  if (f.motivo === motivo) return f;

  const actual = await prisma.fotofficeFaltante.findFirst({ where: { id: f.id, workspaceId: ws }, select: { comentario: true, creadoEn: true } });
  const creadoEn = actual?.creadoEn ?? new Date();
  const delDia = await prisma.fotofficeFaltante.findMany({
    where: {
      workspaceId: ws,
      motivo,
      creadoPorUserId: f.creadoPorUserId,
      creadoEn: { gte: medianocheArgentina(hoyArgentina(creadoEn)) },
      id: { not: f.id },
    },
    select: { id: true, productId: true, texto: true, comentario: true, creadoEn: true },
  });
  const repetido = buscarRepetido(
    { productId: f.productId, texto: f.texto, motivo, userId: f.creadoPorUserId },
    delDia.filter((d) => d.id !== f.id).map((d) => ({ ...d, motivo, userId: f.creadoPorUserId })),
    creadoEn,
  );
  if (repetido?.id) {
    const otro = delDia.find((d) => d.id === repetido.id);
    const comentario = actual?.comentario?.trim();
    if (comentario && !otro?.comentario?.split(SEPARADOR).includes(comentario)) {
      await prisma.fotofficeFaltante.update({
        where: { id: repetido.id },
        data: { comentario: otro?.comentario ? `${otro.comentario}${SEPARADOR}${comentario}` : comentario },
      });
    }
    await prisma.fotofficeFaltante.deleteMany({ where: { id: f.id, workspaceId: ws } });
    return faltanteDelEspacio(ws, repetido.id);
  }

  await prisma.fotofficeFaltante.update({ where: { id: f.id }, data: { motivo } });
  return { ...f, motivo };
}

/**
 * Une la anotación a un producto activo del espacio, elegido entre los parecidos. El texto que se
 * escribió se conserva. Null si la anotación o el producto no son del espacio.
 */
export async function elegirProductoFaltante(ws: string, id: string, productId: string): Promise<FaltanteResumido | null> {
  const f = await faltanteDelEspacio(ws, id);
  if (!f) return null;
  const producto = await prisma.product.findFirst({ where: { id: productId, workspaceId: ws, isActive: true }, select: { id: true, name: true } });
  if (!producto) return null;
  if (f.productId !== producto.id) await prisma.fotofficeFaltante.update({ where: { id: f.id }, data: { productId: producto.id } });
  return { ...f, productId: producto.id, nombre: producto.name };
}
