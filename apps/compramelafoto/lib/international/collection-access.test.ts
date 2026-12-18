import test from "node:test";
import assert from "node:assert/strict";
import {
  accountsToDeactivate,
  latestAccountOfProvider,
  pendingWompiCutoff,
  resolveCollectionAccess,
  toCollectionAccountView,
  type CollectionAccess,
} from "./collection-access";
import { countryMismatchMessage } from "./collection-check";

type Available = Extract<CollectionAccess, { available: true }>;

function available(countryCode: string, wompiEnabled = false): Available {
  const access = resolveCollectionAccess({ enabled: true, countryCode, wompiEnabled });
  assert.equal(access.available, true);
  return access as Available;
}

const mpRow = {
  provider: "MERCADOPAGO_OWN",
  secretLast4: "1234",
  accountLabel: "FOTOGRAFO_MX",
  accountCountryCode: "MX" as string | null,
  connectedAt: new Date("2026-11-05T12:00:00.000Z"),
  lastCheckedAt: new Date("2026-11-05T12:30:00.000Z") as Date | null,
};

test("con el interruptor apagado no está disponible", () => {
  assert.deepEqual(resolveCollectionAccess({ enabled: false, countryCode: "MX" }), { available: false });
});

test("Argentina y sin país no están disponibles", () => {
  assert.deepEqual(resolveCollectionAccess({ enabled: true, countryCode: "AR" }), { available: false });
  assert.deepEqual(resolveCollectionAccess({ enabled: true, countryCode: null }), { available: false });
});

test("México usa Mercado Pago propio", () => {
  assert.deepEqual(resolveCollectionAccess({ enabled: true, countryCode: "MX" }), {
    available: true,
    provider: "MERCADOPAGO_OWN",
    providers: ["MERCADOPAGO_OWN"],
    countryCode: "MX",
    countryName: "México",
  });
});

test("Estados Unidos usa PayPal", () => {
  const access = available("US");
  assert.equal(access.provider, "PAYPAL_OWN");
  assert.equal(access.countryName, "Estados Unidos");
});

test("avisa si la cuenta es de un medio que no corresponde al país", () => {
  const view = toCollectionAccountView(mpRow, available("US"));
  assert.equal(
    view.warning,
    "La cuenta conectada es de Mercado Pago y no corresponde a Estados Unidos. Conectá la cuenta correcta.",
  );
});

test("avisa si la cuenta de Mercado Pago es de otro país", () => {
  const view = toCollectionAccountView({ ...mpRow, accountCountryCode: "BR" }, available("MX"));
  assert.equal(view.warning, countryMismatchMessage("MX", "BR"));
  assert.notEqual(view.warning, null);
});

test("sin diferencias no hay aviso y las fechas salen como texto", () => {
  const view = toCollectionAccountView(mpRow, available("MX"));
  assert.equal(view.warning, null);
  assert.equal(view.connectedAt, "2026-11-05T12:00:00.000Z");
  assert.equal(view.lastCheckedAt, "2026-11-05T12:30:00.000Z");
  assert.equal(view.secretLast4, "1234");
});

test("la vista no expone secretos ni el id de credencial", () => {
  const row = { ...mpRow, credentialId: "dnxcred_x", accessToken: "APP_USR-x", clientSecret: "s" };
  const keys = Object.keys(toCollectionAccountView(row, available("MX")));
  for (const forbidden of ["credentialId", "accessToken", "clientSecret"]) {
    assert.equal(keys.includes(forbidden), false, forbidden);
  }
});

test("medios disponibles por país", () => {
  const providers = (countryCode: string, wompiEnabled?: boolean) => {
    const a = resolveCollectionAccess({ enabled: true, countryCode, wompiEnabled });
    return a.available ? a.providers : null;
  };
  assert.deepEqual(providers("CO", true), ["MERCADOPAGO_OWN", "WOMPI_OWN"]);
  assert.deepEqual(providers("CO", false), ["MERCADOPAGO_OWN"]);
  assert.deepEqual(providers("CO"), ["MERCADOPAGO_OWN"]);
  assert.deepEqual(providers("PE", true), ["MERCADOPAGO_OWN"]);
  assert.deepEqual(providers("ES", true), ["PAYPAL_OWN"]);
});

test("una cuenta de Wompi en Colombia no tiene aviso", () => {
  const row = { ...mpRow, provider: "WOMPI_OWN", accountCountryCode: "CO" };
  const view = toCollectionAccountView(row, available("CO", true));
  assert.equal(view.provider, "WOMPI_OWN");
  assert.equal(view.warning, null);
});

test("una cuenta de Wompi en Perú avisa que no corresponde", () => {
  const row = { ...mpRow, provider: "WOMPI_OWN", accountCountryCode: "CO" };
  const view = toCollectionAccountView(row, available("PE", true));
  assert.match(view.warning ?? "", /no corresponde a Perú/);
});

test("al conectar Wompi solo se desactiva la cuenta del mismo medio", () => {
  const active = [
    { id: "a", provider: "MERCADOPAGO_OWN" },
    { id: "b", provider: "WOMPI_OWN" },
  ];
  assert.deepEqual(accountsToDeactivate(active, "WOMPI_OWN"), ["b"]);
  assert.deepEqual(accountsToDeactivate(active, "MERCADOPAGO_OWN"), ["a"]);
  assert.deepEqual(accountsToDeactivate(active, "PAYPAL_OWN"), []);
});

test("la cuenta de Mercado Pago se elige por medio y no por antigüedad", () => {
  const rows = [
    { id: "pp", provider: "PAYPAL_OWN", connectedAt: new Date("2026-01-01") },
    { id: "mp1", provider: "MERCADOPAGO_OWN", connectedAt: new Date("2026-02-01") },
    { id: "mp2", provider: "MERCADOPAGO_OWN", connectedAt: new Date("2026-03-01") },
    { id: "wo", provider: "WOMPI_OWN", connectedAt: new Date("2026-04-01") },
  ];
  assert.equal(latestAccountOfProvider(rows, "MERCADOPAGO_OWN")?.id, "mp2");
  assert.equal(latestAccountOfProvider(rows, "WOMPI_OWN")?.id, "wo");
  assert.equal(latestAccountOfProvider([rows[0]], "MERCADOPAGO_OWN"), null);
});

test("los pagos de Wompi pendientes cuentan desde 48 horas atrás", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  assert.equal(pendingWompiCutoff(now).toISOString(), "2026-12-15T12:00:00.000Z");
});
