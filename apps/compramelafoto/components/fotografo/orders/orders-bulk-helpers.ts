import { buildCustomerWhatsappUrl } from "./photographer-order-contact";
import {
  getOrderFulfillmentKind,
  isDataProtected,
  isDownloadAvailable,
  isOrderPaid,
  rowKey,
  type PhotographerOrderRow,
} from "./photographer-order-types";

export function resolveSelectedOrders(
  orders: PhotographerOrderRow[],
  selectedKeys: Set<string>
): PhotographerOrderRow[] {
  if (selectedKeys.size === 0) return [];
  return orders.filter((o) => selectedKeys.has(rowKey(o)));
}

export function getBulkDownloadableOrders(orders: PhotographerOrderRow[]): PhotographerOrderRow[] {
  return orders.filter(isDownloadAvailable);
}

export function getBulkExportableOrders(orders: PhotographerOrderRow[]): PhotographerOrderRow[] {
  return orders.filter((o) => {
    if (!isOrderPaid(o) || isDataProtected(o)) return false;
    if (o.source === "PRINT_ORDER") return true;
    const fk = getOrderFulfillmentKind(o);
    return fk === "PRINT" || fk === "MIXED" || Boolean(o.hasPrintItems);
  });
}

/**
 * Los que se pueden mandar al laboratorio desde los paneles de impresión: pedidos de álbum pagados
 * con copias. Las impresiones directas (`PRINT_ORDER`) y las pruebas DEMO no aparecen en esos paneles.
 */
export function getBulkLabOrders(orders: PhotographerOrderRow[]): PhotographerOrderRow[] {
  return getBulkExportableOrders(orders).filter((o) => o.source === "ALBUM_ORDER" && !o.isDemo);
}

/** Los dos paneles desde donde se manda al laboratorio. */
export const PANELES_DE_IMPRESION = [
  {
    href: "/fotografo/escuelas/pedidos?paso=PARA_IMPRIMIR",
    titulo: "Pedidos de colegios",
    detalle:
      "Packs, carpetas y copias de álbumes escolares. En «Pedidos escolares», paso 4 «Para imprimir», tocá «Mandar al laboratorio».",
  },
  {
    href: "/fotografo/impresiones",
    titulo: "Eventos, deportes y otros álbumes",
    detalle: "En «Impresiones», marcá los pedidos, tocá «Armar lote» y después «Enviar».",
  },
] as const;

export function getBulkDeliverableOrders(orders: PhotographerOrderRow[]): PhotographerOrderRow[] {
  return orders.filter(
    (o) =>
      o.source === "PRINT_ORDER" &&
      isOrderPaid(o) &&
      o.status !== "DELIVERED" &&
      o.status !== "RETIRED" &&
      o.status !== "CANCELED"
  );
}

export function getBulkWhatsappOrder(orders: PhotographerOrderRow[]): PhotographerOrderRow | null {
  const eligible = orders.filter(
    (o) =>
      !isDataProtected(o) &&
      buildCustomerWhatsappUrl(o.customerPhone, o.customerName, o.photographerInstagram, o.agencyName)
  );
  return eligible.length === 1 ? eligible[0]! : null;
}

export function getBulkWhatsappUrl(order: PhotographerOrderRow): string | null {
  if (isDataProtected(order)) return null;
  return buildCustomerWhatsappUrl(order.customerPhone, order.customerName, order.photographerInstagram, order.agencyName);
}
