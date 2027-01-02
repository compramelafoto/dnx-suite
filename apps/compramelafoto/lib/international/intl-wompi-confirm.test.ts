import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCrossProviderDuplicateEmail,
  checkWompiReturn,
  confirmWompiReference,
  judgeWompiReference,
  REOPENABLE_ATTEMPT_STATUSES,
  handleMpApprovalOnPaidIntlOrder,
  judgeWompiTransaction,
  mpApprovalOnPaidOrder,
  wompiDuplicateIdempotencyKey,
  type CheckWompiReturnDeps,
  type WompiConfirmDeps,
} from "./intl-wompi-confirm";
import type { WompiTransaction } from "./wompi";

const ORDER = { totalCents: 5_000_000, currency: "COP" };
const ATTEMPT = { reference: "clf-77-1", amountInCents: 5_000_000 };

function tx(over: Partial<WompiTransaction> = {}): WompiTransaction {
  return { id: "1234-1700000000-11111", reference: "clf-77-1", status: "APPROVED", amountInCents: 5_000_000, currency: "COP", ...over };
}

// ── judgeWompiTransaction ────────────────────────────────────────────────

test("aprobado con el mismo monto y moneda → APPROVED", () => {
  assert.equal(judgeWompiTransaction(ORDER, ATTEMPT, tx()), "APPROVED");
});

test("monto distinto en 1 centavo → MISMATCH", () => {
  assert.equal(judgeWompiTransaction(ORDER, ATTEMPT, tx({ amountInCents: 4_999_999 })), "MISMATCH");
});

test("moneda USD → MISMATCH", () => {
  assert.equal(judgeWompiTransaction(ORDER, ATTEMPT, tx({ currency: "USD" })), "MISMATCH");
});

test("referencia distinta → MISMATCH", () => {
  assert.equal(judgeWompiTransaction(ORDER, ATTEMPT, tx({ reference: "clf-78-1" })), "MISMATCH");
});

test("PENDING → PENDING", () => {
  assert.equal(judgeWompiTransaction(ORDER, ATTEMPT, tx({ status: "PENDING" })), "PENDING");
});

test("DECLINED, VOIDED y ERROR → FAILED", () => {
  for (const status of ["DECLINED", "VOIDED", "ERROR"] as const) {
    assert.equal(judgeWompiTransaction(ORDER, ATTEMPT, tx({ status })), "FAILED", status);
  }
});

// ── confirmWompiReference con una base falsa ───────────────────────────────

type FakeAttempt = {
  id: string;
  orderId: number;
  reference: string;
  amountInCents: number;
  status: string;
  wompiTransactionId: string | null;
  collectionAccountId: string;
};

function fakeStore() {
  const order = { id: 77, status: "PENDING", totalCents: 5_000_000, currency: "COP" };
  const attempts: FakeAttempt[] = [
    { id: "a1", orderId: 77, reference: "clf-77-1", amountInCents: 5_000_000, status: "PENDING", wompiTransactionId: null, collectionAccountId: "acc-1" },
    { id: "a2", orderId: 77, reference: "clf-77-2", amountInCents: 5_000_000, status: "PENDING", wompiTransactionId: null, collectionAccountId: "acc-1" },
  ];
  const calls = {
    effects: 0,
    commission: 0,
    referral: 0,
    delivery: 0,
    paid: 0,
    notices: [] as Array<{ paymentId: string; provider: string; reason?: string; orderStatus?: string }>,
    checks: [] as Array<{ id: string; status?: string }>,
  };
  const deps: WompiConfirmDeps = {
    loadAttempt: async (id) => {
      const a = attempts.find((x) => x.id === id);
      return a ? { ...a } : null;
    },
    loadOrder: async () => ({ ...order }),
    recordCheck: async (id, status) => {
      const a = attempts.find((x) => x.id === id)!;
      calls.checks.push({ id, status });
      if (status && (REOPENABLE_ATTEMPT_STATUSES as readonly string[]).includes(a.status)) a.status = status;
    },
    prepareDelivery: async () => {
      calls.delivery++;
    },
    payOrderIfUnpaid: async ({ attemptId, transactionId }) => {
      if (order.status !== "PENDING" && order.status !== "FAILED") return false;
      order.status = "PAID";
      calls.paid++;
      const a = attempts.find((x) => x.id === attemptId)!;
      a.status = "APPROVED";
      a.wompiTransactionId = transactionId;
      return true;
    },
    isPayingTransaction: async (transactionId) =>
      attempts.some((a) => a.status === "APPROVED" && a.wompiTransactionId === transactionId),
    markDuplicate: async (attemptId, transactionId) => {
      const a = attempts.find((x) => x.id === attemptId)!;
      if (a.status === "APPROVED") return; // igual que la base: no pisa un intento aprobado
      a.status = "DUPLICATE";
      a.wompiTransactionId = transactionId;
    },
    applyCommission: async () => {
      calls.commission++;
    },
    rewardReferrer: async () => {
      calls.referral++;
    },
    runPaidSideEffects: async () => {
      calls.effects++;
    },
    notifyDuplicate: async (n) => {
      calls.notices.push({ paymentId: n.paymentId, provider: n.provider, reason: n.reason, orderStatus: n.orderStatus });
    },
  };
  return { order, attempts, calls, deps };
}

