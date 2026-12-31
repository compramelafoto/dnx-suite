/**
 * Embudo de "Pedidos escolares": en qué paso de la línea de producción está cada pedido, desde
 * que la familia paga hasta que se le entrega.
 *
 * Es puro (sin base ni red): lo usa la pantalla del fotógrafo para los contadores, los filtros y
 * la acción principal de cada paso. Mezcla dos fuentes:
 *
 * - Tienda escolar (`PreCompraOrder` + sus ítems y diseños).
 * - Packs cobrados por fuera (`Order` PREVENTA_PACK importado del Excel, y sus pruebas DEMO): el
 *   diseño del canje es un `DesignProject` del pedido de canje.
 *
 * Un pedido con varias piezas (dos libritos, dos ítems) queda en el paso de la pieza MÁS
 * ATRASADA: el pedido no está listo hasta que lo está todo.
 */

export const PASOS_EMBUDO = [
  "POR_CANJEAR",
  "REVISAR_DISENO",
  "CAMBIOS_PEDIDOS",
  "PARA_IMPRIMIR",
  "EN_IMPRENTA",
  "PARA_ENTREGAR",
  "LISTO_PARA_RETIRAR",
  "ENTREGADO",
] as const;

export type PasoEmbudo = (typeof PASOS_EMBUDO)[number];

/** Pedidos de la tienda escolar que todavía no entran (o ya salieron) de la línea. */
export type FueraDelEmbudo = "PAGO_PENDIENTE" | "CANCELADO";

export type UbicacionEnEmbudo = PasoEmbudo | FueraDelEmbudo;

export const INFO_PASOS: Record<PasoEmbudo, { numero: number; titulo: string; ayuda: string }> = {
  POR_CANJEAR: {
    numero: 1,
    titulo: "Por canjear",
    ayuda: "Pagaron y falta elegir las fotos: la familia o vos, según la preventa.",
  },
  REVISAR_DISENO: {
    numero: 2,
    titulo: "Revisar diseño",
    ayuda: "La familia ya eligió: el librito está armado y espera que lo mires.",
  },
  CAMBIOS_PEDIDOS: {
    numero: 3,
    titulo: "Cambios pedidos",
    ayuda: "Le pediste algo a la familia y estás esperando su respuesta.",
  },
  PARA_IMPRIMIR: {
    numero: 4,
    titulo: "Para imprimir",
    ayuda: "Aprobado: falta mandarlo a imprimir.",
  },
  EN_IMPRENTA: {
    numero: 5,
    titulo: "En el laboratorio",
    ayuda: "Se lo mandaste al laboratorio: se está imprimiendo.",
  },
  PARA_ENTREGAR: {
    numero: 6,
    titulo: "Listos para entregar",
    ayuda: "Impreso y en tus manos: falta avisarle a la familia o dárselo.",
  },
  LISTO_PARA_RETIRAR: {
    numero: 7,
    titulo: "Listo para retirar",
    ayuda: "Ya le avisaste a la familia cuándo y dónde retirarlo: falta que lo retire.",
  },
  ENTREGADO: {
    numero: 8,
    titulo: "Entregado",
    ayuda: "La familia ya lo recibió (o era sólo digital).",
  },
};

export const INFO_FUERA: Record<FueraDelEmbudo, string> = {
  PAGO_PENDIENTE: "Pago pendiente",
  CANCELADO: "Cancelado",
};

export function esPasoEmbudo(v: unknown): v is PasoEmbudo {
  return typeof v === "string" && (PASOS_EMBUDO as readonly string[]).includes(v);
}

function indice(p: PasoEmbudo): number {
  return PASOS_EMBUDO.indexOf(p);
}

/** El paso más atrasado de una lista (la lista no puede estar vacía). */
export function pasoMasAtrasado(pasos: PasoEmbudo[]): PasoEmbudo {
  return pasos.reduce((a, b) => (indice(b) < indice(a) ? b : a));
}

/**
 * Paso según el estado del diseño (`DesignProject.status`). `null` si el estado no dice nada
 * (no debería pasar; quien llama decide).
 */
