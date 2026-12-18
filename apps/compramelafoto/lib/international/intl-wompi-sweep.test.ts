import { test } from "node:test";
import assert from "node:assert/strict";
import { sweepPendingWompiAttempts, WOMPI_PENDING_MAX_AGE_MS, type WompiSweepDeps } from "./intl-wompi-sweep";
import type { WompiTransaction } from "./wompi";
import type { WompiConfirmResult } from "./intl-wompi-confirm";

const NOW = new Date("2026-12-17T12:00:00.000Z");

function attempt(id: string, over: Record<string, unknown> = {}) {
  return { id, reference: `clf-${id}-1`, collectionAccountId: "acc1", ...over };
}

function tx(reference: string, status: WompiTransaction["status"], id = `t-${reference}-${status}`): WompiTransaction {
  return { id, reference, status, amountInCents: 100, currency: "COP" };
}

function makeDeps(all: Partial<WompiSweepDeps> & { pending?: ReturnType<typeof attempt>[] } = {}) {
  const { pending = [], ...over } = all;
  const calls = {
    find: [] as string[],
    confirm: [] as Array<{ attemptId: string; txId: string }>,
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
    confirm: async (attemptId, t) => {
      calls.confirm.push({ attemptId, txId: t.id });
      return "PENDING" as WompiConfirmResult;
    },
    markChecked: async (attemptId) => {
      calls.checked.push(attemptId);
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

test("varias transacciones por referencia → la aprobada se confirma primero", async () => {
  const { deps, calls } = makeDeps({
    pending: [attempt("a")],
    findTransactions: async (ref) => [tx(ref, "DECLINED", "t1"), tx(ref, "PENDING", "t2"), tx(ref, "APPROVED", "t3")],
  });
  await sweepPendingWompiAttempts(NOW, deps);
  assert.equal(calls.confirm[0].txId, "t3");
  assert.equal(calls.confirm.length, 3);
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
  assert.deepEqual(r, { checked: 0, paid: 0, expired: 0, errors: 0 });
  assert.equal(calls.limit, 200);
});
