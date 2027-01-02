import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sweepPendingWompiAttempts,
  WOMPI_NO_TRANSACTION_MAX_AGE_MS,
  WOMPI_PENDING_MAX_AGE_MS,
  WOMPI_SWEEP_STATUSES,
  type WompiSweepDeps,
} from "./intl-wompi-sweep";
import type { WompiTransaction } from "./wompi";
import type { WompiConfirmResult } from "./intl-wompi-confirm";

const NOW = new Date("2026-12-17T12:00:00.000Z");

const MIN = 60 * 1000;

function attempt(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    reference: `clf-${id}-1`,
    collectionAccountId: "acc1",
    status: "PENDING",
    createdAt: new Date(NOW.getTime() - 10 * MIN),
    ...over,
  };
}

function tx(reference: string, status: WompiTransaction["status"], id = `t-${reference}-${status}`): WompiTransaction {
  return { id, reference, status, amountInCents: 100, currency: "COP" };
}

function makeDeps(all: Partial<WompiSweepDeps> & { pending?: ReturnType<typeof attempt>[] } = {}) {
  const { pending = [], ...over } = all;
  const calls = {
    find: [] as string[],
    confirm: [] as Array<{ attemptId: string; txIds: string[] }>,
    expiredNoTx: [] as string[],
    checked: [] as string[],
    resolved: [] as string[],
    cutoff: null as Date | null,
    limit: null as number | null,
  };
  const deps: WompiSweepDeps = {
    expireOld: async (cutoff) => {
      calls.cutoff = cutoff;
      return 0;
    },
    loadPending: async (cutoff, limit) => {
      calls.limit = limit;
      return pending;
    },
    resolveCollector: async (accountId) => {
      calls.resolved.push(accountId);
      return { env: "SANDBOX", privateKey: "prv_test_x" };
    },
    findTransactions: async (reference) => {
      calls.find.push(reference);
      return [];
    },
    confirm: async (attemptId, txs) => {
      calls.confirm.push({ attemptId, txIds: txs.map((t) => t.id) });
      return "PENDING" as WompiConfirmResult;
    },
    markChecked: async (attemptId) => {
      calls.checked.push(attemptId);
    },
    expireWithoutTransactions: async (attemptId) => {
      calls.expiredNoTx.push(attemptId);
      return true;
    },
    ...over,
  };
  return { deps, calls };
}

test("dos intentos PENDING del mismo pedido → se consultan los dos", async () => {
  const { deps, calls } = makeDeps({ pending: [attempt("a"), attempt("b", { reference: "clf-a-2" })] });
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.find, ["clf-a-1", "clf-a-2"]);
  assert.equal(r.checked, 2);
  assert.equal(r.paid, 0);
});

test("la cuenta se resuelve una sola vez por cuenta dentro de la corrida", async () => {
  const { deps, calls } = makeDeps({ pending: [attempt("a"), attempt("b"), attempt("c", { collectionAccountId: "acc2" })] });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.resolved, ["acc1", "acc2"]);
});

test("el corte de 48 h se calcula desde now y los viejos pasan a EXPIRED sin consultar Wompi", async () => {
  const { deps, calls } = makeDeps({ expireOld: async () => 3, pending: [] });
  let cutoff: Date | null = null;
  const orig = deps.expireOld;
  deps.expireOld = async (c) => {
    cutoff = c;
    return orig(c);
  };
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.equal(r.expired, 3);
  assert.equal(calls.find.length, 0);
  assert.equal(cutoff!.getTime(), NOW.getTime() - WOMPI_PENDING_MAX_AGE_MS);
  assert.equal(WOMPI_PENDING_MAX_AGE_MS, 48 * 60 * 60 * 1000);
});

test("error de Wompi en uno → sigue con los demás y lo cuenta", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a"), attempt("b")],
    findTransactions: async (ref) => {
      calls_find.push(ref);
      if (ref === "clf-a-1") throw new Error("Wompi respondió 500");
      return [tx(ref, "APPROVED")];
    },
    confirm: async () => "PAID",
  });
  const calls_find: string[] = [];
  void calls;
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls_find, ["clf-a-1", "clf-b-1"]);
  assert.equal(r.checked, 2);
  assert.equal(r.paid, 1);
  assert.equal(r.errors, 1);
});

test("sin transacciones todavía → sólo anota la consulta", async () => {
  const { deps, calls } = makeDeps({ pending: [attempt("a")] });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.checked, ["a"]);
  assert.equal(calls.confirm.length, 0);
});

test("varias transacciones por referencia → se confirman juntas, una sola vez por intento", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a")],
    findTransactions: async (ref) => [tx(ref, "DECLINED", "t1"), tx(ref, "PENDING", "t2"), tx(ref, "APPROVED", "t3")],
  });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.confirm, [{ attemptId: "a", txIds: ["t1", "t2", "t3"] }]);
});

