import type { Paso } from "./reglas";

/** Pedido común: `PrintOrder.status` -> paso unificado. */
export function pasoDeComun(status: string): Paso {
  switch (status) {
    case "IN_PRODUCTION":
    case "READY":
    case "SHIPPED":
      return "EN_LABORATORIO";
    case "READY_TO_PICKUP":
      return "PARA_ENTREGAR";
    case "DELIVERED":
    case "RETIRED":
      return "ENTREGADO";
    case "CANCELED":
      return "CANCELADO";
    default:
      return "PREPARACION"; // CREATED y cualquier estado nuevo
  }
}

/** Pedido escolar: `UbicacionEnEmbudo` -> paso unificado (el pago pendiente cuenta como preparación). */
export function pasoDeEscolar(ubicacion: string): Paso {
  switch (ubicacion) {
    case "PARA_IMPRIMIR":
      return "PARA_IMPRIMIR";
    case "EN_IMPRENTA":
      return "EN_LABORATORIO";
    case "PARA_ENTREGAR":
    case "LISTO_PARA_RETIRAR":
      return "PARA_ENTREGAR";
    case "ENTREGADO":
      return "ENTREGADO";
    case "CANCELADO":
      return "CANCELADO";
    default:
      return "PREPARACION"; // POR_CANJEAR, REVISAR_DISENO, CAMBIOS_PEDIDOS, PAGO_PENDIENTE
  }
}
