import "server-only";
import { prisma } from "@repo/db";
import { DIAS_DE_CONSUMO, type ItemStock } from "./avisos";

/** Avisos de compra contra la base. */

const MS_DIA = 24 * 60 * 60 * 1000;
const RAZONES_QUE_CONSUMEN = ["VENTA", "CONSUMO", "PEDIDO"];
const RAZONES = [...RAZONES_QUE_CONSUMEN, "DEVOLUCION"];

/**
 * Cuánto salió de cada producto en los últimos 30 días corridos: lo que se vendió, consumió
 * o fue a un pedido, menos lo que volvió por devolución. Nunca negativo.
 */
export async function consumo30PorProducto(
  workspaceId: string,
  ahora: Date = new Date(),
): Promise<Map<string, number>> {
  const desde = new Date(ahora.getTime() - DIAS_DE_CONSUMO * MS_DIA);
  const filas = await prisma.stockMovement.groupBy({
    by: ["productId", "reason"],
    where: { workspaceId, reason: { in: RAZONES }, createdAt: { gte: desde } },
    _sum: { qty: true },
  });
  const neto = new Map<string, number>();
  for (const f of filas) {
    const qty = Number(f._sum.qty ?? 0);
    // Las salidas vienen firmadas en negativo; la devolución suma. Consumo = -Σ.
    neto.set(f.productId, (neto.get(f.productId) ?? 0) - qty);
  }
  for (const [k, v] of neto) neto.set(k, Math.max(0, v));
  return neto;
}

/** El `sourceModule` de los ajustes del conteo semanal (lib/agentes/stock/conteo-servidor.ts). */
export const SOURCE_MODULE_CONTEO = "conteo-stock";
const DIAS_CONSUMO_COMPRA = 28;
/** Un conteo que empezó la semana anterior puede tener renglones deshechos dentro del período. */
const DIAS_CONTEO_QUE_CRUZA = 7;

/**
 * Los renglones de conteo con el ajuste deshecho, de los conteos desde esa fecha (una semana antes,
 * por el conteo que la cruza). Su ajuste no fue gasto real.
 */
export async function renglonesDeshechosDesde(ws: string, desde: Date): Promise<string[]> {
  const conteos = await prisma.fotofficeConteoStock.findMany({
    where: { workspaceId: ws, semana: { gte: new Date(desde.getTime() - DIAS_CONTEO_QUE_CRUZA * MS_DIA) } },
    select: { id: true },
  });
  if (conteos.length === 0) return [];
  const renglones = await prisma.fotofficeConteoStockRenglon.findMany({
    where: { conteoId: { in: conteos.map((c) => c.id) }, deshecho: true },
    select: { id: true },
  });
  return renglones.map((r) => r.id);
}

/**
 * Las salidas de cada producto entre `desde` (incluido) y `hasta` (excluido), en unidades de stock:
 * ventas, consumo, apartados y lo que faltó en los conteos (los ajustes negativos del conteo
 * semanal, menos los que se deshicieron). Las devoluciones y los ajustes positivos no restan.
 */
export async function salidasPorProducto(ws: string, desde: Date, hasta?: Date): Promise<Map<string, number>> {
  const deshechos = await renglonesDeshechosDesde(ws, desde);
  const filas = await prisma.stockMovement.groupBy({
    by: ["productId"],
    where: {
      workspaceId: ws,
      createdAt: hasta ? { gte: desde, lt: hasta } : { gte: desde },
      qty: { lt: 0 },
      OR: [
        { reason: { in: RAZONES_QUE_CONSUMEN } },
        { reason: "AJUSTE", sourceModule: SOURCE_MODULE_CONTEO, ...(deshechos.length ? { sourceRef: { notIn: deshechos } } : {}) },
      ],
    },
    _sum: { qty: true },
  });
  const salidas = new Map<string, number>();
  for (const f of filas) {
    const salida = -Number(f._sum?.qty ?? 0);
    if (salida > 0) salidas.set(f.productId, salida);
  }
  return salidas;
}

/**
 * El consumo de las últimas 4 semanas para la propuesta de compra (spec 2026-12-31-agente-stock-y-compras):
 * a diferencia de `consumo30PorProducto`, cuenta los faltantes de los conteos como gasto.
 */
export async function consumo28PorProducto(ws: string, ahora: Date = new Date()): Promise<Map<string, number>> {
  return salidasPorProducto(ws, new Date(ahora.getTime() - DIAS_CONSUMO_COMPRA * MS_DIA));
}

/** Los productos con control de stock, listos para calcular qué comprar. */
export async function itemsDeStock(workspaceId: string): Promise<ItemStock[]> {
  const [productos, consumo] = await Promise.all([
    prisma.product.findMany({
      where: { workspaceId, isActive: true, tracksStock: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        stockQty: true,
        minStockQty: true,
        tracksStock: true,
        supplierName: true,
        fotofficeInsumo: { select: { unidad: true, unidadCompra: true, unidadesPorCompra: true } },
      },
    }),
    consumo30PorProducto(workspaceId),
  ]);
  return productos.map((p) => ({
    productId: p.id,
    nombre: p.name,
    stockQty: p.stockQty,
    minStockQty: p.minStockQty,
    tracksStock: p.tracksStock,
    unidad: p.fotofficeInsumo?.unidad ?? null,
    proveedor: p.supplierName,
    unidadCompra: p.fotofficeInsumo?.unidadCompra ?? null,
    unidadesPorCompra: p.fotofficeInsumo?.unidadesPorCompra ?? null,
    consumo30: consumo.get(p.id) ?? 0,
  }));
}
