/**
 * Resumen de arriba de la ficha del pedido: qué compró, para cuándo es, cuánto se cobró, cuánto
 * falta y cuál es el próximo paso (con el botón que corresponde). Módulo PURO: recibe lo que la
 * ficha ya leyó.
 */

import type { EstadoCuota, EstadoPedido } from "./constantes";
import { paraCuando, type ParaCuando, type TrabajosDelPedido } from "./que-falta";

/** La fecha del pedido es de entrega (mostrador, WhatsApp, tienda) o de un evento (sesión, boda…). */
export function esFechaDeEntrega(p: { eventLabel: string | null; presupuestoId: string | null }): boolean {
  const etiqueta = p.eventLabel?.trim().toLocaleLowerCase("es") ?? "";
  if (etiqueta === "entrega") return true;
  // Sin etiqueta y sin cotización: se cargó en el mostrador (la fecha es la de entrega).
  return etiqueta === "" && p.presupuestoId === null;
}

/** «Fotolibro 30x30», «20 × Copia 10x15», «Fotolibro y 2 más». */
export function queCompro(items: readonly { nombre: string; cantidad: number; opcional?: boolean | null }[]): string {
  const lista = items.filter((i) => !i.opcional && i.nombre.trim() !== "");
  if (lista.length === 0) return "Sin ítems cargados";
  const uno = (i: { nombre: string; cantidad: number }) => (i.cantidad > 1 ? `${i.cantidad} × ${i.nombre.trim()}` : i.nombre.trim());
  if (lista.length === 1) return uno(lista[0]!);
  if (lista.length === 2) return `${uno(lista[0]!)} y ${uno(lista[1]!)}`;
  return `${uno(lista[0]!)} y ${lista.length - 1} más`;
}

export type AccionPaso = "cobrar" | "completar" | "proyectos" | null;
export type TonoPaso = "peligro" | "alerta" | "trabajo" | "listo" | "neutro";
export type ProximoPaso = { texto: string; accion: AccionPaso; tono: TonoPaso };

export type CuotaResumen = { position: number; dueDate: string; saldo: number; estado: EstadoCuota };

function ddmm(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${d}/${m}`;
}

/**
 * El próximo paso con el pedido, en este orden: cobrar lo vencido, terminar los trabajos, cobrar lo
 * que falta, cerrar el pedido. `trabajos` null = no se pueden mirar los proyectos.
 */
export function proximoPaso(
  p: { estado: EstadoPedido; saldo: number; cuotas: readonly CuotaResumen[] },
  trabajos: TrabajosDelPedido | null,
  hoy: string,
): ProximoPaso {
  if (p.estado === "CANCELADO") return { texto: "El pedido está cancelado.", accion: null, tono: "neutro" };
  const total = p.cuotas.length;
  const conSaldo = p.cuotas
    .filter((c) => c.saldo > 0 && c.estado !== "PAGADA" && c.estado !== "CANCELADA")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.position - b.position);
  const cuota = (c: CuotaResumen) => (total > 1 ? `la cuota ${c.position} de ${total}` : "el pago");

  const vencida = conSaldo.find((c) => c.dueDate < hoy);
  if (vencida) return { texto: `Cobrar ${cuota(vencida)}: venció el ${ddmm(vencida.dueDate)}`, accion: "cobrar", tono: "peligro" };

  const abiertos = trabajos?.abiertos ?? [];
  if (p.estado !== "COMPLETADO" && abiertos.length > 0) {
    if (abiertos.every((a) => a.suspendido)) return { texto: "Los trabajos están suspendidos", accion: "proyectos", tono: "alerta" };
    const enCurso = abiertos.filter((a) => !a.suspendido);
    const texto =
      enCurso.length > 1 ? `Terminar ${enCurso.length} trabajos en producción` : enCurso[0]!.etapa ? `Trabajo en producción: ${enCurso[0]!.etapa}` : "Terminar el trabajo en producción";
    return { texto, accion: "proyectos", tono: "trabajo" };
  }

  const proxima = conSaldo[0];
  if (proxima) {
    const cuando = proxima.dueDate === hoy ? "vence hoy" : `vence el ${ddmm(proxima.dueDate)}`;
    return { texto: `Cobrar ${cuota(proxima)}: ${cuando}`, accion: "cobrar", tono: "alerta" };
  }
  if (p.saldo > 0) return { texto: "Cobrar el saldo", accion: "cobrar", tono: "alerta" };

  if (p.estado === "COMPLETADO") return { texto: "Pedido terminado y cobrado.", accion: null, tono: "listo" };
  // Todo cobrado y sin trabajos abiertos: listo para cerrar (si hubo trabajos o no se pueden mirar).
  if (trabajos === null || trabajos.cerrados > 0) return { texto: "Está todo cobrado y entregado: ya se puede cerrar", accion: "completar", tono: "listo" };
  return { texto: "Está todo cobrado. Si ya se entregó, se puede cerrar", accion: "completar", tono: "listo" };
}

export type ResumenPedido = {
  queCompro: string;
  /** «Fecha de entrega» o «Fecha del evento». */
  etiquetaFecha: string;
  cuando: ParaCuando;
  total: number;
  cobrado: number;
  falta: number;
  vencido: number;
  paso: ProximoPaso;
};

export function resumenDelPedido(
  p: {
    estado: EstadoPedido;
    eventDate: string | null;
    eventLabel: string | null;
    presupuestoId: string | null;
    items: readonly { nombre: string; cantidad: number; opcional?: boolean | null }[];
    total: number;
    cobrado: number;
    saldo: number;
    vencido: number;
    cuotas: readonly CuotaResumen[];
  },
  trabajos: TrabajosDelPedido | null,
  hoy: string,
): ResumenPedido {
  const entrega = esFechaDeEntrega(p);
  // En la de entrega la etiqueta «Entrega» ya está en el título: abajo no hace falta repetirla.
  const cuando = paraCuando(p.eventDate, entrega ? null : p.eventLabel, p.estado, hoy);
  return {
    queCompro: queCompro(p.items),
    etiquetaFecha: entrega ? "Fecha de entrega" : "Fecha del evento",
    cuando,
    total: p.total,
    cobrado: p.cobrado,
    falta: p.estado === "CANCELADO" ? 0 : Math.max(0, p.saldo),
    vencido: p.estado === "CANCELADO" ? 0 : p.vencido,
    paso: proximoPaso(p, trabajos, hoy),
  };
}
