/**
 * Texto del aviso diario de pagos (Finanzas). Módulo PURO: lo arma `aviso-pagos.ts` y lo prueban
 * sus pruebas. Devuelve null cuando no hay que avisar nada.
 *
 * Sale si hoy vence algo o vence en los próximos días. Lo atrasado (último mes) sólo dispara el
 * aviso los lunes, para no repetir todos los días la misma lista.
 */
import { pesosPedido } from "@/lib/pedidos/pantalla";
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";
import type { PagoPendiente, PagosDelDia } from "./cronograma";
import { diaDeSemana } from "./fechas";
import { diaYMes } from "./por-evento";

export type TextoAvisoPagos = { asunto: string; lineas: string[] };

const MAX_LINEAS = 15;

function linea(p: PagoPendiente, conFecha: boolean, hoy: string): string {
  const quien = p.proveedor ? `${p.concepto} (${p.proveedor})` : p.concepto;
  const donde = p.evento ? ` · ${p.evento}` : "";
  const cuando = conFecha && p.fecha ? ` · ${diaYMes(p.fecha, hoy)}` : "";
  return `• ${quien}: ${pesosPedido(p.importe)}${donde}${cuando}`;
}

function bloque(titulo: string, pagos: PagoPendiente[], conFecha: boolean, hoy: string): string[] {
  if (pagos.length === 0) return [];
  const total = desdeCentavos(pagos.reduce((a, p) => a + aCentavos(p.importe), 0));
  const lineas = pagos.slice(0, MAX_LINEAS).map((p) => linea(p, conFecha, hoy));
  if (pagos.length > MAX_LINEAS) lineas.push(`• y ${pagos.length - MAX_LINEAS} más`);
  return [`${titulo} (${pesosPedido(total)}):`, ...lineas, ""];
}

export function textoAvisoPagos(
  d: PagosDelDia & { cobrosVencidos: number; organizacion: string },
  hoy: string,
): TextoAvisoPagos | null {
  const esLunes = diaDeSemana(hoy) === 0;
  if (d.hoy.length === 0 && d.proximos.length === 0 && !(esLunes && d.atrasados.length > 0)) return null;
  const lineas = [
    ...bloque("Vence hoy", d.hoy, false, hoy),
    ...bloque("Vence en los próximos días", d.proximos, true, hoy),
    ...bloque("Ya vencido, sin pagar", d.atrasados, true, hoy),
  ];
  if (aCentavos(d.cobrosVencidos) > 0) {
    lineas.push(`Además, tus clientes deben ${pesosPedido(d.cobrosVencidos)} en cuotas vencidas.`, "");
  }
  lineas.push("Cuando pagues, registralo en el pedido (Costos y pagos) para que salga de esta lista.");
  const n = d.hoy.length + d.proximos.length;
  const asunto =
    d.hoy.length > 0
      ? `Hoy vence${d.hoy.length === 1 ? "" : "n"} ${d.hoy.length} pago${d.hoy.length === 1 ? "" : "s"} · ${d.organizacion}`
      : n > 0
        ? `Pagos de los próximos días · ${d.organizacion}`
        : `Pagos atrasados · ${d.organizacion}`;
  return { asunto, lineas };
}
