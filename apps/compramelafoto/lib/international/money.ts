import { formatPurchaseArs } from "@/lib/album-purchase/format-purchase-ars";

/**
 * Decimales de la unidad menor guardada. ARS y CLP se guardan en unidades enteras
 * (en CLF los pesos van enteros); el resto se guarda en centavos.
 */
export function minorUnitDigits(currency: string): number {
  return currency === "ARS" || currency === "CLP" ? 0 : 2;
}

/** Del valor guardado (centavos o enteros) al monto "normal" (ej. 250 USD-centavos → 2.5). */
export function storedToMajor(stored: number, currency: string): number {
  return stored / 10 ** minorUnitDigits(currency);
}

/** Del monto "normal" al valor guardado, redondeado al entero más cercano. */
export function majorToStored(major: number, currency: string): number {
  return Math.round(major * 10 ** minorUnitDigits(currency));
}

/** Texto para mostrar el monto guardado en la moneda indicada. */
export function formatMoney(stored: number, currency: string): string {
  if (currency === "ARS") return formatPurchaseArs(stored);
  const d = minorUnitDigits(currency);
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(storedToMajor(stored, currency));
}

/**
 * Precio de un video tal como lo guarda `VideoAsset.priceCents` (precio × 100 en la
 * moneda del álbum), listo para mostrarle al fotógrafo.
 */
export function formatVideoPriceCents(priceCents: number, currency: string): string {
  return formatMoney(majorToStored(priceCents / 100, currency), currency);
}

/** Lo que escribe el fotógrafo en el campo de precio, a `priceCents`. Vacío o inválido: null. */
export function priceInputToVideoCents(input: string): number | null {
  const t = input.replace(/\s/g, "").replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/**
 * Lee un precio escrito por el fotógrafo, entendiendo el punto o la coma de miles:
 * «15.000» → 15000, «1.234,56» → 1234.56, «15,50» → 15.5, «1,234.56» → 1234.56.
 * En monedas sin decimales (CLP, ARS) cualquier punto o coma con 3 cifras detrás es de miles.
 * Devuelve el monto "normal" (no el guardado) o null si no es un número.
 */
export function parsePriceInput(raw: string, currency: string): number | null {
  const t = raw.trim().replace(/\s/g, "").replace(/^\$/, "");
  if (!t) return null;
  let normal: string;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) {
    normal = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) {
    normal = t.replace(/,/g, "");
  } else if (minorUnitDigits(currency) === 0 && /^\d+[.,]\d{3}$/.test(t)) {
    normal = t.replace(/[.,]/, "");
  } else {
    normal = t.replace(",", ".");
  }
  if (!/^\d+(\.\d+)?$/.test(normal)) return null;
  const n = Number(normal);
  return Number.isFinite(n) ? n : null;
}