test("primer aprobado → PAID; efectos, comisión y referidos una sola vez", async () => {
  const s = fakeStore();
  assert.equal(await confirmWompiReference("a1", [tx()], s.deps), "PAID");
  assert.equal(s.order.status, "PAID");
  assert.equal(s.calls.effects, 1);
  assert.equal(s.calls.commission, 1);
  assert.equal(s.calls.referral, 1);
  assert.equal(s.attempts[0].status, "APPROVED");
  assert.equal(s.attempts[0].wompiTransactionId, tx().id);
  assert.deepEqual(s.calls.notices, []);
});

test("la misma transacción otra vez (página + cron) → PAID sin repetir la entrega ni avisar", async () => {
  const s = fakeStore();
  await confirmWompiReference("a1", [tx()], s.deps);
  assert.equal(await confirmWompiReference("a1", [tx()], s.deps), "PAID");
  assert.equal(s.calls.effects, 1);
  assert.equal(s.calls.paid, 1);
  assert.deepEqual(s.calls.notices, []);
});

test("segundo aprobado del mismo pedido → DUPLICATE, sin efectos ni comisión, con aviso", async () => {
  const s = fakeStore();
  await confirmWompiReference("a1", [tx()], s.deps);
  const second = tx({ id: "9999-1700000999-22222", reference: "clf-77-2" });
  assert.equal(await confirmWompiReference("a2", [second], s.deps), "DUPLICATE");
  assert.equal(s.calls.effects, 1);
  assert.equal(s.calls.commission, 1);
  assert.equal(s.calls.referral, 1);
  assert.equal(s.attempts[1].status, "DUPLICATE");
  assert.equal(s.attempts[1].wompiTransactionId, second.id);
  assert.deepEqual(s.calls.notices, [
    { paymentId: second.id, provider: "WOMPI", reason: "ALREADY_PAID", orderStatus: "PAID" },
  ]);
});

test("pedido ya pagado con Mercado Pago y entra Wompi → DUPLICATE con aviso", async () => {
  const s = fakeStore();
  s.order.status = "PAID";
  assert.equal(await confirmWompiReference("a1", [tx()], s.deps), "DUPLICATE");
  assert.equal(s.calls.effects, 0);
  assert.equal(s.calls.commission, 0);
  assert.equal(s.calls.notices.length, 1);
});

for (const status of ["CANCELED", "REFUNDED"] as const) {
  test(`pedido ${status} y Wompi aprueba → DUPLICATE, no se entrega y se avisa para devolver`, async () => {
    const s = fakeStore();
    s.order.status = status;
    assert.equal(await confirmWompiReference("a1", [tx()], s.deps), "DUPLICATE");
    assert.equal(s.order.status, status);
    assert.equal(s.calls.paid, 0);
    assert.equal(s.calls.delivery, 0);
    assert.equal(s.calls.effects, 0);
    assert.equal(s.calls.commission, 0);
    assert.equal(s.calls.referral, 0);
    assert.equal(s.attempts[0].status, "DUPLICATE");
    assert.deepEqual(s.calls.notices, [
      { paymentId: tx().id, provider: "WOMPI", reason: "NOT_PAYABLE", orderStatus: status },
    ]);
  });
}

