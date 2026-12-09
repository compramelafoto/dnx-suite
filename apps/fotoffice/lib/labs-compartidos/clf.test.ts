import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { listarDirectorio, leerListaLab, publicarListaLab } = await import("./clf");

type Pedido = { url: string; init: RequestInit | undefined };
let pedidos: Pedido[];

function falso(status: number, cuerpo: unknown): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    pedidos.push({ url: String(url), init });
    return new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

const base = { url: "https://clf.test/", secreto: "s3" };
const cuerpo = { vigencia: "2026-12", nombreArchivo: null, renglones: [], cargadaPorUserId: 1 };

beforeEach(() => {
  pedidos = [];
  delete process.env.LABS_SYNC_SECRET;
});

describe("cliente de CLF (labs)", () => {
  it("sin LABS_SYNC_SECRET devuelve error sin llamar", async () => {
    const f = falso(200, {});
    expect(await listarDirectorio({ fetch: f, url: base.url })).toEqual({ error: expect.stringContaining("LABS_SYNC_SECRET") });
    expect(await leerListaLab(1, { fetch: f })).toEqual({ error: expect.any(String) });
    expect(await publicarListaLab(1, cuerpo, { fetch: f })).toMatchObject({ ok: false, motivo: "ERROR" });
    expect(pedidos).toHaveLength(0);
  });

  it("manda Bearer y redirect error", async () => {
    const r = await listarDirectorio({ ...base, fetch: falso(200, { labs: [] }) });
    expect(r).toEqual([]);
    expect(pedidos[0]!.url).toBe("https://clf.test/api/internal/labs");
    expect((pedidos[0]!.init!.headers as Record<string, string>).authorization).toBe("Bearer s3");
    expect(pedidos[0]!.init!.redirect).toBe("error");
  });

  it("directorio malformado devuelve error", async () => {
    expect(await listarDirectorio({ ...base, fetch: falso(200, { labs: "x" }) })).toEqual({ error: expect.any(String) });
    expect(await listarDirectorio({ ...base, fetch: falso(401, { error: "No autorizado" }) })).toEqual({ error: expect.any(String) });
  });

  it("404 de la lista devuelve null", async () => {
    expect(await leerListaLab(7, { ...base, fetch: falso(404, { error: "Sin lista publicada" }) })).toBeNull();
    expect(pedidos[0]!.url).toBe("https://clf.test/api/internal/labs/7/lista");
  });

  it("lista válida y lista malformada", async () => {
    const ok = { labId: 7, version: 2, vigencia: "2026-12", renglones: [] };
    expect(await leerListaLab(7, { ...base, fetch: falso(200, ok) })).toEqual(ok);
    expect(await leerListaLab(7, { ...base, fetch: falso(200, { labId: 7, version: "2", renglones: [] }) })).toEqual({ error: expect.any(String) });
    expect(await leerListaLab(7, { ...base, fetch: falso(200, { labId: 7, version: 2, vigencia: "x" }) })).toEqual({ error: expect.any(String) });
  });

  it("publica quitando proveedor y vigencia de cada renglón", async () => {
    const renglon = { fila: 1, proveedor: "P", vigencia: "2026-12", producto: "Foto" } as never;
    const r = await publicarListaLab(7, { ...cuerpo, renglones: [renglon] }, { ...base, fetch: falso(200, { version: 3 }) });
    expect(r).toEqual({ ok: true, version: 3 });
    expect(pedidos[0]!.init!.method).toBe("POST");
    const enviado = JSON.parse(String(pedidos[0]!.init!.body));
    expect(enviado.renglones[0]).toEqual({ fila: 1, producto: "Foto" });
    expect(enviado.vigencia).toBe("2026-12");
  });

  it("403 es LAB_DUENIO", async () => {
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(403, { error: "LAB_DUENIO" }) })).toEqual({ ok: false, motivo: "LAB_DUENIO" });
  });

  it("409 UNIR trae paresPosibles", async () => {
    const pares = [{ clave: "k", producto: "p", candidatos: [{ codigo: "c", producto: "p", medida: null }] }];
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(409, { error: "UNIR", paresPosibles: pares }) })).toEqual({
      ok: false,
      motivo: "UNIR",
      paresPosibles: pares,
    });
  });

  it("409 CAIDA y VERSION", async () => {
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(409, { error: "CAIDA", anteriores: 10, nuevos: 2 }) })).toEqual({
      ok: false,
      motivo: "CAIDA",
      anteriores: 10,
      nuevos: 2,
    });
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(409, { error: "VERSION" }) })).toEqual({ ok: false, motivo: "VERSION" });
  });

  it("404, 200 sin versión y 409 desconocido son ERROR", async () => {
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(404, { error: "Laboratorio inexistente" }) })).toEqual({
      ok: false,
      motivo: "ERROR",
      error: "Laboratorio inexistente",
    });
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(200, {}) })).toMatchObject({ ok: false, motivo: "ERROR" });
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: falso(409, { error: "UNIR", paresPosibles: 3 }) })).toMatchObject({ motivo: "ERROR" });
  });

  it("timeout y caídas de red son ERROR", async () => {
    const lento = (async () => {
      throw Object.assign(new Error("t"), { name: "TimeoutError" });
    }) as unknown as typeof fetch;
    expect(await publicarListaLab(7, cuerpo, { ...base, fetch: lento })).toEqual({ ok: false, motivo: "ERROR", error: expect.stringContaining("a tiempo") });
    expect(await leerListaLab(7, { ...base, fetch: lento })).toEqual({ error: expect.stringContaining("a tiempo") });
  });
});