export function pasoDeEstadoDiseno(status: string | null | undefined): PasoEmbudo | null {
  switch (status) {
    case "PENDING_PHOTOGRAPHER_APPROVAL":
      return "REVISAR_DISENO";
    case "NEEDS_ADJUSTMENT":
      return "CAMBIOS_PEDIDOS";
    // Aprobado sin archivo (se reintenta) o aprobado con archivo: en los dos casos lo que sigue
    // es imprimir.
    case "APPROVED_FOR_EXPORT":
    case "EXPORTED":
      return "PARA_IMPRIMIR";
    default:
      return null;
  }
}

/**
 * Un diseño tal como lo ve el embudo. Las fechas de imprenta y entrega llegan con los lotes de
 * impresión (tanda 2): hoy no existen en la base y vienen `undefined`, pero la cuenta ya las
 * contempla para que sólo haya que pasarlas desde la API.
 */
export type DisenoParaEmbudo = {
  status: string | null | undefined;
  sentToPrintAt?: Date | string | null;
  printedAt?: Date | string | null;
  deliveredAt?: Date | string | null;
};

/**
 * Paso de un diseño. Sólo un diseño aprobado avanza por imprenta y entrega: si se tocó después
 * de aprobarlo vuelve a revisión y las fechas viejas no cuentan.
 */
export function pasoDeDiseno(d: DisenoParaEmbudo): PasoEmbudo | null {
  const paso = pasoDeEstadoDiseno(d.status);
  if (paso !== "PARA_IMPRIMIR") return paso;
  if (d.deliveredAt) return "ENTREGADO";
  if (d.printedAt) return "PARA_ENTREGAR";
  if (d.sentToPrintAt) return "EN_IMPRENTA";
  return "PARA_IMPRIMIR";
}

export type ItemTiendaEscolar = {
  /** `PreCompraOrderItem.status`. */
  status: string;
  /** El diseño del ítem, si tiene. */
  diseno: DisenoParaEmbudo | null;
};

/**
 * Paso de un ítem de la tienda escolar.
 *
 * Orden de lectura: primero la cadena física (imprenta → escuela → entregado), que es lo último
 * que pasa; después el diseño; por último el estado del ítem para los que no tienen diseño.
 *
 * `EXPORTED` en el ítem lo pone la aprobación del diseño ("el archivo está listo"), no la
 * imprenta: por eso es "Para imprimir", y "Iniciar impresión" lo pasa a `PHYSICAL_IN_PROGRESS`.
 */
export function pasoDeItemTienda(item: ItemTiendaEscolar): PasoEmbudo {
  if (item.status === "DELIVERED") return "ENTREGADO";
  if (item.status === "AT_SCHOOL") return "PARA_ENTREGAR";
  if (item.status === "PHYSICAL_IN_PROGRESS") return "EN_IMPRENTA";

  const porDiseno = item.diseno ? pasoDeDiseno(item.diseno) : null;
  if (porDiseno) return porDiseno;

  switch (item.status) {
    case "EXPORTED":
    case "APPROVED":
      return "PARA_IMPRIMIR";
    case "NEEDS_CHANGES":
      return "CAMBIOS_PEDIDOS";
    // La familia ya eligió: falta (generar y) revisar el diseño.
    case "READY_TO_DESIGN":
    case "DESIGN_SUBMITTED":
      return "REVISAR_DISENO";
    // WAITING_SELFIE, WAITING_UPLOAD, APPROVED_BY_MATCH, WAITING_SELECTION: la familia todavía
    // no terminó de elegir.
    default:
      return "POR_CANJEAR";
  }
}

