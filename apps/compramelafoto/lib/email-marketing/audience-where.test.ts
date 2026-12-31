import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAudienceWhere } from "./audience-where";

test("sólo entran cuentas que aceptaron novedades y no se dieron de baja", () => {
  assert.deepEqual(buildAudienceWhere({}), {
    marketingOptIn: true,
    unsubscribedAt: null,
    role: { in: ["PHOTOGRAPHER", "LAB", "CUSTOMER"] },
  });
});

test("no filtra por correo vacío: User.email es obligatorio y Prisma rechaza la consulta", () => {
  assert.equal("email" in buildAudienceWhere({ roles: ["CLIENT"], isVerifiedEmail: true }), false);
});

test("los clientes del panel son el rol CUSTOMER", () => {
  assert.deepEqual(buildAudienceWhere({ roles: ["CLIENT"] }).role, { in: ["CUSTOMER"] });
});

test("cada filtro opcional se suma sin tocar el permiso ni la baja", () => {
  const where = buildAudienceWhere({
    roles: ["PHOTOGRAPHER"],
    country: "Argentina",
    province: "Santa Fe",
    isActive: true,
    isVerifiedEmail: true,
    hasOrders: true,
    createdAtFrom: "2026-01-01T00:00:00.000Z",
    lastLoginAtTo: "2026-12-01T00:00:00.000Z",
  });
  assert.deepEqual(where, {
    marketingOptIn: true,
    unsubscribedAt: null,
    role: { in: ["PHOTOGRAPHER"] },
    country: "Argentina",
    province: "Santa Fe",
    blockedAt: null,
    emailVerifiedAt: { not: null },
    createdAt: { gte: new Date("2026-01-01T00:00:00.000Z") },
    lastLoginAt: { lte: new Date("2026-12-01T00:00:00.000Z") },
    OR: [{ buyerOrders: { some: {} } }, { clientOrders: { some: {} } }],
  });
});
