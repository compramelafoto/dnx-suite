import "server-only";
import { conversar, type DepsClaude } from "../claude";
import { parsearCobranza, pedidoDeCobranza, sistemaDeCobranzas, type EntradaCobranza } from "./prompt";

/**
 * La llamada a Claude del agente de Cobranzas (sin búsqueda web). Las pruebas inyectan su propio
 * `RedactarCobranza` o un cliente falso en `claude`. Nunca lanza.
 */

export type RedactarCobranza = (e: EntradaCobranza, hasta: number) => Promise<{ ok: true; texto: string } | { ok: false; motivo: string }>;

export function redactorDeCobranzas(deps: DepsClaude = {}): RedactarCobranza {
  return async (entrada, hasta) => {
    const r = await conversar({ sistema: sistemaDeCobranzas(entrada.estudio), pedido: pedidoDeCobranza(entrada), conBusqueda: false, parsear: parsearCobranza, hasta, deps });
    return r.ok ? { ok: true, texto: r.valor } : { ok: false, motivo: r.motivo };
  };
}