export type PedidoParaEmbudo =
  | {
      kind: "TIENDA_ESCOLAR";
      /** `PreCompraOrder.status`: CREATED, PAID_HELD, CANCELED. */
      orderStatus: string;
      items: ItemTiendaEscolar[];
      /**
       * El canje del pack, si ya se hizo (lo eligió la familia o el fotógrafo). Un canje sin
       * librito deja el ítem en `APPROVED_BY_MATCH`, que solo no dice si ya se eligió: con esto
       * el pedido sale de «Por canjear» y sigue como cualquier canje (copias o librito).
       */
      canje?: CanjeParaEmbudo | null;
    }
  | {
      kind: "PACK_EXTERNO";
      /** Ya tiene pedido de canje (la familia eligió sus fotos). */
      canjeado: boolean;
      /** Los diseños del canje (uno por librito). */
      disenos: DisenoParaEmbudo[];
      /** El canje incluye copias impresas o cuadros (no sólo digitales). */
      tieneCopiasFisicas: boolean;
      /**
       * Avance de imprenta de las copias cuando el canje NO tiene librito (`SchoolCopiesPrintJob`).
       * Con librito, las copias viajan con él y esto no se mira.
       */
      copias?: AvanceDeCopias | null;
    };

/** Lo que importa de un pedido de canje para ubicarlo: sus libritos y sus copias. */
export type CanjeParaEmbudo = {
  disenos: DisenoParaEmbudo[];
  tieneCopiasFisicas: boolean;
  copias?: AvanceDeCopias | null;
};

/** Fechas de imprenta y entrega de un canje de sólo copias. */
export type AvanceDeCopias = {
  sentToPrintAt?: Date | string | null;
  printedAt?: Date | string | null;
  deliveredAt?: Date | string | null;
};

/** Paso de un canje de sólo copias impresas: arranca «Para imprimir» y avanza con sus fechas. */
export function pasoDeCopias(c: AvanceDeCopias | null | undefined): PasoEmbudo {
  if (c?.deliveredAt) return "ENTREGADO";
  if (c?.printedAt) return "PARA_ENTREGAR";
  if (c?.sentToPrintAt) return "EN_IMPRENTA";
  return "PARA_IMPRIMIR";
}

/**
 * Dónde está un pedido en la línea.
 *
 * Pack cobrado por fuera, canjeado y SIN diseño (pack sin librito): si lleva copias impresas
 * arranca "Para imprimir" y avanza con las fechas de sus copias (`pasoDeCopias`); si es sólo
 * digital ya está "Entregado", porque la familia lo descarga al canjear y no hay nada más que hacer. "En imprenta", "Para entregar" y "Entregado" con librito
 * salen de las fechas del diseño (`sentToPrintAt`, `printedAt`, `deliveredAt`), que llegan con
 * los lotes de impresión (tanda 2).
 */
export function ubicarPedido(p: PedidoParaEmbudo): UbicacionEnEmbudo {
  if (p.kind === "PACK_EXTERNO") {
    if (!p.canjeado) return "POR_CANJEAR";
    if (p.disenos.length === 0) return p.tieneCopiasFisicas ? pasoDeCopias(p.copias) : "ENTREGADO";
    // Un diseño en un estado desconocido se trata como "para revisar": mejor mirarlo de más.
    return pasoMasAtrasado(p.disenos.map((d) => pasoDeDiseno(d) ?? "REVISAR_DISENO"));
  }

  if (p.orderStatus === "CANCELED") return "CANCELADO";
  if (p.orderStatus !== "PAID_HELD") return "PAGO_PENDIENTE";
  const porItems = p.items.length === 0 ? "POR_CANJEAR" : pasoMasAtrasado(p.items.map(pasoDeItemTienda));
  // Ya canjeado pero el ítem no avanzó (canje sin librito): sigue como un canje cualquiera.
  if (porItems === "POR_CANJEAR" && p.canje) return ubicarPedido({ kind: "PACK_EXTERNO", canjeado: true, ...p.canje });
  return porItems;
}

/**
 * «Listo para retirar» no sale de las piezas sino del aviso: un pedido «Para entregar» al que el
 * fotógrafo ya le mandó el aviso de retiro (`SchoolPickupNotice`). Cualquier otro paso queda igual
 * (si se volvió a imprenta o ya se entregó, el aviso viejo no cuenta).
 */
export function conAvisoDeRetiro(paso: UbicacionEnEmbudo, avisado: boolean): UbicacionEnEmbudo {
  return paso === "PARA_ENTREGAR" && avisado ? "LISTO_PARA_RETIRAR" : paso;
}

