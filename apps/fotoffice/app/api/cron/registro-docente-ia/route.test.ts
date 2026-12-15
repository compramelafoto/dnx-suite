import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ pendientes: vi.fn(), correr: vi.fn() }));

vi.mock("@/lib/registro-docente/tp-ia-servidor", () => ({ pendientesIa: M.pendientes, correrCorreccionIa: M.correr }));

const R = await import("./route");

const pedido = (token?: string) =>
  new Request("https://fotoffice.test/api/cron/registro-docente-ia", { headers: token ? { authorization: `Bearer ${token}` } : {} });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  process.env.CRON_SECRET = "secreto";
  M.pendientes.mockResolvedValue(["en-1", "en-2"]);
  M.correr.mockResolvedValue({ estado: "PROPUESTA" });
});

describe("cron registro-docente-ia", () => {
  it("sin autorización no corre nada", async () => {
    const r = await R.GET(pedido("otro"));
    expect(r.status).toBe(401);
    expect(M.pendientes).not.toHaveBeenCalled();
  });

  it("pide hasta 3 y corre de a una con el plazo de la función", async () => {
    const antes = Date.now();
    const r = await R.GET(pedido("secreto"));
    expect(r.status).toBe(200);
    expect(M.pendientes).toHaveBeenCalledWith(expect.any(Date), 3);
    expect(M.correr.mock.calls.map((c) => c[0])).toEqual(["en-1", "en-2"]);
    const plazo = (M.correr.mock.calls[0]![1] as { plazo: number }).plazo;
    expect(plazo).toBeGreaterThanOrEqual(antes + 300_000);
    expect(await r.json()).toMatchObject({ ok: true, pendientes: 2 });
  });

  it("si la primera tardó y quedan 250 s o menos, no empieza otra", async () => {
    vi.useFakeTimers({ now: Date.UTC(2027, 0, 1), toFake: ["Date"] });
    M.correr.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 60_000);
      return { estado: "PROPUESTA" };
    });
    await R.POST(pedido("secreto"));
    expect(M.correr).toHaveBeenCalledTimes(1);
  });
});
