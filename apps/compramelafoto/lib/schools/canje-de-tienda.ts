/**
 * El canje de un pedido de la tienda escolar (parte pura). En la tienda, los packs son los `Order`
 * PREVENTA_PACK pagados cuyo `preCompraPaymentRef` es la pre-compra. El pedido sigue «como un
 * canje» sólo cuando TODOS sus packs ya se canjearon: uno sin canjear todavía tiene algo para elegir.
 *
 * La usan el panel de pedidos escolares y el QR del sobre, para que los dos digan el mismo paso.
 */

export type PackDeTienda = {
  preCompraPaymentRef: string | null;
  redemptionOrderId: number | null;
};

/** Pre-compra (como texto, igual que `preCompraPaymentRef`) → pedido del canje, si ya se canjeó entero. */
export function canjesCompletosDeTienda(packs: PackDeTienda[]): Map<string, number> {
  const salida = new Map<string, number>();
  for (const ref of new Set(packs.map((p) => String(p.preCompraPaymentRef ?? "").trim()))) {
    if (!ref) continue;
    const delPedido = packs.filter((p) => String(p.preCompraPaymentRef ?? "").trim() === ref);
    if (delPedido.length && delPedido.every((p) => p.redemptionOrderId != null)) {
      salida.set(ref, delPedido[0].redemptionOrderId!);
    }
  }
  return salida;
}
