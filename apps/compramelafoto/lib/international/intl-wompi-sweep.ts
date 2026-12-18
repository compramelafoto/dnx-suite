/**
 * Revisión periódica de los pagos de Wompi (Colombia) que todavía pueden cambiar.
 *
 * Un pago por PSE puede tardar minutos y el comprador puede cerrar la pestaña antes de volver.
 * Además, bajo una misma referencia puede haber varias transacciones (tarjeta rechazada y después
 * PSE dentro del mismo widget). Por eso cada 5 minutos se consultan en Wompi, por REFERENCIA, todos
 * los intentos de menos de 48 h que no estén aprobados ni marcados como pago de más (PENDING,
 * DECLINED, VOIDED, ERROR y EXPIRED sin transacción), con la clave privada de la cuenta con la que
 * se abrió cada intento, y se confirman con `confirmWompiReference` (seguro ante la concurrencia con
 * la página de vuelta).
 *
 * - Los PENDING de más de 48 h pasan a EXPIRED sin consultar a Wompi.
 * - Un PENDING de más de 2 h para el que Wompi no tiene NINGUNA transacción pasa a EXPIRED (el
 *   comprador abandonó el widget); se sigue mirando hasta las 48 h por si paga más tarde.
 * - Si un intento da error o no coincide, igual se anota la consulta para que rote y no tape a otros.
 *
 * Nunca se loguean ni devuelven claves de Wompi.
 */
import type { IntlPaymentsEnvironment } from "./collection-secret";
import type { WompiConfirmResult } from "./intl-wompi-confirm";
import type { WompiTransaction } from "./wompi";

export const WOMPI_PENDING_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Un intento sin ninguna transacción después de este tiempo se da por abandonado. */
export const WOMPI_NO_TRANSACTION_MAX_AGE_MS = 2 * 60 * 60 * 1000;
/** Tope de intentos por corrida para que entre en el tiempo de la función del cron. */
export const WOMPI_SWEEP_BATCH = 200;
/** Estados que el cron vuelve a consultar (mismos que REOPENABLE_ATTEMPT_STATUSES de la confirmación). */
export const WOMPI_SWEEP_STATUSES = ["PENDING", "DECLINED", "VOIDED", "ERROR", "EXPIRED"] as const;

export type WompiSweepAttempt = {
  id: string;
  reference: string;
  collectionAccountId: string;
  status: string;
  createdAt: Date;
};
export type WompiSweepCreds = { env: IntlPaymentsEnvironment; privateKey: string };

export type WompiSweepDeps = {
  /** PENDING creados antes del corte → EXPIRED (condicional a que sigan PENDING). Devuelve cuántos. */
  expireOld: (cutoff: Date) => Promise<number>;
  /** Intentos en WOMPI_SWEEP_STATUSES creados después del corte, los menos revisados primero. */
  loadPending: (cutoff: Date, limit: number) => Promise<WompiSweepAttempt[]>;
  resolveCollector: (collectionAccountId: string) => Promise<WompiSweepCreds | null>;
  findTransactions: (reference: string, creds: WompiSweepCreds) => Promise<WompiTransaction[]>;
  /** Confirma el intento con TODAS las transacciones de su referencia. */
  confirm: (attemptId: string, txs: WompiTransaction[]) => Promise<WompiConfirmResult>;
  /** Anota que se revisó el intento (sin cambiar su estado). */
  markChecked: (attemptId: string) => Promise<void>;
  /** PENDING sin transacciones → EXPIRED (condicional a que siga PENDING). true si lo cambió. */
  expireWithoutTransactions: (attemptId: string) => Promise<boolean>;
};

export type WompiSweepResult = { checked: number; paid: number; expired: number; errors: number; stoppedEarly: boolean };

export type WompiSweepOptions = {
  /** Pasado este tiempo desde el inicio no se empiezan intentos nuevos (el resto queda para la próxima corrida). */
  budgetMs?: number;
  clock?: () => number;
};

