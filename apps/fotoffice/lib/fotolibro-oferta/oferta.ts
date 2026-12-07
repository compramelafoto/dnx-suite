/**
 * Oferta del fotolibro de la fiesta para los clientes de una galería (página
 * `/galeria/<token>/fotolibro`). Módulo PURO: sin base ni sesión, lo usan la página, la acción y las pruebas.
 *
 * La oferta vive acá, por organización (sin tablas ni migraciones): sólo la tiene encendida DNX Estudio.
 * Para encenderla en otra organización se agrega su id a `OFERTAS`. Los precios, el descuento, las cuotas,
 * el vencimiento y los textos salen de acá: ningún componente los repite.
 */

import { repartirImporte, sumarMeses, aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";

export type FormaDePagoOferta = "UN_PAGO" | "CUOTAS";

export type OfertaFotolibro = {
  /** Interruptor: apagada, la página responde 404 y la acción no crea nada. */
  encendida: boolean;
  /** Precio normal, en pesos. */
  precio: number;
  /** Descuento (%) por pagar todo junto por transferencia. */
  descuentoUnPagoPorcentaje: number;
  /** Cantidad de pagos sin recargo. */
  cuotas: number;
  /** Último día de la promoción ("aaaa-mm-dd", día de Buenos Aires, inclusive). */
  vence: string;
  /** Cómo se dice el vencimiento en la página («hasta el 31 de diciembre»). */
  venceTexto: string;
  textos: {
    /** Nombre del ítem del pedido. */
    item: string;
    /** Etiqueta del evento del pedido. */
    etiquetaPedido: string;
    titulo: string;
    bajada: string;
    /** Lo que trae, en renglones cortos. */
    incluye: readonly string[];
  };
};

/** DNX Estudio. */
export const WORKSPACE_DNX_ESTUDIO = "cmv5z6qxwwmmhf0q5gp8qja1j";

const FOTOLIBRO_DE_LA_FIESTA: OfertaFotolibro = {
  encendida: true,
  precio: 670_000,
  descuentoUnPagoPorcentaje: 20,
  cuotas: 3,
  vence: "2026-12-31",
  venceTexto: "hasta el 31 de diciembre",
  textos: {
    item: "Fotolibro de la fiesta — impresión química, tapa rígida y caja de madera",
    etiquetaPedido: "Fotolibro de la fiesta",
    titulo: "Tu fiesta, en un fotolibro para siempre",
    bajada:
      "Las fotos de tu fiesta merecen salir del teléfono. Armamos con vos un fotolibro para tener en las manos, mirar en familia y guardar toda la vida.",
    incluye: [
      "Impresión química, en papel fotográfico de verdad (no es tinta): colores fieles y fotos que duran décadas.",
      "Tapa rígida, firme y elegante.",
      "Presentado en una caja de madera, listo para regalar o regalarte.",
      "Vos elegís las fotos desde tu galería y nosotros nos ocupamos del diseño.",
    ],
  },
};

const OFERTAS: Readonly<Record<string, OfertaFotolibro>> = {
  [WORKSPACE_DNX_ESTUDIO]: FOTOLIBRO_DE_LA_FIESTA,
};

/** La oferta de la organización si está encendida (vigente o no); null si no la tiene. */
export function ofertaDelWorkspace(workspaceId: string, ofertas: Readonly<Record<string, OfertaFotolibro>> = OFERTAS): OfertaFotolibro | null {
  const o = Object.prototype.hasOwnProperty.call(ofertas, workspaceId) ? ofertas[workspaceId] : undefined;
  return o && o.encendida ? o : null;
}

/** ¿Se puede pedir hoy? `hoy` es el día de Buenos Aires ("aaaa-mm-dd"). */
export function ofertaVigente(oferta: OfertaFotolibro, hoy: string): boolean {
  return hoy <= oferta.vence;
}

export type MontosOferta = {
  precio: number;
  unPago: { total: number; ahorro: number; descuentoPorcentaje: number };
  cuotas: { cantidad: number; importes: number[]; importe: number; total: number };
};

/** Los montos de la oferta, en pesos con dos decimales. Las cuotas suman exacto el precio (el redondeo va en la última). */
export function montosDeOferta(oferta: OfertaFotolibro): MontosOferta {
  const totalUnPago = desdeCentavos(Math.round((aCentavos(oferta.precio) * (100 - oferta.descuentoUnPagoPorcentaje)) / 100));
  const importes = repartirImporte(oferta.precio, oferta.cuotas);
  return {
    precio: oferta.precio,
    unPago: { total: totalUnPago, ahorro: desdeCentavos(aCentavos(oferta.precio) - aCentavos(totalUnPago)), descuentoPorcentaje: oferta.descuentoUnPagoPorcentaje },
    cuotas: { cantidad: oferta.cuotas, importes, importe: importes[0] ?? 0, total: oferta.precio },
  };
}

export function esFormaDePago(v: unknown): v is FormaDePagoOferta {
  return v === "UN_PAGO" || v === "CUOTAS";
}

/**
 * Lo que se le pasa a `crearPedidoManual` (sin el contacto ni la clave): el ítem a precio normal, el
 * descuento global del pago único y el plan por transferencia (hoy y, en cuotas, una por mes).
 */
export function datosDelPedido(oferta: OfertaFotolibro, forma: FormaDePagoOferta, hoy: string) {
  const m = montosDeOferta(oferta);
  const item = {
    id: "fotolibro",
    productId: null,
    nombre: oferta.textos.item,
    descripcion: null,
    cantidad: 1,
    precioUnitario: oferta.precio,
    descuento: null,
    modoPrecio: "LISTA" as const,
    calculo: null,
    seccion: null,
    opcional: false,
  };
  if (forma === "UN_PAGO") {
    return {
      items: [item],
      descuento: { tipo: "PORCENTAJE" as const, valor: oferta.descuentoUnPagoPorcentaje },
      opcion: { tipo: "CONTADO" as const },
      plan: [{ dueDate: hoy, amountArs: m.unPago.total, suggestedMethod: "TRANSFERENCIA" }],
      total: m.unPago.total,
    };
  }
  return {
    items: [item],
    descuento: null,
    opcion: { tipo: "CUOTAS" as const, cuotas: m.cuotas.cantidad },
    plan: m.cuotas.importes.map((amountArs, i) => ({ dueDate: sumarMeses(hoy, i), amountArs, suggestedMethod: "TRANSFERENCIA" })),
    total: m.cuotas.total,
  };
}

/** Clave del alta del pedido: una por cliente de galería, sea cual sea la forma de pago (un pedido solo). */
export function claveDelPedidoOferta(galeriaClienteId: string): string {
  return `fotolibro-oferta-${galeriaClienteId}`.slice(0, 90);
}

/** "Hola, Ana" con el primer nombre; sin nombre, "Hola". */
export function saludo(nombre: string | null | undefined): string {
  const primero = nombre?.trim().split(/\s+/)[0];
  return primero ? `Hola, ${primero}` : "Hola";
}
