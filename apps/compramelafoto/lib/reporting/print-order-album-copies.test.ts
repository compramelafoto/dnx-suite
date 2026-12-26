import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { computePhotographerSalesRanking } from "@/lib/admin/photographer-weekly-sales";
import { computeSalesDailyAvgByMonth } from "@/lib/admin/sales-daily-avg-by-month";
import { computeSalesPeakHoursStudy } from "@/lib/admin/sales-peak-hours-study";
import { standalonePrintOrderWhere } from "@/lib/reporting/print-order-album-copies";

/** Pedido de álbum de $1.000 (400 digital + 600 impreso), su copia de $600 y una impresión suelta de $50. */
const createdAt = new Date();
const prints = [
  { id: 1, createdAt, total: 600, orderType: "PRINT", photographerId: 7, tags: ["ALBUM_ORDER:10"] },
  { id: 2, createdAt, total: 50, orderType: "PRINT", photographerId: 7, tags: ["otra"] },
];
const album = {
  createdAt,
  totalCents: 1000,
  album: { userId: 7 },
  items: [
    { subtotalCents: 400, productType: "DIGITAL" },
    { subtotalCents: 600, productType: "PRINT" },
  ],
};

const consultas: string[] = [];
const prisma = {
  $queryRaw: async (q: { sql: string }) => {
    consultas.push(q.sql);
    return prints.filter((p) => !p.tags.some((t) => t.startsWith("ALBUM_ORDER:"))).map(({ id }) => ({ id }));
  },
  printOrder: {
    findMany: async ({ where }: { where: { AND?: [{ id: { in: number[] } }] } }) =>
      prints.filter((p) => !where.AND || where.AND[0].id.in.includes(p.id)),
  },
  order: { findMany: async () => [album] },
  user: { findMany: async () => [{ id: 7, name: "Ana", email: "ana@example.test" }] },
} as unknown as PrismaClient;

test("el filtro deja sólo las impresiones sueltas y no pisa un filtro por id", async () => {
  const where = { id: 5, ...(await standalonePrintOrderWhere(prisma)) };
  assert.deepEqual(where, { id: 5, AND: [{ id: { in: [2] } }] });
  assert.match(consultas[0], /NOT EXISTS[\s\S]*starts_with\(tag, 'ALBUM_ORDER:'\)/);
});

test("la copia de impresión no se cuenta como otra venta", async () => {
  const [ranking, horas, meses] = await Promise.all([
    computePhotographerSalesRanking(prisma),
    computeSalesPeakHoursStudy(prisma),
    computeSalesDailyAvgByMonth(prisma, 1),
  ]);
  assert.equal(ranking[0].totalAmount, 1050);
  assert.equal(horas.byHour.reduce((n, h) => n + h.revenue, 0), 1050);
  assert.equal(horas.byHour.reduce((n, h) => n + h.orderCount, 0), 2);
  assert.equal(meses[0].digitalDailyAvg, Math.round(400 / meses[0].daysInMonth));
  assert.equal(meses[0].printDailyAvg, Math.round(650 / meses[0].daysInMonth));
});
