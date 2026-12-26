import "server-only";
import { conversar, type DepsClaude } from "../claude";
import { parsearSaludo, pedidoDeSaludo, sistemaDeSaludos, type EntradaRedaccion } from "./prompt";

/**
 * La llamada a Claude del agente de Saludos (sin búsqueda web). Las pruebas inyectan su propio
 * `Redactar` o un cliente falso en `claude`. Nunca lanza.
 */

export type ResultadoSaludo = { ok: true; texto: string } | { ok: false; motivo: string };

export type Redactar = (entrada: EntradaRedaccion, hasta: number) => Promise<ResultadoSaludo>;

export function redactorDeClaude(deps: DepsClaude = {}): Redactar {
  return async (entrada, hasta) => {
    const r = await conversar({ sistema: sistemaDeSaludos(entrada.estudio), pedido: pedidoDeSaludo(entrada), conBusqueda: false, parsear: parsearSaludo, hasta, deps });
    return r.ok ? { ok: true, texto: r.valor } : { ok: false, motivo: r.motivo };
  };
}
