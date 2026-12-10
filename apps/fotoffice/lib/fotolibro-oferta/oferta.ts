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
  /**
   * Los textos admiten marcadores que se reemplazan según el tipo de fiesta del cliente (`textosParaFiesta`):
   * `{fiesta}` («tu casamiento»), `{Fiesta}` («Tu casamiento»), `{de_fiesta}` («de tu casamiento», «del
   * cumpleaños») y `{del_evento}` («del casamiento», para el ítem del pedido, que lee el equipo).
   */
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
    item: "Fotolibro {del_evento} — impresión química, tapa rígida y caja de madera",
    etiquetaPedido: "Fotolibro de la fiesta",
    titulo: "{Fiesta}, en un fotolibro para siempre",
    bajada:
      "Las fotos {de_fiesta} merecen salir del teléfono. Armamos con vos un fotolibro para tener en las manos, mirar en familia y guardar toda la vida.",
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
export function datosDelPedido(oferta: OfertaFotolibro, forma: FormaDePagoOferta, hoy: string, fiesta: TipoFiesta = "FIESTA") {
  const m = montosDeOferta(oferta);
  const textos = textosParaFiesta(oferta.textos, fiesta);
  const item = {
    id: "fotolibro",
    productId: null,
    nombre: textos.item,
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

// --- Tipo de fiesta -------------------------------------------------------------------------------

export type TipoFiesta = "QUINCE" | "CASAMIENTO" | "CUMPLEANOS" | "BAUTISMO" | "FIESTA";

type Formas = { fiesta: string; deFiesta: string; delEvento: string };

const FORMAS: Record<TipoFiesta, Formas> = {
  QUINCE: { fiesta: "tu fiesta de 15", deFiesta: "de tu fiesta de 15", delEvento: "de la fiesta de 15" },
  CASAMIENTO: { fiesta: "tu casamiento", deFiesta: "de tu casamiento", delEvento: "del casamiento" },
  CUMPLEANOS: { fiesta: "el cumpleaños", deFiesta: "del cumpleaños", delEvento: "del cumpleaños" },
  BAUTISMO: { fiesta: "el bautismo", deFiesta: "del bautismo", delEvento: "del bautismo" },
  FIESTA: { fiesta: "tu fiesta", deFiesta: "de tu fiesta", delEvento: "de la fiesta" },
};

const sinAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** El tipo de fiesta de un nombre de cobertura («Cobertura casamiento full»); null si no se reconoce. */
function tipoDeNombre(nombre: string): TipoFiesta | null {
  const n = sinAcentos(nombre);
  if (/(^|\D)15(\D|$)/.test(n)) return "QUINCE";
  if (n.includes("boda") || n.includes("casamiento")) return "CASAMIENTO";
  if (n.includes("cumple")) return "CUMPLEANOS";
  if (n.includes("bautismo")) return "BAUTISMO";
  return null;
}

/**
 * El tipo de fiesta del cliente según sus pedidos (del más nuevo al más viejo): el primero que se reconozca
 * entre los ítems no opcionales de pedidos no cancelados cuyo nombre empieza con «Cobertura» y no habla de
 * video. Sin ninguno, «FIESTA».
 */
export function tipoDeFiesta(pedidos: readonly { status: string; items: unknown }[]): TipoFiesta {
  for (const p of pedidos) {
    if (p.status === "CANCELADO" || !Array.isArray(p.items)) continue;
    for (const raw of p.items) {
      const i = raw as { nombre?: unknown; opcional?: unknown } | null;
      if (!i || typeof i.nombre !== "string" || i.opcional === true) continue;
      const n = sinAcentos(i.nombre.trim());
      if (!n.startsWith("cobertura") || n.includes("video")) continue;
      const t = tipoDeNombre(i.nombre);
      if (t) return t;
    }
  }
  return "FIESTA";
}

/** Los textos de la oferta con los marcadores reemplazados para ese tipo de fiesta. */
export function textosParaFiesta(textos: OfertaFotolibro["textos"], tipo: TipoFiesta): OfertaFotolibro["textos"] {
  const f = FORMAS[tipo];
  const poner = (t: string) =>
    t
      .replaceAll("{Fiesta}", f.fiesta.charAt(0).toUpperCase() + f.fiesta.slice(1))
      .replaceAll("{fiesta}", f.fiesta)
      .replaceAll("{de_fiesta}", f.deFiesta)
      .replaceAll("{del_evento}", f.delEvento);
  return {
    item: poner(textos.item),
    etiquetaPedido: poner(textos.etiquetaPedido),
    titulo: poner(textos.titulo),
    bajada: poner(textos.bajada),
    incluye: textos.incluye.map(poner),
  };
}
