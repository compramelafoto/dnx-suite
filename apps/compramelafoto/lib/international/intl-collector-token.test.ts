import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  activeIntlProviders,
  resolveIntlCollectorToken,
  resolveIntlCollectors,
  resolveWompiCollectorByAccountId,
  type ActiveCollectionAccount,
  type IntlCollectorTokenDeps,
  type WompiCollectorByIdDeps,
} from "./intl-collector-token";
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

const cuentaWompi: ActiveCollectionAccount = {
  id: "acc2",
  provider: "WOMPI_OWN",
  environment: "PROD",
  credentialId: "cred2",
};
const secretoWompi: IntlCollectionSecret = {
  provider: "WOMPI_OWN",
  publicKey: "pub_prod_x",
  privateKey: "prv_prod_x",
  integritySecret: "prod_integrity_x",
};

function depsVarias(opts: {
  accounts: ActiveCollectionAccount[];
  wompiEnabled?: boolean;
  env?: "TEST" | "PROD";
  failFor?: string;
  calls?: string[];
}): IntlCollectorTokenDeps {
  return {
    getActiveAccounts: async () => opts.accounts,
    decrypt: async (credentialId) => {
      opts.calls?.push(credentialId);
      if (credentialId === opts.failFor) throw new Error("bóveda caída");
      if (credentialId === "cred2") return secretoWompi;
      return { provider: "MERCADOPAGO_OWN", accessToken: "APP_USR-propia" };
    },
    environment: () => opts.env ?? "PROD",
    wompiEnabled: () => opts.wompiEnabled ?? true,
  };
}

describe("resolveIntlCollectors", () => {
  it("con Mercado Pago y Wompi activos y Wompi encendido: dos cobradores, Wompi primero", async () => {
    const collectors = await resolveIntlCollectors(10, depsVarias({ accounts: [cuentaMp, cuentaWompi] }));
    assert.deepEqual(collectors, [
      { provider: "WOMPI_OWN", accountId: "acc2", environment: "PROD", secret: secretoWompi },
      { provider: "MERCADOPAGO_OWN", accountId: "acc1", accessToken: "APP_USR-propia" },
    ]);
  });

  it("con Wompi apagado: solo Mercado Pago (y la clave de Wompi ni se descifra)", async () => {
    const calls: string[] = [];
    const collectors = await resolveIntlCollectors(
      10,
      depsVarias({ accounts: [cuentaMp, cuentaWompi], wompiEnabled: false, calls }),
    );
    assert.deepEqual(collectors, [{ provider: "MERCADOPAGO_OWN", accountId: "acc1", accessToken: "APP_USR-propia" }]);
    assert.deepEqual(calls, ["cred1"]);
  });

  it("si falla una cuenta, se omite esa y sigue la otra", async () => {
    const collectors = await resolveIntlCollectors(10, depsVarias({ accounts: [cuentaMp, cuentaWompi], failFor: "cred2" }));
    assert.deepEqual(collectors.map((c) => c.provider), ["MERCADOPAGO_OWN"]);
  });

  it("una cuenta de otro entorno no cobra", async () => {
    const wompiTest = { ...cuentaWompi, environment: "TEST" as const };
    const collectors = await resolveIntlCollectors(10, depsVarias({ accounts: [cuentaMp, wompiTest] }));
    assert.deepEqual(collectors.map((c) => c.provider), ["MERCADOPAGO_OWN"]);
  });

  it("PayPal no es cobrador de pedidos", async () => {
    const paypal = { ...cuentaMp, id: "acc3", provider: "PAYPAL_OWN" as const, credentialId: "cred3" };
    const collectors = await resolveIntlCollectors(10, depsVarias({ accounts: [paypal] }));
    assert.deepEqual(collectors, []);
  });

  it("sin fotógrafo, o si falla la lectura de cuentas, no hay cobradores (nunca tira)", async () => {
    assert.deepEqual(await resolveIntlCollectors(null, depsVarias({ accounts: [cuentaMp] })), []);
    const rota: IntlCollectorTokenDeps = {
      ...depsVarias({ accounts: [] }),
      getActiveAccounts: async () => {
        throw new Error("base caída");
      },
    };
    assert.deepEqual(await resolveIntlCollectors(10, rota), []);
  });

  it("resolveIntlCollectorToken con solo Wompi devuelve null", async () => {
    assert.equal(await resolveIntlCollectorToken(10, depsVarias({ accounts: [cuentaWompi] })), null);
  });

  it("resolveIntlCollectorToken con los dos devuelve la clave de Mercado Pago sin descifrar la de Wompi", async () => {
    const calls: string[] = [];
    assert.equal(
      await resolveIntlCollectorToken(10, depsVarias({ accounts: [cuentaWompi, cuentaMp], calls })),
      "APP_USR-propia",
    );
    assert.deepEqual(calls, ["cred1"]);
  });
});