test("pedido FAILED (pago anterior rechazado) y Wompi aprueba → PAID", async () => {
  const s = fakeStore();
  s.order.status = "FAILED";
  assert.equal(await confirmWompiReference("a1", [tx()], s.deps), "PAID");
  assert.equal(s.calls.effects, 1);
});

test("aviso para un pedido cancelado: dice que no se entregó y que se devuelva desde Wompi", () => {
  const input = {
    orderId: 77,
    albumTitle: null,
    buyerEmail: "c@example.com",
    buyerName: null,
    provider: "WOMPI" as const,
    paymentId: "tx-9",
    amountLabel: "$ 50.000,00 COP",
    reason: "NOT_PAYABLE" as const,
    orderStatus: "CANCELED",
  };
  const ph = buildCrossProviderDuplicateEmail("photographer", input, "Juan");
  assert.match(ph.subject, /cancelado/);
  assert.match(ph.body, /No se entregaron las fotos/);
  assert.match(ph.body, /devuelve ese pago desde tu panel de Wompi/);
  assert.match(ph.body, /tx-9/);
  const ad = buildCrossProviderDuplicateEmail("admin", { ...input, orderStatus: "REFUNDED" });
  assert.match(ad.subject, /devuelto/);
  assert.match(ad.body, /panel de Wompi/);
});

test("MISMATCH no toca el pedido ni el intento", async () => {
  const s = fakeStore();
  const warn = console.warn;
  const warnings: unknown[] = [];
  console.warn = (...args: unknown[]) => warnings.push(args);
  try {
    assert.equal(await confirmWompiReference("a1", [tx({ amountInCents: 1 })], s.deps), "MISMATCH");
  } finally {
    console.warn = warn;
  }
  assert.equal(s.order.status, "PENDING");
  assert.equal(s.attempts[0].status, "PENDING");
  assert.equal(s.calls.paid, 0);
  assert.equal(s.calls.delivery, 0);
  assert.equal(s.calls.effects, 0);
  assert.equal(warnings.length, 1);
});

test("rechazado → FAILED y el intento queda DECLINED (ya no frena otro pago)", async () => {
  const s = fakeStore();
  assert.equal(await confirmWompiReference("a1", [tx({ status: "DECLINED" })], s.deps), "FAILED");
  assert.equal(s.attempts[0].status, "DECLINED");
  assert.equal(s.order.status, "PENDING");
});

test("pendiente → PENDING y nada cambia", async () => {
  const s = fakeStore();
  assert.equal(await confirmWompiReference("a1", [tx({ status: "PENDING" })], s.deps), "PENDING");
  assert.equal(s.attempts[0].status, "PENDING");
  assert.equal(s.calls.paid, 0);
});

test("un rechazo viejo no pisa un intento ya aprobado", async () => {
  const s = fakeStore();
  await confirmWompiReference("a1", [tx()], s.deps);
  await confirmWompiReference("a1", [tx({ id: "other", status: "DECLINED" })], s.deps);
  assert.equal(s.attempts[0].status, "APPROVED");
});

// ── Veredicto por REFERENCIA (varias transacciones bajo el mismo intento) ──

test("judgeWompiReference: aprobada gana, después pendiente; fallido sólo si todas fallaron", () => {
  assert.equal(judgeWompiReference([]), "NONE");
  assert.equal(judgeWompiReference([tx({ status: "DECLINED" }), tx({ status: "PENDING" })]), "PENDING");
  assert.equal(judgeWompiReference([tx({ status: "DECLINED" }), tx({ status: "APPROVED" })]), "APPROVED");
  assert.equal(judgeWompiReference([tx({ status: "DECLINED" }), tx({ status: "VOIDED" }), tx({ status: "ERROR" })]), "FAILED");
});

