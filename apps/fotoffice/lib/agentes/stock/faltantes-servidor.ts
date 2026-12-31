import "server-only";
import { prisma } from "@repo/db";
import { hoyArgentina, medianocheArgentina } from "../../equipo/fechas";
import { buscarRepetido, type MotivoFaltante } from "./faltantes";

const MOTIVOS: MotivoFaltante[] = ["POCO", "AGOTADO", "PEDIDO_SIN_STOCK"];
const LARGO_MINIMO = 2;
const LARGO_MAXIMO = 80;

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

  const ahora = new Date();
  const delDia = await prisma.fotofficeFaltante.findMany({
    where: {
      workspaceId: ws,
      motivo: datos.motivo,
      creadoPorUserId: datos.userId,
      creadoEn: { gte: medianocheArgentina(hoyArgentina(ahora)) },
    },
    select: { id: true, productId: true, texto: true, creadoEn: true },
  });
  const repetido = buscarRepetido(
    { productId, texto, motivo: datos.motivo, userId: datos.userId },
    delDia.map((f) => ({ ...f, motivo: datos.motivo, userId: datos.userId })),
    ahora,
  );
  if (repetido?.id) return { ok: true, id: repetido.id, repetido: true };

  const creado = await prisma.fotofficeFaltante.create({
    data: {
      workspaceId: ws,
      productId,
      texto,
      motivo: datos.motivo,
      comentario: datos.comentario?.trim() || null,
      origen: datos.origen,
      creadoPorUserId: datos.userId,
      creadoEn: ahora,
    },
    select: { id: true },
  });
  return { ok: true, id: creado.id, repetido: false };
}

/** Los productos activos cuyo nombre contiene lo escrito, con los insumos primero. */
export async function candidatos(ws: string, texto: string, limite = 3): Promise<{ id: string; name: string }[]> {
  const q = texto.trim();
  if (q.length < LARGO_MINIMO) return [];
  return prisma.product.findMany({
    where: { workspaceId: ws, isActive: true, name: { contains: q, mode: "insensitive" } },
    // "INSUMO" va antes que "PRODUCTO" y "SERVICIO" en orden alfabético.
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    take: limite,
    select: { id: true, name: true },
  });
}
