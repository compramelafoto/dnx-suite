/** Cuentas de la deuda con el organizador, sin base: ver `deuda-organizador.ts`. */

/** Lo aplicado y todavía no asignado a un retiro: el "vuelto" que espera al próximo. */
export function poolSinLiquidar(aplicado: number, liquidado: number): number {
  return Math.max(0, aplicado - liquidado);
}

/** Saldo que todavía hay que pagarle con el recargo. */
export function saldoPendiente(abiertos: number, aplicado: number, liquidado: number): number {
  return Math.max(0, Math.floor(abiertos - poolSinLiquidar(aplicado, liquidado)));
}

/**
 * Qué retiros se pueden dar por pagados con lo aplicado: enteros y en orden (del más viejo al
 * más nuevo). Se corta en el primero que no alcanza, para no saltear deudas viejas.
 */
export function retirosCubiertos(
  retiros: Array<{ id: number; monto: number }>,
  pool: number,
): number[] {
  const cubiertos: number[] = [];
  let resto = pool;
  for (const r of retiros) {
    if (r.monto > resto) break;
    cubiertos.push(r.id);
    resto -= r.monto;
  }
  return cubiertos;
}