test("tarjeta rechazada y después PSE pendiente en la misma referencia → PENDING y el intento sigue PENDING", async () => {
  const s = fakeStore();
  const r = await confirmWompiReference(
    "a1",
    [tx({ id: "t-card", status: "DECLINED" }), tx({ id: "t-pse", status: "PENDING" })],
    s.deps,
  );
  assert.equal(r, "PENDING");
  assert.equal(s.attempts[0].status, "PENDING");
  assert.equal(s.calls.paid, 0);
});

test("intento que quedó DECLINED por la tarjeta y después PSE pendiente → vuelve a PENDING", async () => {
  const s = fakeStore();
  s.attempts[0].status = "DECLINED";
  const r = await confirmWompiReference(
    "a1",
    [tx({ id: "t-card", status: "DECLINED" }), tx({ id: "t-pse", status: "PENDING" })],
    s.deps,
  );
  assert.equal(r, "PENDING");
  assert.equal(s.attempts[0].status, "PENDING");
});

test("intento DECLINED por la tarjeta y después PSE aprobado → PAID una sola vez (se entregan las fotos)", async () => {
  const s = fakeStore();
  s.attempts[0].status = "DECLINED";
  const txs = [tx({ id: "t-card", status: "DECLINED" }), tx({ id: "t-pse", status: "APPROVED" })];
  assert.equal(await confirmWompiReference("a1", txs, s.deps), "PAID");
  assert.equal(await confirmWompiReference("a1", txs, s.deps), "PAID");
  assert.equal(s.order.status, "PAID");
  assert.equal(s.calls.effects, 1);
  assert.equal(s.attempts[0].status, "APPROVED");
  assert.equal(s.attempts[0].wompiTransactionId, "t-pse");
  assert.deepEqual(s.calls.notices, []);
});

test("todas las transacciones de la referencia fallaron → FAILED y el intento pasa a fallido", async () => {
  const s = fakeStore();
  const r = await confirmWompiReference(
    "a1",
    [tx({ id: "t1", status: "DECLINED" }), tx({ id: "t2", status: "ERROR" })],
    s.deps,
  );
  assert.equal(r, "FAILED");
  assert.ok(["DECLINED", "ERROR"].includes(s.attempts[0].status));
});

test("dos aprobadas en la misma referencia → se entrega una vez y se avisa la de más", async () => {
  const s = fakeStore();
  const r = await confirmWompiReference(
    "a1",
    [tx({ id: "t-1", status: "APPROVED" }), tx({ id: "t-2", status: "APPROVED" })],
    s.deps,
  );
  assert.equal(r, "PAID");
  assert.equal(s.calls.effects, 1);
  assert.equal(s.attempts[0].status, "APPROVED");
  assert.equal(s.attempts[0].wompiTransactionId, "t-1");
  assert.deepEqual(s.calls.notices.map((n) => n.paymentId), ["t-2"]);
});

test("transacciones de otra referencia no cuentan para el intento", async () => {
  const s = fakeStore();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await confirmWompiReference("a1", [tx({ id: "x", reference: "clf-78-1" })], s.deps), "MISMATCH");
  } finally {
    console.warn = warn;
  }
  assert.equal(s.order.status, "PENDING");
  assert.equal(s.attempts[0].status, "PENDING");
});

test("un intento aprobado nunca vuelve a PENDING ni a fallido", async () => {
  const s = fakeStore();
  await confirmWompiReference("a1", [tx()], s.deps);
  await confirmWompiReference("a1", [tx({ id: "z", status: "PENDING" })], s.deps);
  assert.equal(s.attempts[0].status, "APPROVED");
});

// ── Pago doble entre medios: Mercado Pago sobre un pedido pagado con Wompi ──

test("mpApprovalOnPaidOrder: pagado con Wompi → DUPLICATE_OTHER_PROVIDER", () => {
  assert.equal(
    mpApprovalOnPaidOrder({ mpPaymentId: null, checkoutPaymentSource: "WOMPI", payingWompiTransactionId: "tx-1" }, "555"),
    "DUPLICATE_OTHER_PROVIDER",
  );
  // Sin intento aprobado a la vista pero pagado por Wompi (sin pago de MP registrado).
  assert.equal(
    mpApprovalOnPaidOrder({ mpPaymentId: null, checkoutPaymentSource: "WOMPI", payingWompiTransactionId: null }, "555"),
    "DUPLICATE_OTHER_PROVIDER",
  );
});

