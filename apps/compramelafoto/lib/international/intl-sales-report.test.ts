import test from "node:test";
import assert from "node:assert/strict";
import {
  buildIntlSalesReport,
  intlSalesRange,
  localStoredToUsdCents,
  parseIntlSalesPeriod,
} from "./intl-sales-report";

const d = (s: string) => new Date(s);

test("pasa moneda local a centavos de USD", () => {
  // 115.000 COP (guardado con centavos) a 4.000 COP por dólar = 28,75 USD
  assert.equal(localStoredToUsdCents(11_500_000, "COP", 4000), 2875);
  // 23.000 CLP (sin decimales) a 920 = 25 USD
  assert.equal(localStoredToUsdCents(23_000, "CLP", 920), 2500);
  // 575,00 MXN guardado en centavos a 18,4 = 31,25 USD
  assert.equal(localStoredToUsdCents(57_500, "MXN", 18.4), 3125);
  assert.equal(localStoredToUsdCents(100, "MXN", 0), 0);
});

test("arma totales, países, fotógrafos y adelantos", () => {
  const r = buildIntlSalesReport({
    orders: [
      { id: 1, currency: "COP", totalStored: 11_500_000, createdAt: d("2026-12-02T15:00:00Z"), ownerUserId: 10 },
      { id: 2, currency: "COP", totalStored: 23_000_000, createdAt: d("2026-12-03T15:00:00Z"), ownerUserId: 10 },
      { id: 3, currency: "CLP", totalStored: 23_000, createdAt: d("2026-11-20T15:00:00Z"), ownerUserId: 20 },
      { id: 4, currency: "MXN", totalStored: 57_500, createdAt: d("2026-12-05T15:00:00Z"), ownerUserId: 30 },
    ],
    movements: [
      { userId: 10, type: "ADVANCE", amountMinor: 2500, orderId: null, fxUnitsPerUsd: null, note: null, createdAt: d("2026-12-01") },
      { userId: 20, type: "ADVANCE", amountMinor: 2500, orderId: null, fxUnitsPerUsd: null, note: null, createdAt: d("2026-12-01") },
      { userId: 10, type: "COMMISSION", amountMinor: -375, orderId: 1, fxUnitsPerUsd: "4000", note: null, createdAt: d("2026-12-02") },
      { userId: 10, type: "COMMISSION", amountMinor: -750, orderId: 2, fxUnitsPerUsd: "4000", note: null, createdAt: d("2026-12-03") },
      { userId: 20, type: "COMMISSION", amountMinor: -326, orderId: 3, fxUnitsPerUsd: "920", note: null, createdAt: d("2026-11-20") },
      { userId: 10, type: "PURCHASE", amountMinor: 2500, orderId: null, fxUnitsPerUsd: null, note: '{"paidUsdCents":5000}', createdAt: d("2026-12-04") },
      { userId: 10, type: "ADVANCE_REPAID", amountMinor: 0, orderId: null, fxUnitsPerUsd: null, note: '{"repaidUsdCents":2500}', createdAt: d("2026-12-04") },
      { userId: 30, type: "ADJUSTMENT", amountMinor: 1000, orderId: null, fxUnitsPerUsd: null, note: "bono", createdAt: d("2026-12-04") },
    ],
    owners: [
      { id: 10, name: "Ana", email: "a@x", countryCode: "CO" },
      { id: 20, name: null, email: "b@x", countryCode: "CL" },
      { id: 30, name: "Dani", email: "c@x", countryCode: null },
    ],
    latestUnitsPerUsd: { MXN: 18.4 },
  });

  assert.equal(r.orders, 4);
  assert.equal(r.salesUsdCents, 2875 + 5750 + 2500 + 3125);
  assert.equal(r.commissionUsdCents, 375 + 750 + 326);
  assert.equal(r.advancesGivenUsdCents, 5000);
  assert.equal(r.advancesCount, 2);
  assert.equal(r.advancesRepaidUsdCents, 2500);
  assert.equal(r.topupsPaidUsdCents, 5000);
  assert.equal(r.topupsCount, 1);
  assert.equal(r.adjustmentsUsdCents, 1000);
  // El pedido mexicano no tiene comisión: queda para revisar, valuado con la cotización actual.
  assert.deepEqual(r.ordersWithoutCommission, [4]);

  assert.deepEqual(
    r.byCountry.map((c) => [c.label, c.orders, c.localCurrency, c.localStored, c.salesUsdCents]),
    [
      ["Colombia", 2, "COP", 34_500_000, 8625],
      ["Sin país (MXN)", 1, "MXN", 57_500, 3125],
      ["Chile", 1, "CLP", 23_000, 2500],
    ],
  );
  assert.equal(r.byPhotographer[0].label, "#10 · Ana");
  assert.equal(r.byPhotographer.find((p) => p.key === "20")?.label, "#20 · b@x");
  assert.deepEqual(r.byMonth.map((m) => [m.key, m.orders]), [["2026-12", 3], ["2026-11", 1]]);
});

test("un fotógrafo con ventas en dos monedas no muestra un total local mezclado", () => {
  const r = buildIntlSalesReport({
    orders: [
      { id: 1, currency: "COP", totalStored: 400_000, createdAt: d("2026-12-02"), ownerUserId: 10 },
      { id: 2, currency: "USD", totalStored: 100, createdAt: d("2026-12-02"), ownerUserId: 10 },
    ],
    movements: [],
    owners: [{ id: 10, name: "Ana", email: "a@x", countryCode: "CO" }],
    latestUnitsPerUsd: { COP: 4000, USD: 1 },
  });
  assert.equal(r.byPhotographer[0].localStored, null);
  assert.equal(r.byPhotographer[0].salesUsdCents, 200);
});

test("períodos en hora argentina", () => {
  const now = d("2026-12-11T12:00:00Z");
  assert.equal(parseIntlSalesPeriod("cualquiera"), "mes");
  assert.deepEqual(intlSalesRange("mes", now), { from: d("2026-12-01T03:00:00Z"), to: null });
  assert.deepEqual(intlSalesRange("mes-anterior", now), {
    from: d("2026-11-01T03:00:00Z"),
    to: d("2026-12-01T03:00:00Z"),
  });
  // Enero: el mes anterior es diciembre del año pasado.
  assert.deepEqual(intlSalesRange("mes-anterior", d("2027-01-15T12:00:00Z")).from, d("2026-12-01T03:00:00Z"));
  // El 1° a la madrugada argentina todavía es el mes anterior.
  assert.deepEqual(intlSalesRange("mes", d("2026-12-01T02:00:00Z")).from, d("2026-11-01T03:00:00Z"));
  assert.deepEqual(intlSalesRange("todo", now), { from: null, to: null });
});
