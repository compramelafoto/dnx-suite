import { test } from "node:test";
import assert from "node:assert/strict";
import { creditMovementLabel, formatCredits } from "./labels";
import { creditsEnabled, earnedExpiry } from "./config";

const norm = (s: string) => s.replace(/\s/g, " ");

test("montos: pesos sin centavos si son enteros, dólares con centavos", () => {
  assert.equal(norm(formatCredits(150000, "ARS")), "$ 1.500");
  assert.equal(norm(formatCredits(150050, "ARS")), "$ 1.500,50");
  assert.match(norm(formatCredits(1500, "USD")), /US\$ 15,00/);
});

test("etiqueta de movimiento: tipo, motivo y monto con signo; las notas con datos no se muestran", () => {
  assert.equal(
    norm(creditMovementLabel({ type: "BONUS", currency: "ARS", amountMinor: 200000, orderId: null, note: "premio del sorteo" })),
    "Bono: premio del sorteo (+ $ 2.000)",
  );
  assert.equal(
    norm(creditMovementLabel({ type: "PURCHASE", currency: "ARS", amountMinor: 100000, orderId: null, note: '{"paid":1}' })),
    "Compra de créditos (+ $ 1.000)",
  );
  assert.equal(
    norm(creditMovementLabel({ type: "COMMISSION", currency: "ARS", amountMinor: -5000, orderId: 7, note: null })),
    "Comisión de venta pedido #7 (− $ 50)",
  );
});

test("llave CLF_CREDITS_ENABLED apagada por defecto", () => {
  assert.equal(creditsEnabled({}), false);
  assert.equal(creditsEnabled({ CLF_CREDITS_ENABLED: "1" }), true);
  assert.equal(creditsEnabled({ CLF_CREDITS_ENABLED: "true" }), true);
  assert.equal(creditsEnabled({ CLF_CREDITS_ENABLED: "no" }), false);
});

test("vencimiento a 12 meses, sin pasarse de fin de mes", () => {
  assert.equal(earnedExpiry(new Date("2026-12-04T15:00:00Z")).toISOString(), "2027-12-04T15:00:00.000Z");
  assert.equal(earnedExpiry(new Date("2027-01-31T10:00:00Z"), 1).toISOString(), "2027-02-28T10:00:00.000Z");
});
