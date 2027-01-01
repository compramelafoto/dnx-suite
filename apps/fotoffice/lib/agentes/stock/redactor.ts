import "server-only";
import { conversar, type DepsClaude } from "../claude";
import { parsearCompraParaClaude, promptDeCompra, type DemandaSinCargar, type OpcionesCompra, type RenglonParaRedactar, type TextosCompra } from "./prompt";

/**
 * La llamada a Claude del agente STOCK para el porqué de la propuesta de compra (sin búsqueda
 * web). Las pruebas inyectan su propio `RedactarCompra` o un cliente falso en `claude`. Nunca lanza.
 */

export type EntradaCompra = {
  renglones: RenglonParaRedactar[];
  faltantesSemana: string[];
  eventos: string[];
  demanda: DemandaSinCargar[];
  opciones: OpcionesCompra;
};

export type RedactarCompra = (e: EntradaCompra, hasta: number) => Promise<{ ok: true; textos: TextosCompra } | { ok: false; motivo: string }>;

export function redactorDeCompras(deps: DepsClaude = {}): RedactarCompra {
  return async (e, hasta) => {
    try {
      const { sistema, pedido } = promptDeCompra(e.renglones, e.faltantesSemana, e.eventos, e.demanda, e.opciones);
      const parsear = parsearCompraParaClaude(e.renglones.map((r) => r.productId));
      const r = await conversar({ sistema, pedido, conBusqueda: false, parsear, hasta, deps });
      return r.ok ? { ok: true, textos: r.valor } : { ok: false, motivo: r.motivo };
    } catch {
      return { ok: false, motivo: "falló la redacción del porqué" };
    }
  };
}
