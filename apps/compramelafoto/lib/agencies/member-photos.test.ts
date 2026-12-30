import { beforeEach, describe, expect, it, vi } from "vitest";

const agencyFind = vi.fn();
const photoCount = vi.fn();
const photoFindMany = vi.fn();
const orderFindMany = vi.fn();
const itemFindMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    agency: { findUnique: (...a: unknown[]) => agencyFind(...a) },
    photo: { count: (...a: unknown[]) => photoCount(...a), findMany: (...a: unknown[]) => photoFindMany(...a) },
    order: { findMany: (...a: unknown[]) => orderFindMany(...a) },
    orderItem: { findMany: (...a: unknown[]) => itemFindMany(...a) },
  },
}));

import { loadMemberPhotos } from "./member-photos";

beforeEach(() => {
  for (const f of [agencyFind, photoCount, photoFindMany, orderFindMany, itemFindMany]) f.mockReset();
});

describe("loadMemberPhotos", () => {
  it("sólo devuelve fotos y ventas propias, sin datos del comprador ni montos ajenos", async () => {
    agencyFind.mockResolvedValue({ ownerUserId: 1, defaultCommissionBps: 5000, members: [{ commissionBps: null }], albums: [{ albumId: 50 }] });
    photoCount.mockResolvedValue(40);
    photoFindMany.mockResolvedValue([{ id: 10, albumId: 50, createdAt: new Date("2026-12-28") }, { id: 11, albumId: 50, createdAt: new Date("2026-12-28") }]);
    itemFindMany.mockResolvedValue([{ photoId: 10 }]);
    orderFindMany.mockResolvedValue([{
      id: 7, createdAt: new Date("2026-12-29"), albumId: 50, totalCents: 2000, platformCommissionCents: 0, pricingSnapshot: null,
      items: [
        { photoId: 10, subtotalCents: 1000, productType: "DIGITAL", photo: { userId: 20 } },
        { photoId: 99, subtotalCents: 1000, productType: "DIGITAL", photo: { userId: 30 } },
      ],
    }]);
    const r = await loadMemberPhotos({ agencyId: 3, userId: 20, page: 99 });
    expect(r).toMatchObject({ total: 40, pages: 2, page: 2 });
    expect(r.photos.map((p) => [p.id, p.sold])).toEqual([[10, true], [11, false]]);
    expect(r.sales).toEqual([{ orderId: 7, createdAt: "2026-12-29T00:00:00.000Z", albumId: 50, photoIds: [10], payableCents: 500, autoPaidCents: 0 }]);
    expect(photoFindMany.mock.calls[0][0].where).toEqual({ albumId: { in: [50] }, userId: 20, isRemoved: false });
  });

  it("agencia sin álbumes: vacío, sin consultar fotos", async () => {
    agencyFind.mockResolvedValue({ ownerUserId: 1, defaultCommissionBps: 5000, members: [], albums: [] });
    expect((await loadMemberPhotos({ agencyId: 3, userId: 20, page: 1 })).photos).toEqual([]);
    expect(photoCount).not.toHaveBeenCalled();
  });
});
