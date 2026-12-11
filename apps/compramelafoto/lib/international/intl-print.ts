import { majorToStored } from "./money";
import { mpRequiresWholeUnits, roundToWholeUnits } from "./intl-order";

/**
 * Fotos impresas en un álbum internacional (piloto).
 *
 * No hay reparto con un laboratorio: el cliente le paga todo al fotógrafo (precio + 15 %)
 * y el fotógrafo le encarga las copias a su propio laboratorio y le paga por su cuenta.
 * Los precios salen de los productos del fotógrafo (`PhotographerProduct`), cargados en
 * la moneda de su país: `retailPrice` va en unidades enteras de esa moneda (como en pesos).
 */

export type IntlPrintProductRow = {
  id: number;
  name: string;
  size: string | null;
  acabado: string | null;
  retailPrice: number;
  currency: string;
  isActive: boolean;
  albumId: number | null;
};

export type IntlPrintProduct = {
  id: number;
  name: string;
  size: string | null;
  acabado: string | null;
  /** Precio del fotógrafo por copia, en la unidad guardada de la moneda. */
  unitStored: number;
};

/** Del precio del producto (unidades enteras) a la unidad guardada del pedido. */
export function productPriceToStored(retailPrice: number, currency: string): number {
  if (!Number.isFinite(retailPrice) || retailPrice <= 0) return 0;
  const stored = majorToStored(retailPrice, currency);
  return mpRequiresWholeUnits(currency) ? roundToWholeUnits(stored, currency) : stored;
}

/**
 * Productos que se ofrecen en un álbum: activos, en la moneda del álbum y con precio.
 * Si el álbum tiene productos propios (precios de un colegio), se ofrecen sólo esos,
 * igual que en la galería argentina.
 */
export function intlPrintProductsForAlbum(
  rows: IntlPrintProductRow[],
  albumId: number,
  currency: string,
): IntlPrintProduct[] {
  const usable = rows.filter(
    (r) => r.isActive && r.currency === currency && productPriceToStored(r.retailPrice, currency) > 0,
  );
  const propios = usable.filter((r) => r.albumId === albumId);
  const lista = propios.length > 0 ? propios : usable.filter((r) => r.albumId == null);
  return lista.map((r) => ({
    id: r.id,
    name: r.name,
    size: r.size,
    acabado: r.acabado,
    unitStored: productPriceToStored(r.retailPrice, currency),
  }));
}

/** Nombre corto para mostrarle al cliente: "Foto 13x18 · Mate". */
export function intlPrintProductLabel(p: { name: string; size: string | null; acabado: string | null }): string {
  const extra = [p.size && !p.name.includes(p.size) ? p.size : null, p.acabado ? acabadoLabel(p.acabado) : null]
    .filter(Boolean)
    .join(" · ");
  return extra ? `${p.name} · ${extra}` : p.name;
}

function acabadoLabel(a: string): string {
  const t = a.trim().toUpperCase();
  if (t === "BRILLO") return "Brillo";
  if (t === "MATE") return "Mate";
  return a.trim();
}

/** Lo que el cliente eligió para una foto. */
export type IntlLineInput =
  | { photoId: number; kind: "digital" }
  | { photoId: number; kind: "print"; productId: number; quantity: number };

export type IntlPricedLine =
  | { photoId: number; kind: "digital"; unitStored: number; quantity: 1; subtotalStored: number }
  | {
      photoId: number;
      kind: "print";
      product: IntlPrintProduct;
      unitStored: number;
      quantity: number;
      subtotalStored: number;
    };

export const INTL_PRINT_MAX_COPIES = 50;

/**
 * Precio de cada línea. Las fotos digitales repetidas se cobran una vez; una misma foto
 * puede ir en varios tamaños impresos. Los errores están escritos para el cliente.
 */
export function priceIntlLines(
  lines: IntlLineInput[],
  opts: { digitalUnitStored: number | null; digitalEnabled: boolean; printEnabled: boolean; products: IntlPrintProduct[] },
): { ok: true; lines: IntlPricedLine[]; subtotalStored: number } | { ok: false; error: string } {
  const byId = new Map(opts.products.map((p) => [p.id, p]));
  const out: IntlPricedLine[] = [];
  const digitales = new Set<number>();
  for (const l of lines) {
    if (l.kind === "digital") {
      if (!opts.digitalEnabled || !opts.digitalUnitStored || opts.digitalUnitStored <= 0) {
        return { ok: false, error: "Este álbum no vende fotos digitales." };
      }
      if (digitales.has(l.photoId)) continue;
      digitales.add(l.photoId);
      out.push({ photoId: l.photoId, kind: "digital", unitStored: opts.digitalUnitStored, quantity: 1, subtotalStored: opts.digitalUnitStored });
      continue;
    }
    if (!opts.printEnabled) return { ok: false, error: "Este álbum no vende fotos impresas." };
    const product = byId.get(l.productId);
    if (!product) return { ok: false, error: "Uno de los tamaños elegidos ya no está disponible. Volvé a elegirlo." };
    const quantity = Math.floor(l.quantity);
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > INTL_PRINT_MAX_COPIES) {
      return { ok: false, error: `La cantidad de copias tiene que ser entre 1 y ${INTL_PRINT_MAX_COPIES}.` };
    }
    out.push({
      photoId: l.photoId,
      kind: "print",
      product,
      unitStored: product.unitStored,
      quantity,
      subtotalStored: product.unitStored * quantity,
    });
  }
  return { ok: true, lines: out, subtotalStored: out.reduce((a, l) => a + l.subtotalStored, 0) };
}

/** Ítem del checkout (`tipo`, `size`, `productId`, `quantity`) a la elección de la foto. */
export function intlLineFromCheckoutItem(
  photoId: number,
  it: { tipo?: unknown; size?: unknown; productId?: unknown; quantity?: unknown; includedWithPrint?: boolean },
): IntlLineInput | null {
  if (it.includedWithPrint) return null;
  if (it.tipo === "digital" || it.size === "DIGITAL") return { photoId, kind: "digital" };
  const productId = Number(it.productId);
  if (!Number.isInteger(productId) || productId <= 0) return null;
  return { photoId, kind: "print", productId, quantity: Number(it.quantity ?? 1) };
}
