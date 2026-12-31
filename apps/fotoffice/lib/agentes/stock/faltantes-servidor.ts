import "server-only";
import { prisma } from "@repo/db";
import { hoyArgentina, medianocheArgentina } from "../../equipo/fechas";
import { buscarRepetido, normalizarTexto, type MotivoFaltante } from "./faltantes";

const MOTIVOS: MotivoFaltante[] = ["POCO", "AGOTADO", "PEDIDO_SIN_STOCK"];
const LARGO_MINIMO = 2;
const LARGO_MAXIMO = 80;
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