test("mpApprovalOnPaidOrder: pagado con Mercado Pago → SAME_PROVIDER (sigue la lógica de siempre)", () => {
  assert.equal(
    mpApprovalOnPaidOrder({ mpPaymentId: "555", checkoutPaymentSource: "MERCADO_PAGO", payingWompiTransactionId: null }, "555"),
    "SAME_PROVIDER",
  );
  // Medio cambiado a Wompi después de abrir Mercado Pago, pero lo pagó Mercado Pago: el reintento del webhook no es doble pago.
  assert.equal(
    mpApprovalOnPaidOrder({ mpPaymentId: "555", checkoutPaymentSource: "WOMPI", payingWompiTransactionId: null }, "555"),
    "SAME_PROVIDER",
  );
  // Otro pago de MP sobre un pedido pagado con MP: lo resuelve el aviso de duplicado de siempre.
  assert.equal(
    mpApprovalOnPaidOrder({ mpPaymentId: "555", checkoutPaymentSource: "MERCADO_PAGO", payingWompiTransactionId: null }, "666"),
    "SAME_PROVIDER",
  );
});

test("aprobación de MP sobre un pedido pagado con Wompi → avisa una vez y corta (sin efectos ni comisión)", async () => {
  const notices: Array<{ provider: string; paymentId: string; amountLabel: string | null }> = [];
  const res = await handleMpApprovalOnPaidIntlOrder(
    { orderId: 77, paymentId: "555", order: { mpPaymentId: null, checkoutPaymentSource: "WOMPI" } },
    {
      findPayingWompiTransaction: async () => "tx-1",
      verifyMpPayment: async () => ({ amountStored: 5_000_000, currency: "COP" }),
      notifyDuplicate: async (n) => {
        notices.push({ provider: n.provider, paymentId: n.paymentId, amountLabel: n.amountLabel });
      },
    },
  );
  assert.deepEqual(res, { kind: "DUPLICATE_OTHER_PROVIDER", originalPaymentId: "tx-1", notified: true });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].provider, "MERCADO_PAGO");
  assert.equal(notices[0].paymentId, "555");
  assert.ok(notices[0].amountLabel?.includes("50.000"));
});

test("aprobación de MP que no se puede confirmar en MP → corta igual pero no avisa", async () => {
  let notified = 0;
  const res = await handleMpApprovalOnPaidIntlOrder(
    { orderId: 77, paymentId: "555", order: { mpPaymentId: null, checkoutPaymentSource: "WOMPI" } },
    {
      findPayingWompiTransaction: async () => "tx-1",
      verifyMpPayment: async () => null,
      notifyDuplicate: async () => {
        notified++;
      },
    },
  );
  assert.equal(res.kind, "DUPLICATE_OTHER_PROVIDER");
  assert.equal(notified, 0);
});

test("pago de MP sobre un pedido pagado con Wompi que no se puede LEER en MP → reintento (no se da por resuelto)", async () => {
  let notified = 0;
  const err = console.error;
  console.error = () => {};
  try {
    const res = await handleMpApprovalOnPaidIntlOrder(
      { orderId: 77, paymentId: "555", order: { mpPaymentId: null, checkoutPaymentSource: "WOMPI" } },
      {
        findPayingWompiTransaction: async () => "tx-1",
        verifyMpPayment: async () => {
          throw new Error("Mercado Pago no respondió");
        },
        notifyDuplicate: async () => {
          notified++;
        },
      },
    );
    assert.deepEqual(res, { kind: "RETRY_LATER" });
  } finally {
    console.error = err;
  }
  assert.equal(notified, 0);
});

