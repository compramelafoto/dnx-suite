import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { anotarFaltante, candidatos, cambiarMotivoFaltante, elegirProductoFaltante, faltanteDelEspacio } = await import("./faltantes-servidor");

const WS = "ws-1";
const ar = (s: string) => new Date(`${s}-03:00`);
const base = { motivo: "AGOTADO" as const, userId: 20, origen: "MI_DIA" as const };

beforeEach(() => {
  B.vaciar();
  vi.useFakeTimers();
  vi.setSystemTime(ar("2026-12-31T10:00:00"));
  B.agregar("product", { id: "sobre", workspaceId: WS, name: "Sobre 19x24", kind: "INSUMO" });
  B.agregar("product", { id: "album", workspaceId: WS, name: "Álbum con sobre" });
  B.agregar("product", { id: "bolsa", workspaceId: WS, name: "Bolsa y sobre" });
  B.agregar("product", { id: "viejo", workspaceId: WS, name: "Sobre viejo", isActive: false });
  B.agregar("product", { id: "ajeno", workspaceId: "ws-2", name: "Sobre ajeno" });
});

afterEach(() => vi.useRealTimers());

describe("anotarFaltante", () => {
  it("guarda el producto del espacio", async () => {
    const r = await anotarFaltante(WS, { ...base, productId: "sobre", comentario: "  quedan dos  " });
    expect(r).toMatchObject({ ok: true, repetido: false });
    expect(B.datos.fotofficeFaltante).toMatchObject([
      { workspaceId: WS, productId: "sobre", texto: null, motivo: "AGOTADO", origen: "MI_DIA", comentario: "quedan dos", creadoPorUserId: 20 },
    ]);
  });

  it("si ya se anotó hoy devuelve el mismo id y no escribe otro", async () => {
    const uno = await anotarFaltante(WS, { ...base, texto: "Marco  negro" });
    const dos = await anotarFaltante(WS, { ...base, texto: "marco negro" });
    expect(uno.ok && dos.ok && dos.id === uno.id && dos.repetido).toBe(true);
    expect(B.datos.fotofficeFaltante).toHaveLength(1);
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ productId: null, texto: "Marco negro" });
  });

  it("al repetir suma el comentario nuevo al que había, sin duplicarlo", async () => {
    const datos = { ...base, productId: "sobre" };
    await anotarFaltante(WS, datos);
    for (const comentario of ["quedan dos", "quedan dos", "  ", "pedir del grande", "quedan dos"]) {
      expect(await anotarFaltante(WS, { ...datos, comentario })).toMatchObject({ ok: true, repetido: true });
    }
    expect(B.datos.fotofficeFaltante).toHaveLength(1);
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ comentario: "quedan dos · pedir del grande" });
  });

  it("acepta un comentario de 280 letras y rechaza uno más largo", async () => {
    expect(await anotarFaltante(WS, { ...base, productId: "sobre", comentario: ` ${"x".repeat(280)} ` })).toMatchObject({ ok: true });
    expect(await anotarFaltante(WS, { ...base, productId: "album", comentario: "x".repeat(281) })).toEqual({
      ok: false,
      error: "El comentario es muy largo (máximo 280 caracteres).",
    });
    expect(B.datos.fotofficeFaltante).toHaveLength(1);
  });

  it("al otro día vuelve a anotar", async () => {
    await anotarFaltante(WS, { ...base, productId: "sobre" });
    vi.setSystemTime(ar("2027-01-01T00:05:00"));
    expect(await anotarFaltante(WS, { ...base, productId: "sobre" })).toMatchObject({ ok: true, repetido: false });
    expect(B.datos.fotofficeFaltante).toHaveLength(2);
  });

  it("rechaza un texto inválido, un producto de otro espacio y que no venga nada", async () => {
    for (const datos of [{ texto: "a" }, { texto: "x".repeat(81) }, { texto: "   " }, { productId: "ajeno" }, {}]) {
      expect(await anotarFaltante(WS, { ...base, ...datos })).toMatchObject({ ok: false, error: expect.any(String) });
    }
    expect(B.datos.fotofficeFaltante).toHaveLength(0);
  });
});

