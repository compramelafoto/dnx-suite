/**
 * Qué diseños aparecen en el centro de descargas. La familia nunca baja el librito ni nada armado
 * con plantilla de un pedido escolar (canje o tienda): sólo se muestran los diseños propios de un
 * pedido común.
 */
export type DisenoParaElCentro = {
  orderItemId: number | null;
  order: { checkoutPaymentSource: string; redeemsOrderId: number | null; organizerSchoolId: number | null } | null;
};

export function disenoSeDescargaEnElCentro(d: DisenoParaElCentro): boolean {
  if (d.orderItemId != null) return false; // tienda escolar (preventa)
  if (!d.order) return false;
  if (d.order.checkoutPaymentSource === "PREPAID_PACK") return false; // canje de pack escolar
  if (d.order.redeemsOrderId != null || d.order.organizerSchoolId != null) return false;
  return true;
}
