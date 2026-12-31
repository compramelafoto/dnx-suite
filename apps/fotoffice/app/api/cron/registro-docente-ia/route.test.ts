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

  it("pide hasta 3 y las corre a la vez, todas con el plazo de la función", async () => {
    M.pendientes.mockResolvedValue(["en-1", "en-2", "en-3"]);
    let enCurso = 0;
    let maximo = 0;
    M.correr.mockImplementation(async () => {
      enCurso++;
      maximo = Math.max(maximo, enCurso);
      await new Promise((r) => setTimeout(r, 5));
      enCurso--;
      return { estado: "PROPUESTA" };
    });
    const antes = Date.now();
    const r = await R.GET(pedido("secreto"));
    expect(r.status).toBe(200);
    expect(M.pendientes).toHaveBeenCalledWith(expect.any(Date), 3);
    expect(M.correr.mock.calls.map((c) => c[0])).toEqual(["en-1", "en-2", "en-3"]);
    expect(maximo).toBe(3);
    const plazos = M.correr.mock.calls.map((c) => (c[1] as { plazo: number }).plazo);
    expect(new Set(plazos).size).toBe(1);
    expect(plazos[0]).toBeGreaterThanOrEqual(antes + 300_000);
    expect(await r.json()).toMatchObject({
      ok: true,
      pendientes: 3,
      resultados: [
        { entregaId: "en-1", estado: "PROPUESTA" },
        { entregaId: "en-2", estado: "PROPUESTA" },
        { entregaId: "en-3", estado: "PROPUESTA" },
      ],
    });
  });

  it("si una falla (no debería: correrCorreccionIa no lanza), las demás terminan igual", async () => {
    M.correr.mockImplementation(async (id: string) => {
      if (id === "en-1") throw new Error("inesperado");
      return { estado: "PROPUESTA" };
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await R.POST(pedido("secreto"));
    expect(await r.json()).toMatchObject({
      resultados: [
        { entregaId: "en-1", estado: "SIN_TURNO" },
        { entregaId: "en-2", estado: "PROPUESTA" },
      ],
    });
    error.mockRestore();
  });
});