test("tarjeta rechazada y después PSE aprobado: el intento DECLINED de menos de 48 h se vuelve a revisar y se paga", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a", { status: "DECLINED" })],
    findTransactions: async (ref) => [tx(ref, "DECLINED", "t-card"), tx(ref, "APPROVED", "t-pse")],
    confirm: async (attemptId, txs) => {
      calls.confirm.push({ attemptId, txIds: txs.map((t) => t.id) });
      return "PAID";
    },
  });
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.equal(r.paid, 1);
  assert.deepEqual(calls.confirm, [{ attemptId: "a", txIds: ["t-card", "t-pse"] }]);
});

test("el cron carga los intentos que todavía pueden cambiar (pendientes, fallidos y vencidos sin transacción)", async () => {
  assert.deepEqual([...WOMPI_SWEEP_STATUSES].sort(), ["DECLINED", "ERROR", "EXPIRED", "PENDING", "VOIDED"]);
});

test("error en un intento → igual se anota la consulta para que rote", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a")],
    findTransactions: async () => {
      throw new Error("Wompi respondió 500");
    },
  });
  const err = console.error;
  console.error = () => {};
  try {
    const r = await sweepPendingWompiAttempts(NOW, deps);
    assert.equal(r.errors, 1);
  } finally {
    console.error = err;
  }
  assert.deepEqual(calls.checked, ["a"]);
});

test("MISMATCH → se anota la consulta para que rote", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a")],
    findTransactions: async (ref) => [tx(ref, "APPROVED")],
    confirm: async () => "MISMATCH",
  });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.checked, ["a"]);
});

test("si anotar la consulta también falla, el cron sigue", async () => {
  const { deps } = makeDeps({
    pending: [attempt("a"), attempt("b")],
    findTransactions: async () => {
      throw new Error("caído");
    },
    markChecked: async () => {
      throw new Error("base caída");
    },
  });
  const err = console.error;
  console.error = () => {};
  try {
    const r = await sweepPendingWompiAttempts(NOW, deps);
    assert.equal(r.errors, 2);
    assert.equal(r.checked, 2);
  } finally {
    console.error = err;
  }
});

test("PENDING de más de 2 h sin ninguna transacción en Wompi → EXPIRED", async () => {
  const { deps, calls } = makeDeps({ pending: [attempt("a", { createdAt: new Date(NOW.getTime() - 121 * MIN) })] });
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.expiredNoTx, ["a"]);
  assert.equal(r.expired, 1);
  assert.equal(WOMPI_NO_TRANSACTION_MAX_AGE_MS, 2 * 60 * MIN);
});

test("PENDING de menos de 2 h sin transacciones → sólo se anota", async () => {
  const { deps, calls } = makeDeps({ pending: [attempt("a", { createdAt: new Date(NOW.getTime() - 119 * MIN) })] });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.expiredNoTx, []);
  assert.deepEqual(calls.checked, ["a"]);
});

test("intento de más de 2 h CON transacciones → no se vence (sigue la ventana de 48 h)", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a", { createdAt: new Date(NOW.getTime() - 5 * 60 * MIN) })],
    findTransactions: async (ref) => [tx(ref, "PENDING")],
  });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.expiredNoTx, []);
  assert.equal(calls.confirm.length, 1);
});

test("un intento ya vencido sin transacciones no se vuelve a vencer", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a", { status: "EXPIRED", createdAt: new Date(NOW.getTime() - 5 * 60 * MIN) })],
  });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(calls.expiredNoTx, []);
  assert.deepEqual(calls.checked, ["a"]);
});

test("presupuesto de tiempo: deja de empezar intentos nuevos al pasarse", async () => {
  let t = 0;
  const { deps, calls } = makeDeps({
    pending: [attempt("a"), attempt("b"), attempt("c")],
    findTransactions: async (ref) => {
      calls.find.push(ref);
      t += 100_000;
      return [];
    },
  });
  const r = await sweepPendingWompiAttempts(NOW, deps, { budgetMs: 150_000, clock: () => t });
  assert.deepEqual(calls.find, ["clf-a-1", "clf-b-1"]);
  assert.equal(r.checked, 2);
  assert.equal(r.stoppedEarly, true);
});

test("cuenta que no se puede resolver → error y sigue", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a", { collectionAccountId: "gone" }), attempt("b")],
    resolveCollector: async (id) => (id === "gone" ? null : { env: "PROD", privateKey: "k" }),
  });
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.equal(r.errors, 1);
  assert.deepEqual(calls.find, ["clf-b-1"]);
});

test("sin intentos → ceros", async () => {
  const { deps, calls } = makeDeps();
  const r = await sweepPendingWompiAttempts(NOW, deps);
  assert.deepEqual(r, { checked: 0, paid: 0, expired: 0, errors: 0, stoppedEarly: false });
  assert.equal(calls.limit, 200);
});
