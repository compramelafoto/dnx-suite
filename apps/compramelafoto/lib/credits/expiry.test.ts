import { test } from "node:test";
import assert from "node:assert/strict";
import { planExpiryWarnings } from "./expiry";
import type { CreditMovementLike } from "./ledger";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const mv = (p: Partial<CreditMovementLike> & { amountMinor: number; type: string }): CreditMovementLike => ({
  currency: "ARS",
  bucket: "EARNED",
  expiresAt: null,
  createdAt: d("2026-01-01"),
  note: null,
  ...p,
});

test("avisa sólo lo que vence en los próximos 30 días y le queda saldo", () => {
  const movements = [
    mv({ id: "pronto", type: "BONUS", amountMinor: 1000, expiresAt: d("2026-12-20") }),
    mv({ id: "lejos", type: "BONUS", amountMinor: 1000, expiresAt: d("2027-06-01") }),
    mv({ id: "vencido", type: "BONUS", amountMinor: 1000, expiresAt: d("2026-12-01") }),
    mv({ type: "SERVICE", bucket: "PURCHASED", amountMinor: -1400 }),
  ];
  // El consumo de 1400 se lleva primero "vencido" (1000) y 400 de "pronto".
  assert.deepEqual(planExpiryWarnings(movements, d("2026-12-04")), [
    { lotId: "pronto", amountMinor: 600, expiresAt: d("2026-12-20") },
  ]);
});
