import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ tarea: vi.fn(), r2: vi.fn() }));
vi.mock("@/lib/historias/preparar", () => ({ prepararHistorias: H.tarea }));
vi.mock("@/lib/ficha/adjuntos-r2", () => ({ adjuntosR2Configurado: H.r2 }));
vi.mock("@/lib/payments/connect/log", () => ({ sanitizeError: (e: unknown) => String(e) }));

const R = await import("./route");
const req = (auth?: string) =>
  new Request("https://x.test/api/cron/historias-preparar", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "s");
  vi.stubEnv("FOTOFFICE_CRON_SECRET", "");
  H.r2.mockReset().mockReturnValue(true);
  H.tarea.mockReset().mockResolvedValue({ planificadas: 6, dibujadas: 4, errores: 0 });
});

describe("cron de preparar historias", () => {
  it("sin secreto: 401 y no hace nada", async () => {
    expect((await R.GET(req())).status).toBe(401);
    expect((await R.GET(req("Bearer otro"))).status).toBe(401);
    expect(H.tarea).not.toHaveBeenCalled();
  });
  it("con Bearer: 200, GET y POST corren la misma tarea", async () => {
    const r = await R.GET(req("Bearer s"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, planificadas: 6, dibujadas: 4, errores: 0 });
    expect((await R.POST(req("Bearer s"))).status).toBe(200);
    expect(H.tarea).toHaveBeenCalledTimes(2);
  });
  it("sin R2 configurado se omite", async () => {
    H.r2.mockReturnValue(false);
    expect((await (await R.GET(req("Bearer s"))).json()).omitido).toBeTruthy();
    expect(H.tarea).not.toHaveBeenCalled();
  });
  it("si falla, 500", async () => {
    H.tarea.mockRejectedValue(new Error("x"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await R.GET(req("Bearer s"))).status).toBe(500);
  });
  it("maxDuration 300 y en vercel.json todos los días a las 10:30 UTC (07:30 de Buenos Aires)", () => {
    expect(R.maxDuration).toBe(300);
    const vercel = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "..", "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(vercel.crons.filter((c) => c.path === "/api/cron/historias-preparar")).toEqual([
      { path: "/api/cron/historias-preparar", schedule: "30 10 * * *" },
    ]);
  });
});