describe("candidatos", () => {
  it("trae los activos del espacio que contienen el texto, insumos primero y después por nombre", async () => {
    const hallados = await candidatos(WS, "SOBRE");
    expect(hallados.map((p) => p.id)).toEqual(["sobre", "album", "bolsa"]);
    expect(hallados[0]).toEqual({ id: "sobre", name: "Sobre 19x24" });
    expect(await candidatos(WS, "sobre", 1)).toEqual([{ id: "sobre", name: "Sobre 19x24" }]);
  });

  it("no le importan los espacios de más ni los acentos", async () => {
    B.agregar("product", { id: "album20", workspaceId: WS, name: "Álbum 20x30" });
    expect((await candidatos(WS, "sobre  19x24")).map((p) => p.id)).toEqual(["sobre"]);
    expect((await candidatos(WS, "album")).map((p) => p.id)).toEqual(["album20", "album"]);
    expect((await candidatos(WS, "19X24 sobre")).map((p) => p.id)).toEqual(["sobre"]);
  });

  it("con menos de dos letras no busca", async () => {
    expect(await candidatos(WS, " s ")).toEqual([]);
  });
});

describe("cambiar una anotación desde Telegram", () => {
  async function anotada(datos: { productId?: string; texto?: string }) {
    const r = await anotarFaltante(WS, { ...base, motivo: "POCO", origen: "TELEGRAM", ...datos });
    if (!r.ok) throw new Error(r.error);
    return r.id;
  }

  it("faltanteDelEspacio trae el nombre del producto o el texto, y nada de otro espacio", async () => {
    const conProducto = await anotada({ productId: "sobre" });
    const conTexto = await anotada({ texto: "sobres raros" });
    expect(await faltanteDelEspacio(WS, conProducto)).toEqual({
      id: conProducto, nombre: "Sobre 19x24", motivo: "POCO", productId: "sobre", texto: null, creadoPorUserId: 20,
    });
    expect(await faltanteDelEspacio(WS, conTexto)).toMatchObject({ nombre: "sobres raros", productId: null, texto: "sobres raros" });
    expect(await faltanteDelEspacio("ws-2", conProducto)).toBeNull();
    expect(await faltanteDelEspacio(WS, "no-existe")).toBeNull();
  });

  it("cambiarMotivoFaltante cambia el motivo sólo dentro del espacio", async () => {
    const id = await anotada({ productId: "sobre" });
    expect(await cambiarMotivoFaltante("ws-2", id, "AGOTADO")).toBeNull();
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ motivo: "POCO" });
    expect(await cambiarMotivoFaltante(WS, id, "AGOTADO")).toMatchObject({ id, motivo: "AGOTADO", nombre: "Sobre 19x24" });
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ motivo: "AGOTADO" });
    expect(await cambiarMotivoFaltante(WS, id, "OTRO" as never)).toBeNull();
  });

  it("cambiarMotivoFaltante junta con lo mismo ya anotado ese día con el motivo nuevo", async () => {
    const agotado = await anotarFaltante(WS, { ...base, motivo: "AGOTADO", texto: "Marco negro", comentario: "lo pidió Ana" });
    const poco = await anotarFaltante(WS, { ...base, motivo: "POCO", texto: "marco  negro", comentario: "quedan dos" });
    if (!agotado.ok || !poco.ok) throw new Error("no anotó");
    expect(await cambiarMotivoFaltante(WS, poco.id, "AGOTADO")).toMatchObject({ id: agotado.id, motivo: "AGOTADO", nombre: "Marco negro" });
    expect(B.datos.fotofficeFaltante).toHaveLength(1);
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ id: agotado.id, comentario: "lo pidió Ana · quedan dos" });
  });

  it("cambiarMotivoFaltante no junta con lo de otra persona ni con otro producto", async () => {
    await anotarFaltante(WS, { ...base, motivo: "AGOTADO", userId: 21, productId: "sobre" });
    await anotarFaltante(WS, { ...base, motivo: "AGOTADO", productId: "album" });
    const id = await anotada({ productId: "sobre" });
    expect(await cambiarMotivoFaltante(WS, id, "AGOTADO")).toMatchObject({ id, motivo: "AGOTADO" });
    expect(B.datos.fotofficeFaltante).toHaveLength(3);
  });

  it("elegirProductoFaltante une el producto y conserva el texto", async () => {
    const id = await anotada({ texto: "sobre" });
    expect(await elegirProductoFaltante(WS, id, "album")).toMatchObject({ id, productId: "album", texto: "sobre", nombre: "Álbum con sobre" });
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ productId: "album", texto: "sobre" });
  });

  it("elegirProductoFaltante rechaza un producto de otro espacio, inactivo o una anotación ajena", async () => {
    const id = await anotada({ texto: "sobre" });
    expect(await elegirProductoFaltante(WS, id, "ajeno")).toBeNull();
    expect(await elegirProductoFaltante(WS, id, "viejo")).toBeNull();
    expect(await elegirProductoFaltante("ws-2", id, "ajeno")).toBeNull();
    expect(B.datos.fotofficeFaltante[0]).toMatchObject({ productId: null, texto: "sobre" });
  });
});
