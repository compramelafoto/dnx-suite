import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ procesar: vi.fn(), programadas: [] as (() => unknown)[] }));
vi.mock("@/lib/labs-compartidos/recibir", () => ({ procesarNovedadLab: H.procesar }));
// `after` de verdad sólo corre dentro de un pedido de Next: acá se guardan las tareas y se corren a mano.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    H.programadas.push(fn);
  },
}));

const R = await import("./route");
const req = (cuerpo: unknown, auth = "Bearer secreto-labs") =>
  new Request("https://x.test/api/internal/labs/novedad", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
  });
const correrProgramadas = async () => {
  for (const fn of H.programadas.splice(0)) await fn();
};

beforeEach(() => {
  vi.stubEnv("LABS_SYNC_SECRET", "secreto-labs");
  H.programadas.length = 0;
  H.procesar.mockReset().mockResolvedValue({ estudios: 2, repetidas: 0, errores: 0 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("aviso de lista nueva de un laboratorio", () => {
  it("con el secreto correcto responde enseguida (202) y procesa el laboratorio después", async () => {
    const r = await R.POST(req({ labId: 7, version: 3 }));
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ ok: true });
    // Todavía no se procesó: va después de la respuesta.
    expect(H.procesar).not.toHaveBeenCalled();
    expect(H.programadas).toHaveLength(1);

    await correrProgramadas();
    expect(H.procesar).toHaveBeenCalledWith(7);
  });

  it("el secreto configurado con espacios o salto de línea igual autoriza", async () => {
    vi.stubEnv("LABS_SYNC_SECRET", " secreto-labs\n");
    expect((await R.POST(req({ labId: 7, version: 3 }))).status).toBe(202);
  });

  it("secreto equivocado o sin configurar: 401 y no procesa", async () => {
    expect((await R.POST(req({ labId: 7, version: 3 }, "Bearer otro"))).status).toBe(401);
    vi.stubEnv("LABS_SYNC_SECRET", "");
    expect((await R.POST(req({ labId: 7, version: 3 }, "Bearer "))).status).toBe(401);
    expect((await R.POST(req({ labId: 7, version: 3 }, "Bearer secreto-labs"))).status).toBe(401);
    expect(H.programadas).toHaveLength(0);
    expect(H.procesar).not.toHaveBeenCalled();
  });

  it("cuerpo inválido: 400", async () => {
    for (const c of ["no es json", {}, { labId: 7 }, { labId: 0, version: 1 }, { labId: 7, version: 1.5 }, { labId: "7", version: 1 }, [7, 1]]) {
      expect((await R.POST(req(c))).status).toBe(400);
    }
    expect(H.programadas).toHaveLength(0);
    expect(H.procesar).not.toHaveBeenCalled();
  });

  it("si procesar lanza después de responder: queda en el registro y no revienta", async () => {
    H.procesar.mockRejectedValue(new Error("db caída"));
    const r = await R.POST(req({ labId: 7, version: 3 }));
    expect(r.status).toBe(202);

    await expect(correrProgramadas()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("lab 7 v3"), { detalle: "db caída" });
  });
});
