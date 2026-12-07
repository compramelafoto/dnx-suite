import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ procesar: vi.fn() }));
vi.mock("@/lib/labs-compartidos/recibir", () => ({ procesarNovedadLab: H.procesar }));

const R = await import("./route");
const req = (cuerpo: unknown, auth = "Bearer secreto-labs") =>
  new Request("https://x.test/api/internal/labs/novedad", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
  });

beforeEach(() => {
  vi.stubEnv("LABS_SYNC_SECRET", "secreto-labs");
  H.procesar.mockReset().mockResolvedValue({ estudios: 2, repetidas: 0, errores: 0 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("aviso de lista nueva de un laboratorio", () => {
  it("con el secreto correcto procesa el laboratorio y devuelve el resumen", async () => {
    const r = await R.POST(req({ labId: 7, version: 3 }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, estudios: 2, repetidas: 0, errores: 0 });
    expect(H.procesar).toHaveBeenCalledWith(7);
  });

  it("secreto equivocado o sin configurar: 401 y no procesa", async () => {
    expect((await R.POST(req({ labId: 7, version: 3 }, "Bearer otro"))).status).toBe(401);
    vi.stubEnv("LABS_SYNC_SECRET", "");
    expect((await R.POST(req({ labId: 7, version: 3 }, "Bearer "))).status).toBe(401);
    expect((await R.POST(req({ labId: 7, version: 3 }, "Bearer secreto-labs"))).status).toBe(401);
    expect(H.procesar).not.toHaveBeenCalled();
  });

  it("cuerpo inválido: 400", async () => {
    for (const c of ["no es json", {}, { labId: 7 }, { labId: 0, version: 1 }, { labId: 7, version: 1.5 }, { labId: "7", version: 1 }, [7, 1]]) {
      expect((await R.POST(req(c))).status).toBe(400);
    }
    expect(H.procesar).not.toHaveBeenCalled();
  });

  it("si procesar lanza: 500 sin detalles", async () => {
    H.procesar.mockRejectedValue(new Error("db caída"));
    const r = await R.POST(req({ labId: 7, version: 3 }));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("db caída");
  });
});
