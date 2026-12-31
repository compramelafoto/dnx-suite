/**
 * Ritmo del borrado de caras en Amazon.
 *
 * Amazon rechaza por velocidad («Provisioned Rate exceeded») los pedidos con muchas caras
 * aunque sean pocos por segundo: el 2026-12-22 falló cada pedido de entre 190 y 1000 caras.
 * Ese tope no está documentado, así que se busca solo: ante un rechazo, la mitad de caras y
 * más espera; ante un pedido aceptado, un cuarto más.
 */
const INITIAL_BATCH = 50;
const MAX_BATCH = 1000;
const MIN_WAIT_MS = 500;
const MAX_WAIT_MS = 10_000;

/** Pausa entre pedidos aceptados: deja lugar al resto del sistema en el tope de 5 por segundo. */
export const PAUSE_BETWEEN_CALLS_MS = 300;

export function createFacePacer() {
  let batchSize = INITIAL_BATCH;
  let waitMs = MIN_WAIT_MS;
  return {
    get batchSize() {
      return batchSize;
    },
    onSuccess(): void {
      batchSize = Math.min(MAX_BATCH, batchSize + Math.ceil(batchSize / 4));
      waitMs = MIN_WAIT_MS;
    },
    /** Devuelve cuántos milisegundos esperar antes del próximo pedido. */
    onThrottle(): number {
      batchSize = Math.max(1, Math.floor(batchSize / 2));
      const wait = waitMs;
      waitMs = Math.min(MAX_WAIT_MS, waitMs * 2);
      return wait;
    },
  };
}

export function isRekognitionThrottle(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return name === "ProvisionedThroughputExceededException" || name === "ThrottlingException";
}
