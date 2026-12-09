import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AJUSTES_POR_DEFECTO } from "@/lib/historias/plan";

const H = vi.hoisted(() => ({ tarea: vi.fn(), r2: vi.fn() }));
vi.mock("@/lib/historias/publicar", () => ({ publicarVencidas: H.tarea }));
vi.mock("@/lib/ficha/adjuntos-r2", () => ({ adjuntosR2Configurado: H.r2 }));
vi.mock("@/lib/payments/connect/log", () => ({ sanitizeError: (e: unknown) => String(e) }));

const R = await import("./route");
const req = (auth?: string) =>
  new Request("https://x.test/api/cron/historias-publicar", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "");
  vi.stubEnv("FOTOFFICE_CRON_SECRET", "f");
  H.r2.mockReset().mockReturnValue(true);
  H.tarea.mockReset().mockResolvedValue({ publicadas: 1, fallidas: 0, salteadas: 2 });
});

describe("cron de publicar historias", () => {
  it("sin secreto: 401 y no publica", async () => {
    expect((await R.GET(req())).status).toBe(401);
    expect((await R.POST(req("Bearer mal"))).status).toBe(401);
    expect(H.tarea).not.toHaveBeenCalled();
  });
  it("con Bearer: 200 y publica las vencidas", async () => {
    const r = await R.GET(req("Bearer f"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, publicadas: 1, fallidas: 0, salteadas: 2 });
    expect(H.tarea).toHaveBeenCalledTimes(1);
  });
  it("si falla, 500", async () => {
    H.tarea.mockRejectedValue(new Error("x"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await R.GET(req("Bearer f"))).status).toBe(500);
  });
  it("maxDuration 300", () => expect(R.maxDuration).toBe(300));

  it("las horas de vercel.json, pasadas a hora argentina, son los horarios por defecto más las 00:00 de las dedicatorias", () => {
    const vercel = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "..", "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    const crons = vercel.crons.filter((c) => c.path === "/api/cron/historias-publicar");
    const horasART = crons.flatMap((c) => {
      const [minuto, horas, ...resto] = c.schedule.split(" ");
      expect(minuto).toBe("0");
      expect(resto).toEqual(["*", "*", "*"]);
      return horas!.split(",").map((h) => `${String((Number(h) - 3 + 24) % 24).padStart(2, "0")}:00`);
    });
    expect(horasART.sort()).toEqual([...AJUSTES_POR_DEFECTO.horarios, "00:00"].sort());
  });
});
