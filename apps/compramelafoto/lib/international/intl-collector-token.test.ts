import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveIntlCollectorToken, type ActiveCollectionAccount, type IntlCollectorTokenDeps } from "./intl-collector-token";
import type { IntlCollectionSecret } from "./collection-secret";

const cuentaMp: ActiveCollectionAccount = {
  id: "acc1",
  provider: "MERCADOPAGO_OWN",
  environment: "PROD",
  credentialId: "cred1",
};

function deps(opts: {
  account?: ActiveCollectionAccount | null;
  secret?: IntlCollectionSecret;
  env?: "TEST" | "PROD";
  decryptThrows?: boolean;
  calls?: string[];
}): IntlCollectorTokenDeps {
  return {
    getActiveAccount: async () => (opts.account === undefined ? cuentaMp : opts.account),
    decrypt: async (credentialId) => {
      opts.calls?.push(credentialId);
      if (opts.decryptThrows) throw new Error("bóveda caída");
      return opts.secret ?? { provider: "MERCADOPAGO_OWN", accessToken: "APP_USR-propia" };
    },
    environment: () => opts.env ?? "PROD",
  };
}

describe("resolveIntlCollectorToken", () => {
  it("devuelve el Access Token propio de Mercado Pago del fotógrafo", async () => {
    const calls: string[] = [];
    assert.equal(await resolveIntlCollectorToken(10, deps({ calls })), "APP_USR-propia");
    assert.deepEqual(calls, ["cred1"]);
  });

  it("sin cuenta propia no hay clave (no se usa la conexión de siempre)", async () => {
    assert.equal(await resolveIntlCollectorToken(10, deps({ account: null })), null);
  });

  it("una cuenta de PayPal no sirve para cobrar con Mercado Pago", async () => {
    const calls: string[] = [];
    const account = { ...cuentaMp, provider: "PAYPAL_OWN" as const };
    assert.equal(await resolveIntlCollectorToken(10, deps({ account, calls })), null);
    assert.deepEqual(calls, []);
  });

  it("una clave de prueba no se usa en producción", async () => {
    const account = { ...cuentaMp, environment: "TEST" as const };
    assert.equal(await resolveIntlCollectorToken(10, deps({ account, env: "PROD" })), null);
  });

  it("si el secreto guardado no es de Mercado Pago, no hay clave", async () => {
    const secret: IntlCollectionSecret = { provider: "PAYPAL_OWN", clientId: "x", clientSecret: "y" };
    assert.equal(await resolveIntlCollectorToken(10, deps({ secret })), null);
  });

  it("si falla la lectura, devuelve null sin tirar", async () => {
    assert.equal(await resolveIntlCollectorToken(10, deps({ decryptThrows: true })), null);
  });

  it("sin fotógrafo no hay clave", async () => {
    assert.equal(await resolveIntlCollectorToken(null, deps({})), null);
  });
});
