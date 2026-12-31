/**
 * Propuesta de compra del agente STOCK (spec 2026-12-31-agente-stock-y-compras). Módulo PURO:
 * las cantidades y los días los calcula este código, nunca Claude. Toda cantidad está en
 * unidades de stock (las de `stockQty`); `unidadCompra` es solo un rótulo.
 */

export const DEMORA_POR_OMISION = 3;
/** Un mes raro del año pasado no puede multiplicar la compra sin límite. */
export const FACTOR_ESTACIONAL_MAX = 3;

/** El consumo por día es el promedio de las últimas 4 semanas. */
const DIAS_DE_CONSUMO = 28;
const DIAS_A_CUBRIR = 60;
const DIAS_TOPE = 90;
/** Se compra si no llega a la demora más este margen. */
const MARGEN_COMPRA = 7;
const MARGEN_URGENTE = 2;
const UMBRAL_ESTACIONAL = 1.3;
/** Para que un error de decimales no sume (ni reste) una unidad al redondear. */
const EPSILON = 1e-9;

export type ItemCompra = {
  productId: string;
  nombre: string;
  stockQty: number;
  minStockQty: number | null;
  unidadesPorCompra: number | null;
  unidadCompra: string | null;
  demoraDias: number | null;
  proveedorId: string | null;
  costoArs: number | null;
  consumo28: number;
  consumoMesAnterior: number | null;
  consumoMismoMesAnioPasado: number | null;
  faltanteAbierto: "AGOTADO" | "PEDIDO_SIN_STOCK" | "POCO" | null;
  esSiempre: boolean;
};

export type RenglonCalculado = {
  productId: string;
  nombre: string;
  cantidad: number;
  unidadCompra: string | null;
  proveedorId: string | null;
  costoArs: number | null;
  porqueBase: string;
};

export function consumoDia(i: ItemCompra): number {
  return Math.max(0, i.consumo28) / DIAS_DE_CONSUMO;
}

function demora(i: ItemCompra): number {
  return i.demoraDias ?? DEMORA_POR_OMISION;
}

/**
 * La misma fórmula de lib/stock/avisos.ts, pero multiplicando antes de dividir: con el consumo
 * por día ya dividido, los decimales pueden comerse un día. Sin consumo la cobertura es infinita.
 */
function cobertura(i: ItemCompra): number {
  if (i.consumo28 <= 0) return Number.POSITIVE_INFINITY;
  if (i.stockQty <= 0) return 0;
  return Math.floor((i.stockQty * DIAS_DE_CONSUMO) / i.consumo28);
}

function bajoMinimo(i: ItemCompra): boolean {
  return i.minStockQty !== null && i.stockQty < i.minStockQty;
}

export function hayQueComprar(i: ItemCompra): boolean {
  return (
    cobertura(i) < demora(i) + MARGEN_COMPRA ||
    bajoMinimo(i) ||
    i.faltanteAbierto === "AGOTADO" ||
    i.faltanteAbierto === "PEDIDO_SIN_STOCK"
  );
}

export function esUrgente(i: ItemCompra): boolean {
  return i.esSiempre && cobertura(i) < demora(i) + MARGEN_URGENTE;
}

export function factorEstacional(i: ItemCompra, hayAnio: boolean): number {
  const anterior = i.consumoMesAnterior ?? 0;
  const anioPasado = i.consumoMismoMesAnioPasado ?? 0;
  if (!hayAnio || anterior <= 0 || anioPasado <= 0) return 1;
  const razon = anioPasado / anterior;
  return razon > UMBRAL_ESTACIONAL ? Math.min(razon, FACTOR_ESTACIONAL_MAX) : 1;
}

export function cantidadSugerida(i: ItemCompra, conEstacionalidad: boolean): number {
  const unidad = i.unidadesPorCompra && i.unidadesPorCompra > 0 ? i.unidadesPorCompra : 1;
  const haciaArriba = (n: number) => Math.ceil(n / unidad - EPSILON) * unidad;

  // Lo que falta para el mínimo: la sugerencia nunca deja al producto por debajo.
  const paraElMinimo = i.minStockQty === null ? 0 : Math.max(0, i.minStockQty - i.stockQty);

  if (i.consumo28 > 0) {
    const gasto = (dias: number) =>
      (dias * i.consumo28 * factorEstacional(i, conEstacionalidad)) / DIAS_DE_CONSUMO;
    const base = Math.max(Math.ceil(gasto(DIAS_A_CUBRIR) - i.stockQty - EPSILON), paraElMinimo);
    if (base > 0) {
      const redondeada = haciaArriba(base);
      const tope = gasto(DIAS_TOPE);
      if (redondeada <= tope + EPSILON) return redondeada;
      // El tope recorta, pero no por debajo del mínimo ni de una unidad de compra.
      return Math.max(Math.floor(tope / unidad + EPSILON) * unidad, haciaArriba(paraElMinimo), unidad);
    }
  }

  // Sin consumo, o con los dos meses ya cubiertos: completar el mínimo, o una unidad de compra.
  return paraElMinimo > 0 ? haciaArriba(paraElMinimo) : unidad;
}

function fraseEstacional(factor: number): string {
  const porciento = Math.round((factor - 1) * 100);
  const cuanto =
    porciento === 100 ? "el doble" : porciento === 200 ? "el triple" : `un ${porciento} % más`;
  return `El año pasado en este mes se gastó ${cuanto}.`;
}

export function porqueBase(i: ItemCompra, hayAnio = false): string {
  const frases: string[] = [];
  const terminado = i.stockQty <= 0 || i.faltanteAbierto === "AGOTADO";

  if (terminado) {
    frases.push("Se terminó.");
  } else {
    const dias = cobertura(i);
    if (dias < demora(i) + MARGEN_COMPRA) {
      const alcanza = dias < 1 ? "menos de un día" : dias === 1 ? "1 día" : `${dias} días`;
      frases.push(`Te alcanza para ${alcanza} y el proveedor tarda ${Math.round(demora(i))}.`);
    }
  }
  if (i.minStockQty !== null && i.stockQty < i.minStockQty) {
    frases.push(`Está debajo del mínimo (${Math.round(i.stockQty)} de ${Math.round(i.minStockQty)}).`);
  }
  if (i.faltanteAbierto === "PEDIDO_SIN_STOCK") frases.push("Un cliente lo pidió y no había.");

  if (i.consumo28 <= 0) {
    frases.push("Sin consumo para calcular: decidí vos la cantidad.");
  } else {
    const factor = factorEstacional(i, hayAnio);
    if (factor > 1) frases.push(fraseEstacional(factor));
  }
  return frases.join(" ");
}

export function armarRenglones(items: ItemCompra[], hayAnio: boolean): RenglonCalculado[] {
  return items
    .filter(hayQueComprar)
    .sort((a, b) => {
      const ua = esUrgente(a) ? 0 : 1;
      const ub = esUrgente(b) ? 0 : 1;
      if (ua !== ub) return ua - ub;
      const da = cobertura(a);
      const db = cobertura(b);
      // Se comparan así porque Infinito menos Infinito no es un número.
      if (da !== db) return da < db ? -1 : 1;
      return a.nombre.localeCompare(b.nombre, "es");
    })
    .map((i) => ({
      productId: i.productId,
      nombre: i.nombre,
      cantidad: cantidadSugerida(i, hayAnio),
      unidadCompra: i.unidadCompra,
      proveedorId: i.proveedorId,
      costoArs: i.costoArs,
      porqueBase: porqueBase(i, hayAnio),
    }));
}
