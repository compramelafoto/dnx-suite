/**
 * Revisión periódica de los pagos de Wompi (Colombia) que quedaron PENDING.
 *
 * Un pago por PSE puede tardar minutos y el comprador puede cerrar la pestaña antes de volver:
 * cada 5 minutos se consultan en Wompi todos los intentos PENDING de menos de 48 h (no sólo el
 * último de cada pedido), con la clave privada de la cuenta con la que se abrió cada intento, y
 * se confirman con `confirmWompiAttempt` (seguro ante la concurrencia con la página de vuelta).
 * Los PENDING de más de 48 h pasan a EXPIRED sin consultar a Wompi.
 *
 * Nunca se loguean ni devuelven claves de Wompi.
 */
import type { IntlPaymentsEnvironment } from "./collection-secret";
import type { WompiConfirmResult } from "./intl-wompi-confirm";
import type { WompiTransaction } from "./wompi";

export const WOMPI_PENDING_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Tope de intentos por corrida para que entre en el tiempo de la función del cron. */
export const WOMPI_SWEEP_BATCH = 200;

export type WompiSweepAttempt = { id: string; reference: string; collectionAccountId: string };
export type WompiSweepCreds = { env: IntlPaymentsEnvironment; privateKey: string };

export type WompiSweepDeps = {
  /** PENDING creados antes del corte → EXPIRED (condicional a que sigan PENDING). Devuelve cuántos. */
  expireOld: (cutoff: Date) => Promise<number>;
  /** PENDING creados después del corte, los menos revisados primero. */
  loadPending: (cutoff: Date, limit: number) => Promise<WompiSweepAttempt[]>;
  resolveCollector: (collectionAccountId: string) => Promise<WompiSweepCreds | null>;
  findTransactions: (reference: string, creds: WompiSweepCreds) => Promise<WompiTransaction[]>;
  confirm: (attemptId: string, tx: WompiTransaction) => Promise<WompiConfirmResult>;
  /** Anota que se revisó el intento (sin cambiar su estado). */
  markChecked: (attemptId: string) => Promise<void>;
};

export type WompiSweepResult = { checked: number; paid: number; expired: number; errors: number };

export async function sweepPendingWompiAttempts(now: Date, deps?: WompiSweepDeps): Promise<WompiSweepResult> {
  const d = deps ?? (await defaultSweepDeps());
  const cutoff = new Date(now.getTime() - WOMPI_PENDING_MAX_AGE_MS);
  const result: WompiSweepResult = { checked: 0, paid: 0, expired: 0, errors: 0 };

  try {
    result.expired = await d.expireOld(cutoff);
  } catch (err) {
    result.errors += 1;
    console.error("[intl-wompi-sweep] no se pudieron vencer los intentos viejos", errMsg(err));
  }

  const pending = await d.loadPending(cutoff, WOMPI_SWEEP_BATCH);
  const collectors = new Map<string, WompiSweepCreds | null>();

  for (const attempt of pending) {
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
        await d.markChecked(attempt.id);
        continue;
      }
      // La aprobada primero: si el comprador reintentó dentro del widget, se paga con esa.
      const ordered = [...txs].sort((a, b) => Number(b.status === "APPROVED") - Number(a.status === "APPROVED"));
      for (const tx of ordered) {
        if ((await d.confirm(attempt.id, tx)) === "PAID") result.paid += 1;
      }
    } catch (err) {
      result.errors += 1;
      console.error("[intl-wompi-sweep] falló la revisión de un intento", { attemptId: attempt.id, err: errMsg(err) });
    }
  }
  return result;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function defaultSweepDeps(): Promise<WompiSweepDeps> {
  const [{ prisma }, { resolveWompiCollectorByAccountId }, { findWompiTransactionsByReference }, { confirmWompiAttempt }] =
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
        where: { status: "PENDING", createdAt: { gte: cutoff } },
        select: { id: true, reference: true, collectionAccountId: true },
        orderBy: [{ checkedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
        take: limit,
      }),
    resolveCollector: async (accountId) => {
      const c = await resolveWompiCollectorByAccountId(accountId);
      return c ? { env: c.environment, privateKey: c.secret.privateKey } : null;
    },
    findTransactions: (reference, creds) => findWompiTransactionsByReference(reference, creds),
    confirm: (attemptId, tx) => confirmWompiAttempt(attemptId, tx),
    markChecked: async (attemptId) => {
      await prisma.clfWompiAttempt.updateMany({ where: { id: attemptId, status: "PENDING" }, data: { checkedAt: new Date() } });
    },
  };
}
