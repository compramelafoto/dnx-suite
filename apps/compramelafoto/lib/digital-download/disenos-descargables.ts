/**
 * Qué diseños aparecen en el centro de descargas. La familia nunca baja el librito ni nada armado
 * con plantilla de un pedido escolar: sólo se muestran los diseños propios de un pedido común en un
 * álbum que no es de un colegio.
 *
 * Señales de «escolar» (todas las altas escolares llevan al menos una): ítem de la tienda escolar
 * (`orderItemId`); canje de combo (`redeemsOrderId`, lo llevan todos los pedidos de canje: el de
 * `redeem-preventa-pack-order-v1` y el de `external-voucher`); `organizerSchoolId`; y, para la compra
 * directa (pedido de Mercado Pago común, sin nada de lo anterior), que el álbum sea de un colegio
 * (`Album.schoolId`) o esté en modo `SCHOOL`. Un pedido prepago (`PREPAID_PACK`) por sí solo no
 * alcanza: los packs de galería con diseño también se pagan con un combo.
 */
export type DisenoParaElCentro = {
  orderItemId: number | null;
  order: {
    redeemsOrderId: number | null;
    organizerSchoolId: number | null;
    album: { schoolId: number | null; mode: string } | null;
  } | null;
};

export function disenoSeDescargaEnElCentro(d: DisenoParaElCentro): boolean {
  if (d.orderItemId != null) return false; // tienda escolar (preventa)
  const o = d.order;
  if (!o) return false;
  if (o.redeemsOrderId != null || o.organizerSchoolId != null) return false;
  if (o.album && (o.album.schoolId != null || o.album.mode === "SCHOOL")) return false;
  return true;
}
