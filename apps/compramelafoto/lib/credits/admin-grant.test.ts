import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAdminGrant } from "./admin-grant";

const now = new Date("2026-12-04T12:00:00Z");

test("bono válido: vence a los 12 meses por defecto", () => {
  const r = parseAdminGrant({ type: "BONUS", amountMinor: 200000, note: "premio sorteo" }, "ARS", now);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.grant.expiresAt.toISOString(), "2027-12-04T12:00:00.000Z");
});

test("rechaza tipo, monto, tope, meses y motivo inválidos", () => {
  const bad = [
    { type: "PURCHASE", amountMinor: 100, note: "abc" },
    { type: "BONUS", amountMinor: 0, note: "abc" },
    { type: "BONUS", amountMinor: -5, note: "abc" },
    { type: "BONUS", amountMinor: 20_001, note: "abc", currency: "USD" },
    { type: "BONUS", amountMinor: 100, months: 30, note: "abc" },
    { type: "COMPENSATION", amountMinor: 100, note: "" },
  ];
  for (const b of bad) {
    const r = parseAdminGrant(b, (b as { currency?: "USD" }).currency ?? "ARS", now);
    assert.equal(r.ok, false, JSON.stringify(b));
  }
});
