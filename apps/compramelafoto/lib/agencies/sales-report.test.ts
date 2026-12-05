import { describe, expect, it } from "vitest";
import { allocateProportionally, buildSalesReport, parseArgentinaDateRange, type ReportOrder } from "./sales-report";

const OWNER = 943;
const ANA = 10;
const BETO = 11;

const people = [
  { userId: OWNER, name: "Diego", commissionBps: 0 },
  { userId: ANA, name: "Ana", commissionBps: 3000 },
  { userId: BETO, name: "Beto", commissionBps: 2500 },
];

function order(id: number, total: number, fee: number, items: ReportOrder["items"]): ReportOrder {
  return { id, createdAt: new Date("2026-12-10T15:00:00Z"), albumId: 1806, totalCents: total, platformCommissionCents: fee, items };
}

describe("allocateProportionally", () => {
  it("reparte sin perder pesos", () => {
    const parts = allocateProportionally(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(parts).toEqual([34, 33, 33]);
  });
  it("con pesos en cero reparte en partes iguales", () => {
    expect(allocateProportionally(10, [0, 0])).toEqual([5, 5]);
  });
  it("respeta la proporción", () => {
    expect(allocateProportionally(84500, [7475, 7475 * 12])).toEqual([6500, 78000]);
  });
});

describe("buildSalesReport", () => {
  it("separa por autor y calcula lo que hay que pagarle a cada uno", () => {
    // El cliente paga 13 fotos a $7.475 = $97.175; recargo 15 % = $12.675; a la agencia le quedan $84.500.
    const items = Array.from({ length: 13 }, (_, i) => ({
      photoId: 100 + i,
      authorUserId: i < 10 ? ANA : BETO,
      subtotalCents: 7475,
      productType: "DIGITAL",
    }));
    const r = buildSalesReport({
      ownerUserId: OWNER,
      people,
      orders: [order(1, 97175, 12675, items)],
      uploadsByUser: new Map([[ANA, 500], [BETO, 300]]),
    });
    const ana = r.rows.find((x) => x.userId === ANA)!;
    const beto = r.rows.find((x) => x.userId === BETO)!;
    expect(ana.photosSold).toBe(10);
    expect(ana.paidByClientsCents).toBe(74750);
    expect(ana.digitalNetCents).toBe(65000);
    expect(ana.payableCents).toBe(19500); // 30 % de 65.000
    expect(beto.digitalNetCents).toBe(19500);
    expect(beto.payableCents).toBe(4875); // 25 % de 19.500
    expect(ana.photosUploaded).toBe(500);
    expect(r.totals).toEqual({
      orders: 1,
      paidByClientsCents: 97175,
      platformCommissionCents: 12675,
      agencyNetCents: 84500,
      payableCents: 24375,
      autoPaidCents: 0,
      pendingCents: 24375,
    });
  });

  it("las fotos del dueño no generan pago y las impresiones no suman a lo que se paga", () => {
    const r = buildSalesReport({
      ownerUserId: OWNER,
      people,
      orders: [
        order(2, 21447, 2797, [
          { photoId: 1, authorUserId: OWNER, subtotalCents: 3737, productType: "DIGITAL" },
          { photoId: 2, authorUserId: ANA, subtotalCents: 8855, productType: "PRINT" },
          { photoId: 2, authorUserId: ANA, subtotalCents: 8855, productType: "DIGITAL" },
        ]),
      ],
      uploadsByUser: new Map(),
    });
    const owner = r.rows.find((x) => x.userId === OWNER)!;
    const ana = r.rows.find((x) => x.userId === ANA)!;
    expect(owner.isOwner).toBe(true);
    expect(owner.payableCents).toBe(0);
    expect(ana.printLines).toBe(1);
    expect(ana.digitalLines).toBe(1);
    expect(ana.photosSold).toBe(1);
    expect(ana.orders).toBe(1);
    expect(ana.payableCents).toBe(Math.round((ana.digitalNetCents * 3000) / 10_000));
  });

  it("muestra a todo el equipo aunque no haya vendido", () => {
    const r = buildSalesReport({ ownerUserId: OWNER, people, orders: [], uploadsByUser: new Map() });
    expect(r.rows.map((x) => x.name).sort()).toEqual(["Ana", "Beto", "Diego"]);
    expect(r.totals.payableCents).toBe(0);
  });

  it("un autor que ya no está en el equipo igual aparece con su venta", () => {
    const r = buildSalesReport({
      ownerUserId: OWNER,
      people,
      orders: [order(3, 7475, 975, [{ photoId: 9, authorUserId: 99, subtotalCents: 7475, productType: "DIGITAL" }])],
      uploadsByUser: new Map(),
    });
    const ex = r.rows.find((x) => x.userId === 99)!;
    expect(ex.name).toBe("Fotógrafo #99");
    expect(ex.digitalNetCents).toBe(6500);
    expect(ex.payableCents).toBe(0);
  });
});

describe("parseArgentinaDateRange", () => {
  it("usa los últimos 30 días hasta hoy en Argentina", () => {
    const r = parseArgentinaDateRange(null, null, new Date("2026-12-06T02:00:00Z")); // 05/12 23:00 en Argentina
    expect(r.hasta).toBe("2026-12-05");
    expect(r.desde).toBe("2026-11-06");
    expect(r.from.toISOString()).toBe("2026-11-06T03:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-06T03:00:00.000Z");
  });
  it("da vuelta un rango invertido", () => {
    const r = parseArgentinaDateRange("2026-12-10", "2026-12-01");
    expect(r.desde).toBe("2026-12-01");
  });
});

describe("buildSalesReport con cobro dividido", () => {
  it("descuenta lo que el fotógrafo ya cobró directo por Mercado Pago", () => {
    const o = {
      ...order(1, 34500, 4500, [
        { photoId: 1, authorUserId: ANA, subtotalCents: 17250, productType: "DIGITAL" },
        { photoId: 2, authorUserId: BETO, subtotalCents: 17250, productType: "DIGITAL" },
      ]),
      autoPaid: [{ userId: ANA, cents: 4500 }],
    };
    const report = buildSalesReport({ ownerUserId: OWNER, people, orders: [o], uploadsByUser: new Map() });
    const ana = report.rows.find((r) => r.userId === ANA)!;
    const beto = report.rows.find((r) => r.userId === BETO)!;
    expect(ana).toMatchObject({ payableCents: 4500, autoPaidCents: 4500, pendingCents: 0 });
    expect(beto).toMatchObject({ payableCents: 3750, autoPaidCents: 0, pendingCents: 3750 });
    expect(report.totals).toMatchObject({ payableCents: 8250, autoPaidCents: 4500, pendingCents: 3750 });
  });
});
