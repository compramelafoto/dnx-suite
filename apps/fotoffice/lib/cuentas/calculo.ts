/**
 * Cuentas corrientes del equipo. Módulo PURO, todo en centavos enteros.
 *
 * Cada movimiento tiene dos importes a favor de la persona:
 * - `aPagarMinor`: lo que hay que entregarle (el saldo a pagar es la suma);
 * - `deudaMinor`: la deuda pactada (positivo: el estudio le debe; negativo: ella le debe al estudio).
 *
 * Reparto del punto de recepción (spec 2026-12-11-equipo-cuentas-corrientes-design.md): la persona gana
 * su % de las grabaciones; mientras el estudio le debe, también la parte del estudio va para ella hasta
 * saldar; mientras ella le debe al estudio, su parte se retiene hasta saldar.
 */

export type Efecto = { aPagarMinor: number; deudaMinor: number };

export function porcentajeDe(baseMinor: number, porcentaje: number): number {
  return Math.round((baseMinor * porcentaje) / 100);
}

/** El efecto de un trabajo del punto en la cuenta, según la deuda que había antes. */
export function efectoDelReparto(baseMinor: number, porcentaje: number, deudaAntesMinor: number): Efecto & { parteMinor: number } {
  const parteMinor = porcentajeDe(baseMinor, porcentaje);
  const restoMinor = baseMinor - parteMinor;
  if (deudaAntesMinor > 0) {
    const extra = Math.min(restoMinor, deudaAntesMinor);
    return { parteMinor, aPagarMinor: parteMinor + extra, deudaMinor: -extra };
  }
  if (deudaAntesMinor < 0) {
    const retenido = Math.min(parteMinor, -deudaAntesMinor);
    return { parteMinor, aPagarMinor: parteMinor - retenido, deudaMinor: retenido };
  }
  return { parteMinor, aPagarMinor: parteMinor, deudaMinor: 0 };
}

/**
 * El efecto de un pago del estudio: primero cubre el saldo a pagar; lo que sobra baja la deuda pactada;
 * si también la supera, el resto queda adelantado (saldo a pagar negativo).
 */
export function efectoDelPago(montoMinor: number, antes: Efecto): Efecto {
  const sobraMinor = Math.max(0, montoMinor - Math.max(0, antes.aPagarMinor));
  const aDeudaMinor = Math.min(sobraMinor, Math.max(0, antes.deudaMinor));
  return { aPagarMinor: aDeudaMinor - montoMinor, deudaMinor: aDeudaMinor === 0 ? 0 : -aDeudaMinor };
}

export function saldos(movs: readonly Efecto[]): { aPagarMinor: number; deudaMinor: number } {
  let aPagarMinor = 0;
  let deudaMinor = 0;
  for (const m of movs) {
    aPagarMinor += m.aPagarMinor;
    deudaMinor += m.deudaMinor;
  }
  return { aPagarMinor, deudaMinor };
}

// --- Renglones del pedido -------------------------------------------------------------------------

export type ItemCrudo = {
  id?: unknown;
  productId?: unknown;
  nombre?: unknown;
  cantidad?: unknown;
  precioUnitario?: unknown;
  descuento?: unknown;
  opcional?: unknown;
  origen?: unknown;
};

const PREFIJO_CARGO = "cargo-";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** Neto de un renglón en centavos: bruto menos su descuento (% o monto), nunca negativo. */
export function netoDelRenglon(i: ItemCrudo): number {
  const bruto = Math.round(num(i.cantidad) * num(i.precioUnitario) * 100);
  const d = i.descuento as { tipo?: unknown; valor?: unknown } | null | undefined;
  let desc = 0;
  if (d && typeof d === "object") {
    if (d.tipo === "PORCENTAJE") desc = Math.round((bruto * num(d.valor)) / 100);
    else if (d.tipo === "MONTO") desc = Math.round(num(d.valor) * 100);
  }
  return Math.max(0, bruto - Math.min(desc, bruto));
}

export type RenglonReparto = { nombre: string; cantidad: number; netoMinor: number };

/**
 * Los renglones que cuentan para el reparto (productos elegidos, sin cargos ni opcionales) y la base.
 * Si el total del pedido quedó por debajo de la suma de sus renglones (un descuento global), la base
 * baja en la misma proporción: el reparto es sobre lo que se cobró.
 */
