import "server-only";
import { conversar, type DepsClaude } from "../claude";
import { parsearSeguimiento, pedidoDeSeguimiento, sistemaDeSeguimiento, type EntradaSeguimiento } from "./prompt";

/**
 * La llamada a Claude del agente «Seguimiento de consultas» (sin búsqueda web). Las pruebas inyectan su
 * propio `RedactarSeguimiento` o un cliente falso en `claude`. Nunca lanza.
 */

export type RedactarSeguimiento = (e: EntradaSeguimiento, hasta: number) => Promise<{ ok: true; texto: string } | { ok: false; motivo: string }>;

export function redactorDeSeguimiento(deps: DepsClaude = {}): RedactarSeguimiento {
  return async (entrada, hasta) => {
    const r = await conversar({ sistema: sistemaDeSeguimiento(entrada.estudio), pedido: pedidoDeSeguimiento(entrada), conBusqueda: false, parsear: parsearSeguimiento, hasta, deps });
    return r.ok ? { ok: true, texto: r.valor } : { ok: false, motivo: r.motivo };
  };
}
