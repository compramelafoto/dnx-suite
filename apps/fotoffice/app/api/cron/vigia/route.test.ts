import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ auth: vi.fn(), findMany: vi.fn(), correr: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/cron-auth", () => ({ isAuthorizedCronRequest: H.auth }));
vi.mock("@repo/db", () => ({ prisma: { fotofficeVigiaAjustes: { findMany: H.findMany } } }));
vi.mock("@/lib/vigia/correr", () => ({ correrVigia: H.correr }));

const R = await import("./route");
const req = (q = "") => new Request(`https://x.test/api/cron/vigia${q}`, { headers: { authorization: "Bearer s" } });

beforeEach(() => {
  H.auth.mockReset().mockReturnValue(true);
  H.findMany.mockReset().mockResolvedValue([{ workspaceId: "w1" }, { workspaceId: "w2" }]);
  H.correr.mockReset().mockResolvedValue({ avisos: 1, cerrados: 0, recordatorios: 0, fallidos: 0 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("cron del vigía", () => {
  it("sin clave no corre", async () => {
    H.auth.mockReturnValue(false);
    expect((await R.GET(req())).status).toBe(401);
    expect(H.correr).not.toHaveBeenCalled();
  });
  it("corre sólo los espacios encendidos; uno que falla no frena al otro", async () => {
    H.correr.mockRejectedValueOnce(new Error("x"));
    const r = await R.GET(req());
    expect(H.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { encendido: true } }));
    expect(await r.json()).toMatchObject({ ok: true, espacios: 2, avisos: 1, errores: 1 });
  });
  it("con ?contar=1 mira todos los espacios configurados sin mandar nada", async () => {
    H.correr.mockResolvedValue({ avisos: 1, cerrados: 0, recordatorios: 0, fallidos: 0, detalle: [{ chatId: "c1", cliente: "Mariana", tipo: "ESPERA", para: "Sabi" }] });
    const cuerpo = await (await R.GET(req("?contar=1"))).json();
    expect(H.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    expect(H.correr).toHaveBeenCalledWith("w1", expect.any(Date), { soloContar: true });
    expect(cuerpo.detalle).toHaveLength(2);
  });
  it("está programado cada 5 minutos", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(crons.find((c) => c.path === "/api/cron/vigia")?.schedule).toBe("*/5 * * * *");
  });
});