export async function sweepPendingWompiAttempts(
  now: Date,
  deps?: WompiSweepDeps,
  options: WompiSweepOptions = {},
): Promise<WompiSweepResult> {
  const d = deps ?? (await defaultSweepDeps());
  const clock = options.clock ?? Date.now;
  const startedAt = clock();
  const cutoff = new Date(now.getTime() - WOMPI_PENDING_MAX_AGE_MS);
  const result: WompiSweepResult = { checked: 0, paid: 0, expired: 0, errors: 0, stoppedEarly: false };

  try {
    result.expired = await d.expireOld(cutoff);
  } catch (err) {
    result.errors += 1;
    console.error("[intl-wompi-sweep] no se pudieron vencer los intentos viejos", errMsg(err));
  }

  const pending = await d.loadPending(cutoff, WOMPI_SWEEP_BATCH);
  const collectors = new Map<string, WompiSweepCreds | null>();

  for (const attempt of pending) {
    if (options.budgetMs != null && clock() - startedAt >= options.budgetMs) {
      result.stoppedEarly = true;
      break;
    }
    result.checked += 1;
    try {
      let creds = collectors.get(attempt.collectionAccountId);
      if (creds === undefined) {
        creds = await d.resolveCollector(attempt.collectionAccountId);
        collectors.set(attempt.collectionAccountId, creds);
      }
      if (!creds) throw new Error("sin cuenta de Wompi para el intento");

      const txs = await d.findTransactions(attempt.reference, creds);
      if (txs.length === 0) {
        const abandoned =
          attempt.status === "PENDING" && now.getTime() - attempt.createdAt.getTime() > WOMPI_NO_TRANSACTION_MAX_AGE_MS;
        if (abandoned && (await d.expireWithoutTransactions(attempt.id))) {
          result.expired += 1;
        } else {
          await d.markChecked(attempt.id);
        }
        continue;
      }
      const r = await d.confirm(attempt.id, txs);
      if (r === "PAID") result.paid += 1;
      if (r === "MISMATCH") await d.markChecked(attempt.id);
    } catch (err) {
      result.errors += 1;
      console.error("[intl-wompi-sweep] falló la revisión de un intento", { attemptId: attempt.id, err: errMsg(err) });
      // Que rote: si no, un intento trabado quedaría primero en cada corrida.
      try {
        await d.markChecked(attempt.id);
      } catch (markErr) {
        console.error("[intl-wompi-sweep] no se pudo anotar la consulta", { attemptId: attempt.id, err: errMsg(markErr) });
      }
    }
  }
  return result;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function defaultSweepDeps(): Promise<WompiSweepDeps> {
  const [{ prisma }, { resolveWompiCollectorByAccountId }, { findWompiTransactionsByReference }, { confirmWompiReference }] =
    await Promise.all([
      import("@/lib/prisma"),
      import("./intl-collector-token"),
      import("./wompi"),
      import("./intl-wompi-confirm"),
    ]);
  return {
    expireOld: async (cutoff) => {
      const r = await prisma.clfWompiAttempt.updateMany({
        where: { status: "PENDING", createdAt: { lt: cutoff } },
        data: { status: "EXPIRED", checkedAt: new Date() },
      });
      return r.count;
    },
    loadPending: (cutoff, limit) =>
      prisma.clfWompiAttempt.findMany({
        where: { status: { in: [...WOMPI_SWEEP_STATUSES] }, createdAt: { gte: cutoff } },
        select: { id: true, reference: true, collectionAccountId: true, status: true, createdAt: true },
        orderBy: [{ checkedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
        take: limit,
      }),
    resolveCollector: async (accountId) => {
      const c = await resolveWompiCollectorByAccountId(accountId);
      return c ? { env: c.environment, privateKey: c.secret.privateKey } : null;
    },
    findTransactions: (reference, creds) => findWompiTransactionsByReference(reference, creds),
    confirm: (attemptId, txs) => confirmWompiReference(attemptId, txs),
    markChecked: async (attemptId) => {
      await prisma.clfWompiAttempt.updateMany({ where: { id: attemptId }, data: { checkedAt: new Date() } });
    },
    expireWithoutTransactions: async (attemptId) => {
      const r = await prisma.clfWompiAttempt.updateMany({
        where: { id: attemptId, status: "PENDING" },
        data: { status: "EXPIRED", checkedAt: new Date() },
      });
      return r.count === 1;
    },
  };
}