describe("activeIntlProviders (sin descifrar)", () => {
  it("lista los medios que cobran, con la misma regla de entorno e interruptor", () => {
    assert.deepEqual(activeIntlProviders([cuentaMp, cuentaWompi], "PROD", true), ["WOMPI_OWN", "MERCADOPAGO_OWN"]);
    assert.deepEqual(activeIntlProviders([cuentaMp, cuentaWompi], "PROD", false), ["MERCADOPAGO_OWN"]);
    assert.deepEqual(activeIntlProviders([cuentaMp, cuentaWompi], "TEST", true), []);
  });
});

describe("resolveWompiCollectorByAccountId", () => {
  function depsPorId(opts: {
    account: (ActiveCollectionAccount & { status: string }) | null;
    env?: "TEST" | "PROD";
    decryptThrows?: boolean;
  }): WompiCollectorByIdDeps {
    return {
      getAccountById: async () => opts.account,
      decrypt: async () => {
        if (opts.decryptThrows) throw new Error("bóveda caída");
        return secretoWompi;
      },
      environment: () => opts.env ?? "PROD",
    };
  }

  it("lee la cuenta aunque esté INACTIVE (pedidos ya creados se siguen confirmando)", async () => {
    const c = await resolveWompiCollectorByAccountId("acc2", depsPorId({ account: { ...cuentaWompi, status: "INACTIVE" } }));
    assert.deepEqual(c, { provider: "WOMPI_OWN", accountId: "acc2", environment: "PROD", secret: secretoWompi });
  });

  it("no depende del interruptor de Wompi", async () => {
    const prev = process.env.CLF_INTL_WOMPI_ENABLED;
    process.env.CLF_INTL_WOMPI_ENABLED = "false";
    try {
      const c = await resolveWompiCollectorByAccountId("acc2", depsPorId({ account: { ...cuentaWompi, status: "ACTIVE" } }));
      assert.equal(c?.provider, "WOMPI_OWN");
    } finally {
      if (prev === undefined) delete process.env.CLF_INTL_WOMPI_ENABLED;
      else process.env.CLF_INTL_WOMPI_ENABLED = prev;
    }
  });

  it("otro entorno, otro medio, cuenta inexistente o error → null", async () => {
    assert.equal(
      await resolveWompiCollectorByAccountId("acc2", depsPorId({ account: { ...cuentaWompi, status: "ACTIVE" }, env: "TEST" })),
      null,
    );
    assert.equal(await resolveWompiCollectorByAccountId("acc1", depsPorId({ account: { ...cuentaMp, status: "ACTIVE" } })), null);
    assert.equal(await resolveWompiCollectorByAccountId("nada", depsPorId({ account: null })), null);
    assert.equal(
      await resolveWompiCollectorByAccountId(
        "acc2",
        depsPorId({ account: { ...cuentaWompi, status: "ACTIVE" }, decryptThrows: true }),
      ),
      null,
    );
  });
});
