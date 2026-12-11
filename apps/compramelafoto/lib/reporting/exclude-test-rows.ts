/** Filtros para métricas y listados “reales” (excluye checkout TEST FASE 2). */
export const excludeTestOrderWhere = { isTest: false as const };
export const excludeTestPreCompraOrderWhere = { isTest: false as const };
/**
 * Ventas reales en pesos argentinos. Los tableros y estudios que suman montos en pesos usan este
 * filtro: las ventas del piloto internacional están en otra moneda y van a «Ventas internacionales».
 */
export const excludeTestArsOrderWhere = { isTest: false as const, currency: "ARS" };