test("si no se pueden leer los intentos de Wompi, MP sigue como siempre (SAME_PROVIDER)", async () => {
  const err = console.error;
  console.error = () => {};
  try {
    const res = await handleMpApprovalOnPaidIntlOrder(
      { orderId: 77, paymentId: "555", order: { mpPaymentId: null, checkoutPaymentSource: "WOMPI" } },
      {
        findPayingWompiTransaction: async () => {
          throw new Error('relation "ClfWompiAttempt" does not exist');
        },
        verifyMpPayment: async () => ({ amountStored: 1, currency: "COP" }),
        notifyDuplicate: async () => {},
      },
    );
    assert.deepEqual(res, { kind: "SAME_PROVIDER" });
  } finally {
    console.error = err;
  }
});

test("aprobación de MP sobre un pedido pagado con MP → SAME_PROVIDER sin avisar", async () => {
  let notified = 0;
  const res = await handleMpApprovalOnPaidIntlOrder(
    { orderId: 77, paymentId: "555", order: { mpPaymentId: "555", checkoutPaymentSource: "MERCADO_PAGO" } },
    {
      findPayingWompiTransaction: async () => null,
      verifyMpPayment: async () => ({ amountStored: 1, currency: "COP" }),
      notifyDuplicate: async () => {
        notified++;
      },
    },
  );
  assert.deepEqual(res, { kind: "SAME_PROVIDER" });
  assert.equal(notified, 0);
});

// ── Aviso de pago de más ─────────────────────────────────────────────────

