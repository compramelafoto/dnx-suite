/** Nombres del medio de cobro para los informes de admin (por venta y por fotógrafo). */

const ORDEN: Record<string, number> = { MERCADOPAGO_OWN: 0, WOMPI_OWN: 1, PAYPAL_OWN: 2 };
const NOMBRE: Record<string, string> = { MERCADOPAGO_OWN: "Mercado Pago", WOMPI_OWN: "Wompi", PAYPAL_OWN: "PayPal" };

/** Medio de una venta, según `Order.checkoutPaymentSource`. Los pedidos sin dato son de Mercado Pago. */
export function medioDeVentaLabel(source: string | null | undefined): string {
  return source === "WOMPI" ? "Wompi" : "Mercado Pago";
}

/** Medio de una cuenta de cobro conectada (`ClfIntlCollectionAccount.provider`). */
export function medioDeCobroLabel(provider: string): string {
  return NOMBRE[provider] ?? provider;
}

/** Medios activos de un fotógrafo, sin repetir: «Mercado Pago + Wompi». */
export function mediosDeCobroLabel(providers: readonly string[]): string {
  const unicos = [...new Set(providers)].sort((a, b) => (ORDEN[a] ?? 9) - (ORDEN[b] ?? 9));
  return unicos.length ? unicos.map(medioDeCobroLabel).join(" + ") : "—";
}
