import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decideAutoProviderSwitch,
  decideProviderSwitch,
  wompiAttemptBlocksOrder,
  wompiOrdersWaitingForBank,
  decideWompiCheckout,
  ensureIntlWompiCheckout,
  wompiBlocksAnyPayment,
  WOMPI_RETRY_BLOCK_MS,
  WOMPI_RETRY_BLOCKED_MESSAGE,
  type IntlWompiCheckoutDeps,
} from "./intl-wompi-checkout";
import { wompiIntegritySignature } from "./wompi";

const NOW = new Date("2026-12-17T15:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);

test("el bloqueo dura 30 minutos", () => {
  assert.equal(WOMPI_RETRY_BLOCK_MS, 30 * 60 * 1000);
});

test("el mensaje de bloqueo es el texto fijo", () => {
  assert.equal(
    WOMPI_RETRY_BLOCKED_MESSAGE,
    "Tu pago anterior todavía se está confirmando con el banco. Esperá unos minutos y revisá tu correo antes de volver a pagar.",
  );
});

test("sin intentos → NEW con 1", () => {
  assert.deepEqual(decideWompiCheckout({ attempts: [], now: NOW }), { action: "NEW", attemptNumber: 1 });
});

test("último PENDING de hace 10 min → BLOCKED", () => {
  assert.deepEqual(
    decideWompiCheckout({ attempts: [{ attemptNumber: 1, status: "PENDING", createdAt: ago(10) }], now: NOW }),
    { action: "BLOCKED" },
  );
});

test("último PENDING de hace 31 min → NEW con 2", () => {
  assert.deepEqual(
    decideWompiCheckout({ attempts: [{ attemptNumber: 1, status: "PENDING", createdAt: ago(31) }], now: NOW }),
    { action: "NEW", attemptNumber: 2 },
  );
});

test("último DECLINED de hace 2 min → NEW con 2", () => {
  assert.deepEqual(
    decideWompiCheckout({ attempts: [{ attemptNumber: 1, status: "DECLINED", createdAt: ago(2) }], now: NOW }),
    { action: "NEW", attemptNumber: 2 },
  );
});

test("el número sigue al mayor, aunque vengan desordenados", () => {
  assert.deepEqual(
    decideWompiCheckout({
      attempts: [
        { attemptNumber: 3, status: "ERROR", createdAt: ago(40) },
        { attemptNumber: 1, status: "DECLINED", createdAt: ago(90) },
      ],
      now: NOW,
    }),
    { action: "NEW", attemptNumber: 4 },
  );
});

test("algún intento APPROVED → ALREADY_PAID", () => {
  assert.deepEqual(
    decideWompiCheckout({
      attempts: [
        { attemptNumber: 1, status: "APPROVED", createdAt: ago(60) },
        { attemptNumber: 2, status: "DECLINED", createdAt: ago(1) },
      ],
      now: NOW,
    }),
    { action: "ALREADY_PAID" },
  );
});

test("pedido de Mercado Pago con un intento Wompi PENDING de hace 5 min → bloquea", () => {
  assert.equal(wompiBlocksAnyPayment([{ attemptNumber: 1, status: "PENDING", createdAt: ago(5) }], NOW), true);
  assert.equal(wompiBlocksAnyPayment([{ attemptNumber: 1, status: "PENDING", createdAt: ago(31) }], NOW), false);
  assert.equal(wompiBlocksAnyPayment([{ attemptNumber: 1, status: "DECLINED", createdAt: ago(5) }], NOW), false);
  assert.equal(wompiBlocksAnyPayment([], NOW), false);
});

const WOMPI_COLLECTOR = {
  provider: "WOMPI_OWN" as const,
  accountId: "acc_row_1",
  environment: "TEST" as const,
  secret: {
    provider: "WOMPI_OWN" as const,
    publicKey: "pub_test_abc",
    privateKey: "prv_test_xyz",
    integritySecret: "test_integrity_s3cr3t",
  },
};

const ORDER = { id: 77, albumId: 5, totalCents: 4_500_000, currency: "COP", pricingSnapshot: {}, status: "PENDING" };

function fakeDeps(over: Partial<IntlWompiCheckoutDeps> = {}) {
  const created: Array<Record<string, unknown>> = [];
  const pending: number[] = [];
  const deps: IntlWompiCheckoutDeps = {
    listAttempts: async () => [],
    resolveCollector: async () => WOMPI_COLLECTOR as never,
    createAttempt: async (data) => {
      created.push(data);
    },
    markOrderPending: async (id) => {
      pending.push(id);
    },
    baseUrl: () => "https://www.compramelafoto.com",
    now: () => NOW,
    ...over,
  };
  return { deps, created, pending };
}

test("NEW → crea el intento clf-{id}-{n} con amountInCents = totalCents y devuelve la URL de Wompi firmada", async () => {
  const { deps, created, pending } = fakeDeps({
    listAttempts: async () => [{ attemptNumber: 1, status: "DECLINED", createdAt: ago(3) }],
  });
  const r = await ensureIntlWompiCheckout(ORDER, deps);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(created, [
    {
      orderId: 77,
      attemptNumber: 2,
      reference: "clf-77-2",
      amountInCents: 4_500_000,
      collectionAccountId: "acc_row_1",
    },
  ]);
  assert.deepEqual(pending, [77]);
  assert.ok(r.initPoint.startsWith("https://checkout.wompi.co/p/"));
  const sig = wompiIntegritySignature({
    reference: "clf-77-2",
    amountInCents: 4_500_000,
    currency: "COP",
    integritySecret: "test_integrity_s3cr3t",
  });
  const url = new URL(r.initPoint);
  assert.equal(url.searchParams.get("signature:integrity"), sig);
  assert.equal(url.searchParams.get("reference"), "clf-77-2");
  assert.equal(url.searchParams.get("amount-in-cents"), "4500000");
  assert.equal(url.searchParams.get("currency"), "COP");
  assert.equal(url.searchParams.get("public-key"), "pub_test_abc");
  assert.equal(url.searchParams.get("redirect-url"), "https://www.compramelafoto.com/pago/wompi/retorno?orderId=77");
  // Nunca viajan la clave privada ni el secreto de integridad.
  assert.ok(!r.initPoint.includes("prv_test_xyz"));
  assert.ok(!r.initPoint.includes("test_integrity_s3cr3t"));
});

test("BLOCKED → WOMPI_RETRY_BLOCKED con el mensaje fijo y sin crear intento", async () => {
  const { deps, created } = fakeDeps({
    listAttempts: async () => [{ attemptNumber: 1, status: "PENDING", createdAt: ago(10) }],
  });
  const r = await ensureIntlWompiCheckout(ORDER, deps);
  assert.deepEqual(r, { ok: false, code: "WOMPI_RETRY_BLOCKED", error: WOMPI_RETRY_BLOCKED_MESSAGE, httpStatus: 409 });
  assert.equal(created.length, 0);
});

test("cobrador null → INTL_SALE_PAUSED", async () => {
  const { deps, created } = fakeDeps({ resolveCollector: async () => null });
  const r = await ensureIntlWompiCheckout(ORDER, deps);
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.equal(r.code, "INTL_SALE_PAUSED");
  assert.equal(r.httpStatus, 409);
  assert.equal(created.length, 0);
});

test("pedido PAID o con intento APPROVED → ALREADY_PAID", async () => {
  const a = await ensureIntlWompiCheckout({ ...ORDER, status: "PAID" }, fakeDeps().deps);
  assert.equal(!a.ok && a.code, "ALREADY_PAID");
  const b = await ensureIntlWompiCheckout(
    ORDER,
    fakeDeps({ listAttempts: async () => [{ attemptNumber: 1, status: "APPROVED", createdAt: ago(60) }] }).deps,
  );
  assert.equal(!b.ok && b.code, "ALREADY_PAID");
});

test("pedido que no es en pesos colombianos → INTL_SALE_PAUSED", async () => {
  const r = await ensureIntlWompiCheckout({ ...ORDER, currency: "MXN" }, fakeDeps().deps);
  assert.equal(!r.ok && r.code, "INTL_SALE_PAUSED");
});

test("dos clics a la vez: si la referencia ya existe (choque único), responde el bloqueo", async () => {
  const { deps } = fakeDeps({
    createAttempt: async () => {
      throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    },
  });
  const r = await ensureIntlWompiCheckout(ORDER, deps);
  assert.deepEqual(r, { ok: false, code: "WOMPI_RETRY_BLOCKED", error: WOMPI_RETRY_BLOCKED_MESSAGE, httpStatus: 409 });
});

test("otro error al crear el intento se propaga", async () => {
  const { deps } = fakeDeps({
    createAttempt: async () => {
      throw new Error("db caída");
    },
  });
  await assert.rejects(() => ensureIntlWompiCheckout(ORDER, deps), /db caída/);
});

test("cambiar de medio: ok, bloqueado, ya pagado o no disponible", () => {
  const options = [{ provider: "WOMPI_OWN" as const }, { provider: "MERCADOPAGO_OWN" as const }];
  assert.deepEqual(
    decideProviderSwitch({ orderStatus: "FAILED", attempts: [], options, provider: "MERCADOPAGO_OWN", now: NOW }),
    { ok: true, source: "MERCADO_PAGO" },
  );
  assert.deepEqual(
    decideProviderSwitch({ orderStatus: "PENDING", attempts: [], options, provider: "WOMPI_OWN", now: NOW }),
    { ok: true, source: "WOMPI" },
  );
  assert.deepEqual(
    decideProviderSwitch({
      orderStatus: "PENDING",
      attempts: [{ attemptNumber: 1, status: "PENDING", createdAt: ago(5) }],
      options,
      provider: "MERCADOPAGO_OWN",
      now: NOW,
    }),
    { ok: false, code: "WOMPI_RETRY_BLOCKED" },
  );
  assert.deepEqual(
    decideProviderSwitch({ orderStatus: "PAID", attempts: [], options, provider: "WOMPI_OWN", now: NOW }),
    { ok: false, code: "ALREADY_PAID" },
  );
  assert.deepEqual(
    decideProviderSwitch({
      orderStatus: "PENDING",
      attempts: [{ attemptNumber: 1, status: "APPROVED", createdAt: ago(50) }],
      options,
      provider: "WOMPI_OWN",
      now: NOW,
    }),
    { ok: false, code: "ALREADY_PAID" },
  );
  assert.deepEqual(
    decideProviderSwitch({
      orderStatus: "PENDING",
      attempts: [],
      options: [{ provider: "MERCADOPAGO_OWN" as const }],
      provider: "WOMPI_OWN",
      now: NOW,
    }),
    { ok: false, code: "NOT_AVAILABLE" },
  );
  assert.deepEqual(
    decideProviderSwitch({ orderStatus: "PENDING", attempts: [], options, provider: "PAYPAL_OWN", now: NOW }),
    { ok: false, code: "NOT_AVAILABLE" },
  );
});

// ── E: el medio del pedido ya no está disponible y queda una sola opción ──

test("reintento sin elegir medio: pedido de Wompi y Wompi desconectado, queda sólo Mercado Pago → cambia a Mercado Pago", () => {
  assert.deepEqual(
    decideAutoProviderSwitch({
      orderStatus: "FAILED",
      currentSource: "WOMPI",
      attempts: [{ attemptNumber: 1, status: "DECLINED", createdAt: ago(60) }],
      options: [{ provider: "MERCADOPAGO_OWN" as const }],
      now: NOW,
    }),
    { action: "SWITCH", provider: "MERCADOPAGO_OWN", source: "MERCADO_PAGO" },
  );
});

test("reintento sin elegir medio: pedido de Mercado Pago y queda sólo Wompi → cambia a Wompi", () => {
  assert.deepEqual(
    decideAutoProviderSwitch({
      orderStatus: "PENDING",
      currentSource: "MERCADO_PAGO",
      attempts: [],
      options: [{ provider: "WOMPI_OWN" as const }],
      now: NOW,
    }),
    { action: "SWITCH", provider: "WOMPI_OWN", source: "WOMPI" },
  );
});

test("reintento sin elegir medio: el medio sigue disponible, hay varias opciones o ninguna → no cambia", () => {
  const base = { orderStatus: "PENDING", attempts: [], now: NOW };
  assert.deepEqual(
    decideAutoProviderSwitch({ ...base, currentSource: "WOMPI", options: [{ provider: "WOMPI_OWN" as const }] }),
    { action: "KEEP" },
  );
  assert.deepEqual(
    decideAutoProviderSwitch({
      ...base,
      currentSource: "WOMPI",
      options: [{ provider: "PAYPAL_OWN" as const }, { provider: "MERCADOPAGO_OWN" as const }],
    }),
    { action: "KEEP" },
  );
  assert.deepEqual(decideAutoProviderSwitch({ ...base, currentSource: "WOMPI", options: [] }), { action: "KEEP" });
});

test("reintento sin elegir medio: respeta el freno de 30 minutos y el pedido pagado", () => {
  const options = [{ provider: "MERCADOPAGO_OWN" as const }];
  assert.deepEqual(
    decideAutoProviderSwitch({
      orderStatus: "PENDING",
      currentSource: "WOMPI",
      attempts: [{ attemptNumber: 1, status: "PENDING", createdAt: ago(5) }],
      options,
      now: NOW,
    }),
    { action: "KEEP" },
  );
  assert.deepEqual(
    decideAutoProviderSwitch({ orderStatus: "PAID", currentSource: "WOMPI", attempts: [], options, now: NOW }),
    { action: "KEEP" },
  );
});

// ── D: el freno del lado de Mercado Pago no puede romper el pago ──

test("si no se pueden leer los intentos de Wompi, el freno no bloquea el pago con Mercado Pago", async () => {
  const err = console.error;
  console.error = () => {};
  try {
    const blocked = await wompiAttemptBlocksOrder(77, {
      listAttempts: async () => {
        throw new Error('relation "ClfWompiAttempt" does not exist');
      },
      now: () => NOW,
    });
    assert.equal(blocked, false);
  } finally {
    console.error = err;
  }
  assert.equal(
    await wompiAttemptBlocksOrder(77, {
      listAttempts: async () => [{ attemptNumber: 1, status: "PENDING", createdAt: ago(5) }],
      now: () => NOW,
    }),
    true,
  );
});

// ── I: pedidos esperando al banco (no reciben «completá tu pago») ──

test("wompiOrdersWaitingForBank: sólo pedidos con un intento PENDING de menos de 48 h", async () => {
  let asked: { orderIds: number[]; since: Date } | null = null;
  const waiting = await wompiOrdersWaitingForBank([1, 2, 3], NOW, {
    findPendingOrderIds: async (orderIds, since) => {
      asked = { orderIds, since };
      return [2, 2];
    },
  });
  assert.deepEqual([...waiting], [2]);
  assert.deepEqual(asked!.orderIds, [1, 2, 3]);
  assert.equal(asked!.since.getTime(), NOW.getTime() - 48 * 60 * 60 * 1000);
});

test("wompiOrdersWaitingForBank: sin candidatos no consulta; si la consulta falla, no excluye a nadie", async () => {
  let calls = 0;
  const none = await wompiOrdersWaitingForBank([], NOW, {
    findPendingOrderIds: async () => {
      calls++;
      return [1];
    },
  });
  assert.equal(none.size, 0);
  assert.equal(calls, 0);
  const err = console.error;
  console.error = () => {};
  try {
    const broken = await wompiOrdersWaitingForBank([1], NOW, {
      findPendingOrderIds: async () => {
        throw new Error('relation "ClfWompiAttempt" does not exist');
      },
    });
    assert.equal(broken.size, 0);
  } finally {
    console.error = err;
  }
});