test("el aviso al fotógrafo va de tú, con monto, id y dónde devolverlo", () => {
  const mail = buildCrossProviderDuplicateEmail(
    "photographer",
    {
      orderId: 77,
      albumTitle: "Grado 11",
      buyerEmail: "c@example.com",
      buyerName: "Ana",
      provider: "WOMPI",
      paymentId: "tx-2",
      amountLabel: "$ 50.000,00",
    },
    "Juan",
  );
  assert.match(mail.subject, /#77/);
  assert.match(mail.body, /Hola Juan/);
  assert.match(mail.body, /Wompi/);
  assert.match(mail.body, /tx-2/);
  assert.match(mail.body, /50\.000/);
  assert.match(mail.body, /una sola vez/);
  assert.match(mail.body, /devuelve/i);
  assert.match(mail.body, /panel de Wompi/);
  const mp = buildCrossProviderDuplicateEmail("admin", {
    orderId: 77,
    albumTitle: null,
    buyerEmail: "c@example.com",
    buyerName: null,
    provider: "MERCADO_PAGO",
    paymentId: "555",
    amountLabel: null,
  });
  assert.match(mp.body, /Mercado Pago/);
  assert.match(mp.body, /555/);
});

test("claves de idempotencia del aviso", () => {
  assert.equal(wompiDuplicateIdempotencyKey("WOMPI", "tx-2", "admin"), "wompi-duplicate:tx-2:admin");
  assert.equal(wompiDuplicateIdempotencyKey("MERCADO_PAGO", "555", "photographer"), "mp-duplicate:555:photographer");
});

// ── checkWompiReturn: se juzga la REFERENCIA del último intento ──────────

const NOW_RET = new Date("2026-12-17T12:00:00.000Z");
const MIN = 60 * 1000;

type RetAttempt = Awaited<ReturnType<CheckWompiReturnDeps["loadAttempts"]>>[number];

function retAttempt(over: Partial<RetAttempt> = {}): RetAttempt {
  return {
    id: "a1",
    reference: "clf-77-1",
    status: "PENDING",
    wompiTransactionId: null,
    collectionAccountId: "acc-1",
    attemptNumber: 1,
    createdAt: new Date(NOW_RET.getTime() - 10 * MIN),
    ...over,
  };
}

function returnDeps(over: Partial<CheckWompiReturnDeps> = {}): CheckWompiReturnDeps & {
  wompiCalls: number;
  confirmed: Array<{ attemptId: string; txIds: string[] }>;
} {
  const state = { wompiCalls: 0, confirmed: [] as Array<{ attemptId: string; txIds: string[] }> };
  const base: CheckWompiReturnDeps = {
    loadAttempts: async () => [retAttempt()],
    loadOrderStatus: async () => "PENDING",
    resolveCollector: async () => ({ env: "TEST", privateKey: "prv_test_x" }),
    findTransactions: async (reference) => {
      state.wompiCalls++;
      return [tx({ id: "1234-1700000000-11111", reference })];
    },
    confirm: async (attemptId, txs) => {
      state.confirmed.push({ attemptId, txIds: txs.map((t) => t.id) });
      return "PAID";
    },
    now: () => NOW_RET,
  };
  const merged = { ...base, ...over };
  // Los contadores se leen en vivo (Object.assign copiaría el valor del momento).
  const counted = merged.findTransactions;
  if (over.findTransactions) {
    merged.findTransactions = async (ref, creds) => {
      state.wompiCalls++;
      return counted(ref, creds);
    };
  }
  if (over.confirm) {
    const c = over.confirm;
    merged.confirm = async (attemptId, txs) => {
      state.confirmed.push({ attemptId, txIds: txs.map((t) => t.id) });
      return c(attemptId, txs);
    };
  }
  Object.defineProperty(merged, "wompiCalls", { get: () => state.wompiCalls });
  Object.defineProperty(merged, "confirmed", { get: () => state.confirmed });
  return merged as CheckWompiReturnDeps & { wompiCalls: number; confirmed: Array<{ attemptId: string; txIds: string[] }> };
}

test("checkWompiReturn confirma con todas las transacciones de la referencia y una sola consulta a Wompi", async () => {
  const d = returnDeps();
  assert.deepEqual(await checkWompiReturn(77, "1234-1700000000-11111", d), { state: "PAID" });
  assert.equal(d.wompiCalls, 1);
  assert.deepEqual(d.confirmed, [{ attemptId: "a1", txIds: ["1234-1700000000-11111"] }]);
});

test("checkWompiReturn: tarjeta rechazada y después PSE pendiente en la misma referencia → PENDING (no invita a pagar de nuevo)", async () => {
  const d = returnDeps({
    loadAttempts: async () => [retAttempt({ status: "DECLINED" })],
    findTransactions: async (ref) => [
      tx({ id: "t-card", reference: ref, status: "DECLINED" }),
      tx({ id: "t-pse", reference: ref, status: "PENDING" }),
    ],
    confirm: async () => "PENDING",
  });
  assert.deepEqual(await checkWompiReturn(77, "t-pse", d), { state: "PENDING" });
  assert.equal(d.wompiCalls, 1);
  assert.deepEqual(d.confirmed, [{ attemptId: "a1", txIds: ["t-card", "t-pse"] }]);
});

test("checkWompiReturn: tarjeta rechazada y después PSE aprobado → PAID aunque el intento figure DECLINED", async () => {
  const d = returnDeps({
    loadAttempts: async () => [retAttempt({ status: "DECLINED" })],
    findTransactions: async (ref) => [
      tx({ id: "t-card", reference: ref, status: "DECLINED" }),
      tx({ id: "t-pse", reference: ref, status: "APPROVED" }),
    ],
  });
  assert.deepEqual(await checkWompiReturn(77, "t-pse", d), { state: "PAID" });
  assert.equal(d.wompiCalls, 1);
});

test("checkWompiReturn: transacción que Wompi todavía no lista en la referencia → PENDING, nunca FAILED", async () => {
  const d = returnDeps({
    findTransactions: async (ref) => [tx({ id: "otra", reference: ref, status: "DECLINED" })],
    confirm: async () => "FAILED",
  });
  assert.deepEqual(await checkWompiReturn(77, "t-nueva", d), { state: "PENDING" });
});

test("checkWompiReturn: transacción ya registrada como aprobada → PAID sin llamar a Wompi", async () => {
  const d = returnDeps({
    loadOrderStatus: async () => "PAID",
    loadAttempts: async () => [retAttempt({ status: "APPROVED", wompiTransactionId: "t-1" })],
  });
  assert.deepEqual(await checkWompiReturn(77, "t-1", d), { state: "PAID" });
  assert.equal(d.wompiCalls, 0);
});

test("checkWompiReturn: pedido sin intentos de Wompi o id inválido → FAILED sin llamar a Wompi", async () => {
  const d = returnDeps({ loadAttempts: async () => [] });
  assert.deepEqual(await checkWompiReturn(77, "t-1", d), { state: "FAILED" });
  const d2 = returnDeps();
  assert.deepEqual(await checkWompiReturn(77, "../../x", d2), { state: "FAILED" });
  assert.equal(d.wompiCalls + d2.wompiCalls, 0);
});

test("checkWompiReturn: Wompi todavía no tiene transacciones de la referencia → PENDING", async () => {
  const d = returnDeps({ findTransactions: async () => [], confirm: async () => "PENDING" });
  assert.deepEqual(await checkWompiReturn(77, "t-1", d), { state: "PENDING" });
});

test("checkWompiReturn: DUPLICATE, PENDING, MISMATCH y FAILED se traducen para el comprador", async () => {
  // DUPLICATE: el pedido quedó pagado (por otra transacción) → pago recibido.
  let reads = 0;
  const dup = returnDeps({
    confirm: async () => "DUPLICATE",
    loadOrderStatus: async () => (reads++ === 0 ? "PENDING" : "PAID"),
  });
  assert.deepEqual(await checkWompiReturn(77, "1234-1700000000-11111", dup), { state: "PAID" });
  // DUPLICATE sobre un pedido cancelado: se cobró pero no se entregó → en revisión, no «pago recibido».
  const canceled = returnDeps({ confirm: async () => "DUPLICATE", loadOrderStatus: async () => "CANCELED" });
  assert.deepEqual(await checkWompiReturn(77, "1234-1700000000-11111", canceled), { state: "PENDING" });
  assert.deepEqual(await checkWompiReturn(77, "1234-1700000000-11111", returnDeps({ confirm: async () => "PENDING" })), { state: "PENDING" });
  // MISMATCH sólo pasa con una transacción aprobada (se cobró): no se invita a pagar de nuevo.
  assert.deepEqual(await checkWompiReturn(77, "1234-1700000000-11111", returnDeps({ confirm: async () => "MISMATCH" })), { state: "PENDING" });
  assert.deepEqual(await checkWompiReturn(77, "1234-1700000000-11111", returnDeps({ confirm: async () => "FAILED" })), { state: "FAILED" });
});

test("checkWompiReturn: pedido ya pagado → PAID desde la base, sin llamar a Wompi", async () => {
  const d = returnDeps({ loadOrderStatus: async () => "PAID" });
  assert.deepEqual(await checkWompiReturn(77, "desconocida-1", d), { state: "PAID" });
  assert.equal(d.wompiCalls, 0);
  assert.deepEqual(d.confirmed, []);
});

test("checkWompiReturn: intentos de más de 48 h o ya cerrados → FAILED sin llamar a Wompi", async () => {
  const old = new Date(NOW_RET.getTime() - 49 * 60 * MIN);
  const d = returnDeps({
    loadAttempts: async () => [
      retAttempt({ status: "DECLINED", createdAt: old }),
      retAttempt({ id: "a2", reference: "clf-77-2", status: "PENDING", attemptNumber: 2, createdAt: old }),
    ],
  });
  assert.deepEqual(await checkWompiReturn(77, "desconocida-1", d), { state: "FAILED" });
  assert.equal(d.wompiCalls, 0);
});

test("checkWompiReturn: consulta la referencia del último intento abierto", async () => {
  const refs: string[] = [];
  const d = returnDeps({
    loadAttempts: async () => [
      retAttempt({ status: "DECLINED" }),
      retAttempt({ id: "a2", reference: "clf-77-2", status: "ERROR", attemptNumber: 2 }),
    ],
    findTransactions: async (ref) => {
      refs.push(ref);
      return [tx({ id: "t-2", reference: ref, status: "PENDING" })];
    },
    confirm: async () => "PENDING",
  });
  assert.deepEqual(await checkWompiReturn(77, "t-2", d), { state: "PENDING" });
  assert.deepEqual(refs, ["clf-77-2"]);
  assert.equal(d.confirmed[0].attemptId, "a2");
});

test("checkWompiReturn: pedido inexistente → FAILED sin llamar a Wompi", async () => {
  const d = returnDeps({ loadOrderStatus: async () => null });
  assert.deepEqual(await checkWompiReturn(77, "t-1", d), { state: "FAILED" });
  assert.equal(d.wompiCalls, 0);
});
