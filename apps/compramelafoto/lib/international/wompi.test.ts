import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  buildWompiCheckoutUrl,
  checkWompiPrivateKey,
  findWompiTransactionsByReference,
  getWompiMerchant,
  getWompiTransaction,
  wompiApiBase,
  wompiIntegritySignature,
} from "./wompi";

const json = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("wompiApiBase: producción y pruebas", () => {
  assert.equal(wompiApiBase("PROD"), "https://production.wompi.co/v1");
  assert.equal(wompiApiBase("TEST"), "https://sandbox.wompi.co/v1");
});

test("wompiIntegritySignature: SHA-256 de referencia+monto+moneda+secreto", () => {
  const expected = createHash("sha256").update("CLF-12-1" + "5000000" + "COP" + "prod_integrity_abc").digest("hex");
  assert.equal(
    wompiIntegritySignature({ reference: "CLF-12-1", amountInCents: 5000000, currency: "COP", integritySecret: "prod_integrity_abc" }),
    expected,
  );
  assert.match(expected, /^[0-9a-f]{64}$/);
});

test("buildWompiCheckoutUrl: trae los parámetros del Web Checkout", () => {
  const url = new URL(
    buildWompiCheckoutUrl({
      publicKey: "pub_prod_x",
      reference: "CLF-12-1",
      amountInCents: 5000000,
      signature: "abc",
      redirectUrl: "https://www.compramelafoto.com/x?a=1&b=2",
    }),
  );
  assert.equal(url.origin + url.pathname, "https://checkout.wompi.co/p/");
  assert.equal(url.searchParams.get("public-key"), "pub_prod_x");
  assert.equal(url.searchParams.get("currency"), "COP");
  assert.equal(url.searchParams.get("amount-in-cents"), "5000000");
  assert.equal(url.searchParams.get("reference"), "CLF-12-1");
  assert.equal(url.searchParams.get("signature:integrity"), "abc");
  assert.equal(url.searchParams.get("redirect-url"), "https://www.compramelafoto.com/x?a=1&b=2");
});

const tx = { id: "1-2-3", reference: "R1", status: "APPROVED", amount_in_cents: 5000000, currency: "COP" };

test("getWompiTransaction: 200 se mapea; 404 es null; red lanza", async () => {
  let called: { url: string; auth: string | null } | null = null;
  const spy = (async (url: string, init?: RequestInit) => {
    called = { url, auth: new Headers(init?.headers).get("authorization") };
    return new Response(JSON.stringify({ data: tx }), { status: 200 });
  }) as unknown as typeof fetch;
  const ok = await getWompiTransaction("1-2-3", { env: "TEST", privateKey: "prv_test_y" }, spy);
  assert.deepEqual(ok, { id: "1-2-3", reference: "R1", status: "APPROVED", amountInCents: 5000000, currency: "COP" });
  assert.equal(called!.url, "https://sandbox.wompi.co/v1/transactions/1-2-3");
  assert.equal(called!.auth, "Bearer prv_test_y");
  assert.equal(await getWompiTransaction("x", { env: "PROD", privateKey: "prv_prod_p" }, json(404, {})), null);
  await assert.rejects(
    getWompiTransaction("x", { env: "PROD", privateKey: "prv_prod_p" }, (async () => { throw new Error("red"); }) as unknown as typeof fetch),
  );
  await assert.rejects(getWompiTransaction("x", { env: "PROD", privateKey: "prv_prod_p" }, json(500, {})));
});

test("getWompiTransaction: respuestas ilegibles o sin datos lanzan, 401 lanza", async () => {
  const p = { env: "PROD" as const, privateKey: "prv_prod_p" };
  const raw = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;
  await assert.rejects(getWompiTransaction("x", p, raw(200, "<html>no es json</html>")));
  await assert.rejects(getWompiTransaction("x", p, json(200, {})));
  await assert.rejects(getWompiTransaction("x", p, json(401, {})));
});

test("findWompiTransactionsByReference: 200 sin datos o ilegible lanza", async () => {
  const p = { env: "PROD" as const, privateKey: "prv_prod_p" };
  await assert.rejects(findWompiTransactionsByReference("R", p, json(200, {})));
  await assert.rejects(
    findWompiTransactionsByReference("R", p, (async () => new Response("nope", { status: 200 })) as unknown as typeof fetch),
  );
});

test("findWompiTransactionsByReference: lista con clave privada", async () => {
  let called: { url: string; auth: string | null } | null = null;
  const spy = (async (url: string, init?: RequestInit) => {
    called = { url, auth: new Headers(init?.headers).get("authorization") };
    return new Response(JSON.stringify({ data: [tx, { ...tx, id: "9", status: "RARO" }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const list = await findWompiTransactionsByReference("R 1", { env: "PROD", privateKey: "prv_prod_z" }, spy);
  assert.equal(list.length, 2);
  assert.equal(list[0].amountInCents, 5000000);
  assert.equal(list[1].status, "PENDING");
  assert.equal(called!.url, "https://production.wompi.co/v1/transactions?reference=R%201");
  assert.equal(called!.auth, "Bearer prv_prod_z");
  assert.deepEqual(await findWompiTransactionsByReference("R", { env: "PROD", privateKey: "k" }, json(200, { data: [] })), []);
  await assert.rejects(findWompiTransactionsByReference("R", { env: "PROD", privateKey: "k" }, json(401, {})));
});

test("getWompiMerchant", async () => {
  assert.deepEqual(await getWompiMerchant("pub_test_x", "TEST", json(200, { data: { name: "Foto SAS" } })), { ok: true, name: "Foto SAS" });
  for (const s of [401, 404, 422]) {
    assert.deepEqual(await getWompiMerchant("k", "TEST", json(s, {})), { ok: false, reason: "INVALID_CREDENTIALS" });
  }
  assert.deepEqual(await getWompiMerchant("k", "TEST", json(500, {})), { ok: false, reason: "PROVIDER_UNAVAILABLE" });
  assert.deepEqual(
    await getWompiMerchant("k", "TEST", (async () => { throw new Error("x"); }) as unknown as typeof fetch),
    { ok: false, reason: "PROVIDER_UNAVAILABLE" },
  );
});

test("checkWompiPrivateKey: una clave que no empieza con prv_ es INVALID sin llamar a la red", async () => {
  let calls = 0;
  const spy = (async () => { calls++; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
  assert.equal(await checkWompiPrivateKey("pub_test_x", "TEST", spy), "INVALID");
  assert.equal(calls, 0);
});

test("checkWompiPrivateKey", async () => {
  assert.equal(await checkWompiPrivateKey("prv_test_x", "TEST", json(200, { data: [] })), "OK");
  assert.equal(await checkWompiPrivateKey("prv_test_k", "TEST", json(401, {})), "INVALID");
  assert.equal(await checkWompiPrivateKey("prv_test_k", "TEST", json(500, {})), "UNAVAILABLE");
  assert.equal(
    await checkWompiPrivateKey("prv_test_k", "TEST", (async () => { throw new Error("x"); }) as unknown as typeof fetch),
    "UNAVAILABLE",
  );
});
