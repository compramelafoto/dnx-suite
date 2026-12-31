import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  user: vi.fn(), album: vi.fn(), event: vi.fn(), count: vi.fn(), queue: vi.fn(), config: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: m.user }, album: { findUnique: m.album },
    event: { findUnique: m.event }, emailQueue: { count: m.count },
  },
}));
vi.mock("@/lib/email-queue", () => ({ queueEmail: m.queue }));
vi.mock("@/lib/split-1n-piloto/receptores-clf", () => ({ cargarConfigPiloto: m.config }));

import { armarAvisoCompraSinCobro, avisarCompraSinCobro, MAX_AVISOS_POR_DIA, puedeCobrarPorPiloto } from "./aviso-compra-sin-cobro";

const base = {
  albumId: 7, photographerUserId: 3, eventId: null, code: "MP_NOT_CONNECTED",
  buyer: { email: "Ana@example.com", name: "Ana", phone: "341" },
  // 01:00 UTC del 23 = 22:00 del 22 en Argentina
  now: new Date("2026-12-23T01:00:00Z"),
};

beforeEach(() => {
  m.user.mockReset().mockResolvedValue({ email: "foto@example.com" });
  m.album.mockReset().mockResolvedValue({ title: "Egresados" });
  m.event.mockReset().mockResolvedValue({ creatorId: 50 });
  m.count.mockReset().mockResolvedValue(0);
  m.queue.mockReset().mockResolvedValue({ id: 1, queued: true });
  m.config.mockReset();
});

describe("avisarCompraSinCobro", () => {
  it("le escribe al fotógrafo, una vez por comprador, álbum y día argentino", async () => {
    await avisarCompraSinCobro(base);
    const correo = m.queue.mock.calls[0][0];
    expect(correo.to).toBe("foto@example.com");
    expect(correo.idempotencyKey).toBe("mp-desconectado:3:2026-12-22:7:ana@example.com");
    expect(correo.body).toContain("«Egresados»");
    expect(correo.body).toContain("/fotografo/configuracion?tab=mercadopago");
    expect(correo.body).toContain("Ana · Ana@example.com · 341");
  });

  it("si falta el organizador, le escribe al organizador", async () => {
    await avisarCompraSinCobro({ ...base, eventId: 9, code: "ORGANIZER_MP_NOT_CONNECTED" });
    expect(m.user).toHaveBeenCalledWith({ where: { id: 50 }, select: { email: true } });
  });

  it("respeta el tope diario", async () => {
    m.count.mockResolvedValue(MAX_AVISOS_POR_DIA);
    await avisarCompraSinCobro(base);
    expect(m.queue).not.toHaveBeenCalled();
  });

  it("nunca lanza", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.queue.mockRejectedValue(new Error("base caída"));
    await expect(avisarCompraSinCobro(base)).resolves.toBeUndefined();
  });
});

it("el HTML escapa lo que escribe el comprador", () => {
  const { htmlBody } = armarAvisoCompraSinCobro({
    albumTitle: "A", buyer: { email: "a@b.c", name: "<script>" }, connectUrl: "https://x/y?tab=mercadopago",
  });
  expect(htmlBody).not.toContain("<script>");
  expect(htmlBody).toContain('<a href="https://x/y?tab=mercadopago">');
});

describe("puedeCobrarPorPiloto", () => {
  const config = { enabled: true, todosLosAlbumes: true, albumIds: new Set(), receiverByUserId: new Map([[3, "r"]]) };
  it("sólo con el piloto encendido y el fotógrafo como receptor", async () => {
    m.config.mockResolvedValue(config);
    expect(await puedeCobrarPorPiloto(7, 3)).toBe(true);
    expect(await puedeCobrarPorPiloto(7, 4)).toBe(false);
    m.config.mockResolvedValue({ ...config, enabled: false });
    expect(await puedeCobrarPorPiloto(7, 3)).toBe(false);
  });
});
