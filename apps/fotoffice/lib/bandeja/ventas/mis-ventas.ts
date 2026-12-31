import { comisionDelPedido } from "@/lib/cuentas/venta-evento";

/**
 * «Mis ventas» de la Bandeja (spec 2026-12-21-bandeja-ventas-eventos-design.md §7). Módulo PURO: el
 * mes, la lectura de los SISTEMA y las cuentas del mes por persona. La lectura de la base está en
 * `mis-ventas-servidor.ts`.
 */

export type FilaVentas = {
  userId: number;
  nombre: string;
  /** Consultas que tomó de Disponibles en el mes. */
  tomadas: number;
  /** Consultas que volvieron solas a Disponibles porque no le escribió al cliente en 24 h. */
  liberadas: number;
  /** Pedidos (sin cancelar) cuyo primer cobro, la seña, entró en el mes. */
  senadas: number;
  /** Total de esos pedidos, en centavos. */
  vendidoMinor: number;
  /** Comisión de esos pedidos con el % de hoy (`comisionDelPedido`), en centavos. */
  comisionMinor: number;
};

/** Argentina no tiene horario de verano: siempre UTC−3. */
const DESFASE_ARGENTINA_HORAS = 3;
const MES_VALIDO = /^(\d{4})-(0[1-9]|1[0-2])$/;

const anioMes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit" });

function textoDelMes(anio: number, mes: number): string {
  return `${String(anio).padStart(4, "0")}-${String(mes).padStart(2, "0")}`;
}

/**
 * El mes pedido (`AAAA-MM`) como rango [desde, hasta) en hora argentina. Sin mes o con uno inventado,
 * el mes de hoy en Argentina.
 */
export function rangoDelMes(mes: string | undefined, ahora: Date): { mes: string; desde: Date; hasta: Date } {
  let m = MES_VALIDO.exec(mes ?? "");
  if (!m) m = MES_VALIDO.exec(anioMes.format(ahora))!;
  const anio = Number(m[1]);
  const numero = Number(m[2]);
  return {
    mes: textoDelMes(anio, numero),
    desde: new Date(Date.UTC(anio, numero - 1, 1, DESFASE_ARGENTINA_HORAS)),
    hasta: new Date(Date.UTC(anio, numero, 1, DESFASE_ARGENTINA_HORAS)),
  };
}

/** El mes `AAAA-MM` corrido `delta` meses. */
export function mesVecino(mes: string, delta: number): string {
  const m = MES_VALIDO.exec(mes);
  if (!m) return mes;
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
  return textoDelMes(Math.floor(total / 12), (total % 12) + 1);
}

/** Sufijo del SISTEMA de `alTomarDisponible` («<nombre> tomó la consulta»). */
export const SUFIJO_TOMA = " tomó la consulta";
/** Comienzo del SISTEMA de `alLiberarPorTiempo` («Volvió a Disponibles: <nombre> no le escribió en 24 h»). */
export const PREFIJO_LIBERACION = "Volvió a Disponibles:";

/**
 * Qué cuenta un SISTEMA para Mis ventas. A quién se le cuenta sale de su `autorUserId`, nunca del
 * nombre del texto. «… soltó la consulta» (soltar a mano) no cuenta como liberada.
 */
export function clasificarSistema(texto: string | null | undefined): "toma" | "liberacion" | null {
  if (!texto) return null;
  if (texto.endsWith(SUFIJO_TOMA)) return "toma";
  if (texto.startsWith(PREFIJO_LIBERACION)) return "liberacion";
  return null;
}

type Hecho = { userId: number; fecha: Date };

const dentro = (fecha: Date, desde: Date, hasta: Date) => fecha.getTime() >= desde.getTime() && fecha.getTime() < hasta.getTime();

/**
 * Las cifras del mes por persona. Aparece quien tuvo algo en el mes y quien venga en `incluir` (aunque
 * esté en cero). Ordenadas por nombre. Quien no está en `nombres` figura como «Otra persona».
 */
export function resumirVentas(entrada: {
  tomas: Hecho[];
  liberaciones: Hecho[];
  pedidos: { vendedorUserId: number; totalMinor: number; primerCobro: Date | null; cancelado: boolean }[];
  pct: number;
  desde: Date;
  hasta: Date;
  nombres: Map<number, string>;
  incluir?: readonly number[];
}): FilaVentas[] {
  const { desde, hasta } = entrada;
  const filas = new Map<number, FilaVentas>();
  const fila = (userId: number): FilaVentas => {
    let f = filas.get(userId);
    if (!f) {
      f = { userId, nombre: entrada.nombres.get(userId) ?? "Otra persona", tomadas: 0, liberadas: 0, senadas: 0, vendidoMinor: 0, comisionMinor: 0 };
      filas.set(userId, f);
    }
    return f;
  };
  for (const id of entrada.incluir ?? []) fila(id);
  for (const t of entrada.tomas) if (dentro(t.fecha, desde, hasta)) fila(t.userId).tomadas++;
  for (const l of entrada.liberaciones) if (dentro(l.fecha, desde, hasta)) fila(l.userId).liberadas++;
  for (const p of entrada.pedidos) {
    if (p.cancelado || p.primerCobro === null || !dentro(p.primerCobro, desde, hasta)) continue;
    const f = fila(p.vendedorUserId);
    f.senadas++;
    f.vendidoMinor += p.totalMinor;
    // El mismo cálculo que la cuenta corriente: el primer cobro ya está, sólo importa su fecha.
    f.comisionMinor += comisionDelPedido({ totalMinor: p.totalMinor, cobros: [{ montoMinor: 1, fecha: p.primerCobro }], cancelado: false }, entrada.pct)?.comisionMinor ?? 0;
  }
  return [...filas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }) || a.userId - b.userId);
}