/** Cuántos pedidos hay en cada paso (y fuera de la línea). */
export function contarPorPaso(ubicaciones: UbicacionEnEmbudo[]): Record<UbicacionEnEmbudo, number> {
  const base = Object.fromEntries(
    [...PASOS_EMBUDO, "PAGO_PENDIENTE", "CANCELADO"].map((k) => [k, 0]),
  ) as Record<UbicacionEnEmbudo, number>;
  for (const u of ubicaciones) base[u] += 1;
  return base;
}

/**
 * Los diseños para revisar "de corrido", en el orden de la lista y sin repetir. Sólo los que
 * esperan revisión: un pedido con dos libritos puede tener uno aprobado y otro pendiente.
 */
export function disenosParaRevisar(
  filas: Array<{ disenos: Array<{ id: number | null; status: string | null }> }>,
): number[] {
  const vistos = new Set<number>();
  const ids: number[] = [];
  for (const f of filas) {
    for (const d of f.disenos) {
      if (d.id == null || d.status !== "PENDING_PHOTOGRAPHER_APPROVAL" || vistos.has(d.id)) continue;
      vistos.add(d.id);
      ids.push(d.id);
    }
  }
  return ids;
}

/**
 * Los packs de preventa que todavía no se canjearon, agrupados por álbum, para el aviso "ya están
 * las fotos" (o reenviar el link) de la lista que se ve: los marcados o los del curso filtrado.
 *
 * Van tanto los pagados en la web como los cobrados por fuera. En los de la web el `id` de la fila
 * es la pre-compra, no el pack: el pack viaja en `packOrderIds`. Las pruebas DEMO no van: nunca
 * reciben correos.
 */
export function packsPendientesPorAlbum(
  filas: Array<{
    id: number;
    kind?: string;
    isDemo?: boolean;
    redemptionOrderId?: number | null;
    packOrderIds?: number[];
    album: { id: number } | null;
    eligeQuien?: ResponsablePorCanjear | null;
  }>,
): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const f of filas) {
    if (f.isDemo || !f.album || f.redemptionOrderId != null) continue;
    // Los packs que elige el fotógrafo no reciben el aviso «ya podés elegir».
    if (f.eligeQuien === "FOTOGRAFO") continue;
    const packs = f.packOrderIds ?? (f.kind === "PACK_EXTERNO" ? [f.id] : []);
    if (packs.length === 0) continue;
    out.set(f.album.id, [...new Set([...(out.get(f.album.id) ?? []), ...packs])]);
  }
  return out;
}

/** Quién tiene que elegir las fotos de un pedido «Por canjear» (ver `quien-elige-las-fotos.ts`). */
export type ResponsablePorCanjear = "FAMILIA" | "FOTOGRAFO";

/**
 * Los pedidos «Por canjear», separados entre los que esperan a la familia y los que le tocan al
 * fotógrafo. Sin dato de quién elige, esperan a la familia (como siempre).
 */
export function separarPorCanjear<T extends { paso: string; eligeQuien?: ResponsablePorCanjear | null }>(
  filas: T[],
): { familia: T[]; fotografo: T[] } {
  const familia: T[] = [];
  const fotografo: T[] = [];
  for (const f of filas) {
    if (f.paso !== "POR_CANJEAR") continue;
    (f.eligeQuien === "FOTOGRAFO" ? fotografo : familia).push(f);
  }
  return { familia, fotografo };
}

/**
 * Los pedidos que van en «Mandar al laboratorio»: los marcados o, sin marcar nada, todos los de la
 * lista menos los de prueba. Uno de prueba sólo se manda si se lo marca a mano.
 */
export function pedidosParaMandar<T extends { isDemo?: boolean }>(elegidas: T[], filas: T[]): T[] {
  return elegidas.length ? elegidas : filas.filter((f) => !f.isDemo);
}

/** Texto del curso como se muestra ("5° A"). */
export function textoCurso(curso: { name: string; division: string | null } | null | undefined): string | null {
  if (!curso?.name?.trim()) return null;
  return `${curso.name.trim()}${curso.division?.trim() ? ` ${curso.division.trim()}` : ""}`;
}