export function baseDelReparto(
  items: unknown,
  productos: ReadonlySet<string>,
  totalPedidoMinor: number,
): { renglones: RenglonReparto[]; baseMinor: number } {
  if (!Array.isArray(items)) return { renglones: [], baseMinor: 0 };
  const lista = items as ItemCrudo[];
  const cuentan = (i: ItemCrudo) => i && i.opcional !== true;
  const sumaTodos = lista.filter(cuentan).reduce((s, i) => s + netoDelRenglon(i), 0);
  const renglones: RenglonReparto[] = [];
  for (const i of lista) {
    if (!cuentan(i)) continue;
    if (typeof i.id === "string" && i.id.startsWith(PREFIJO_CARGO)) continue;
    if (typeof i.origen === "string" && i.origen) continue;
    const delCatalogo = typeof i.productId === "string" && productos.has(i.productId);
    const aMano = (i.productId === null || i.productId === undefined) && typeof i.nombre === "string" && /digitaliz/i.test(i.nombre);
    if (!delCatalogo && !aMano) continue;
    const netoMinor = netoDelRenglon(i);
    if (netoMinor <= 0) continue;
    renglones.push({ nombre: typeof i.nombre === "string" ? i.nombre : "Grabación", cantidad: num(i.cantidad), netoMinor });
  }
  let baseMinor = renglones.reduce((s, r) => s + r.netoMinor, 0);
  if (sumaTodos > 0 && totalPedidoMinor < sumaTodos) baseMinor = Math.round((baseMinor * totalPedidoMinor) / sumaTodos);
  return { renglones, baseMinor };
}

// --- Conciliación: lo que debería estar anotado contra lo anotado ---------------------------------

/** Algo que corresponde anotar, identificado por su origen. */
export type Esperado = {
  origenRef: string;
  fecha: Date;
  tipo: "REPARTO_PUNTO" | "COMISION";
  descripcion: string;
  /** Para comisiones: el importe fijo. Para repartos: la base y el %; el efecto se calcula al anotar. */
  comisionMinor?: number;
  reparto?: { baseMinor: number; porcentaje: number };
};

/**
 * Lo anotado de un origen: la suma de sus movimientos y la huella si el último es un ANOTAR (vigente);
 * null si el último es una corrección (no hay nada vigente).
 */
export type Anotado = { origenRef: string; aPagarMinor: number; deudaMinor: number; huella: string | null };

export type Paso =
  | { accion: "ANOTAR"; esperado: Esperado; efecto: Efecto; huella: string; deudaAntesMinor: number }
  | { accion: "CORREGIR"; origenRef: string; efecto: Efecto; motivo: string };

/** Constancia de qué se anotó (base y %, o importe). */
export function huellaDe(e: Esperado): string {
  return e.tipo === "COMISION" ? `C${e.comisionMinor ?? 0}` : `R${e.reparto?.baseMinor ?? 0}@${e.reparto?.porcentaje ?? 0}`;
}

/**
 * Los pasos para dejar la cuenta al día, en orden.
 *
 * - `candidatos`: lo que hoy corresponde anotar según las reglas vigentes.
 * - `siguenValidos`: los orígenes ya anotados cuyo pedido o venta sigue cobrado y sin anular. Lo anotado
 *   NO se recalcula si cambian las reglas (otro %, otra persona, productos, regla apagada): lo que ya se
 *   ganó queda. Solo se corrige lo que dejó de existir (pedido anulado, cobro anulado, venta anulada).
 * - `anotados`: neto por origen; vigente si su último movimiento es un ANOTAR (huella no nula).
 *
 * Primero se corrige lo que sobra (devolviendo su efecto en la deuda); después se anota lo que falta,
 * por fecha, arrastrando la deuda.
 */
export function planDeSincronizacion(
  candidatos: readonly Esperado[],
  siguenValidos: ReadonlySet<string>,
  anotados: readonly Anotado[],
  deudaActualMinor: number,
): Paso[] {
  const vigentes = new Map(anotados.filter((a) => a.huella !== null).map((a) => [a.origenRef, a]));
  const pasos: Paso[] = [];
  let deuda = deudaActualMinor;

  for (const a of vigentes.values()) {
    if (siguenValidos.has(a.origenRef)) continue;
    pasos.push({
      accion: "CORREGIR",
      origenRef: a.origenRef,
      efecto: { aPagarMinor: -a.aPagarMinor, deudaMinor: -a.deudaMinor },
      motivo: "el pedido o la venta se anuló o volvió a tener saldo",
    });
    deuda -= a.deudaMinor;
  }

  const faltan = candidatos
    .filter((e) => !(vigentes.has(e.origenRef) && siguenValidos.has(e.origenRef)))
    .sort((x, y) => x.fecha.getTime() - y.fecha.getTime() || x.origenRef.localeCompare(y.origenRef));
  for (const e of faltan) {
    const efecto: Efecto =
      e.tipo === "COMISION"
        ? { aPagarMinor: e.comisionMinor ?? 0, deudaMinor: 0 }
        : (({ aPagarMinor, deudaMinor }) => ({ aPagarMinor, deudaMinor }))(efectoDelReparto(e.reparto!.baseMinor, e.reparto!.porcentaje, deuda));
    pasos.push({ accion: "ANOTAR", esperado: e, efecto, huella: huellaDe(e), deudaAntesMinor: deuda });
    deuda += efecto.deudaMinor;
  }
  return pasos;
}
