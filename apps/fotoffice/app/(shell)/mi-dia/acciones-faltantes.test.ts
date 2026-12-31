import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  usuario: { id: 7 } as { id: number } | null,
  workspace: { id: "ws-1", name: "DNX" } as { id: string; name: string } | null,
  encendido: true,
  anotar: vi.fn(),
  candidatos: vi.fn(),
}));

vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeMiDiaAjustes: {
      findUnique: async () => ({ encendido: H.encendido, encendidoDesde: new Date("2026-12-20T00:00:00.000Z") }),
    },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => H.usuario }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => H.workspace }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: async () => "STAFF" }));
vi.mock("@/lib/mi-dia/telegram", () => ({ generarEnlaceTelegram: vi.fn() }));
vi.mock("@/lib/mi-dia/resolver-aprobacion", () => ({ resolverAprobacion: vi.fn() }));
vi.mock("@/lib/agentes/stock/faltantes-servidor", () => ({ anotarFaltante: H.anotar, candidatos: H.candidatos }));

const { anotarFaltanteAccion, buscarParaFaltante } = await import("./acciones");

beforeEach(() => {
  H.usuario = { id: 7 };
  H.workspace = { id: "ws-1", name: "DNX" };
  H.encendido = true;
  H.anotar.mockReset().mockResolvedValue({ ok: true, id: "f1", repetido: false });
  H.candidatos.mockReset().mockResolvedValue([{ id: "p1", name: "Sobres 19x24" }]);
});

describe("anotarFaltanteAccion", () => {
  it("anota en el espacio de la sesión, a nombre de quien está y con origen MI_DIA", async () => {
    const r = await anotarFaltanteAccion({
      productId: "p1",
      motivo: "POCO",
      comentario: "quedan 2 paquetes",
      // Lo que mande de más el navegador no pisa lo que sale de la sesión.
      ...({ userId: 99, origen: "TELEGRAM", workspaceId: "ajeno" } as object),
    });
    expect(r).toEqual({ ok: true, repetido: false });
    expect(H.anotar).toHaveBeenCalledExactlyOnceWith("ws-1", {
      productId: "p1",
      texto: undefined,
      motivo: "POCO",
      comentario: "quedan 2 paquetes",
      userId: 7,
      origen: "MI_DIA",
    });
  });

  it("avisa si ya estaba anotado hoy y pasa el error de la anotación", async () => {
    H.anotar.mockResolvedValueOnce({ ok: true, id: "f1", repetido: true });
    expect(await anotarFaltanteAccion({ texto: "Cuadro VGO", motivo: "PEDIDO_SIN_STOCK" })).toEqual({ ok: true, repetido: true });
    H.anotar.mockResolvedValueOnce({ ok: false, error: "No encontré ese producto." });
    expect(await anotarFaltanteAccion({ productId: "x", motivo: "AGOTADO" })).toEqual({ ok: false, error: "No encontré ese producto." });
  });

  it("rechaza sin sesión, sin espacio, con «Mi día» apagado o con datos mal formados", async () => {
    const datos = { texto: "Sobres", motivo: "POCO" } as const;
    H.usuario = null;
    expect((await anotarFaltanteAccion(datos)).ok).toBe(false);
    H.usuario = { id: 7 };
    H.workspace = null;
    expect((await anotarFaltanteAccion(datos)).ok).toBe(false);
    H.workspace = { id: "ws-1", name: "DNX" };
    H.encendido = false;
    expect((await anotarFaltanteAccion(datos)).ok).toBe(false);
    H.encendido = true;
    expect((await anotarFaltanteAccion(null as never)).ok).toBe(false);
    expect((await anotarFaltanteAccion({ texto: 5, motivo: "POCO" } as never)).ok).toBe(false);
    expect((await anotarFaltanteAccion({ productId: {}, motivo: "POCO" } as never)).ok).toBe(false);
    expect(H.anotar).not.toHaveBeenCalled();
  });

  it("si la base falla devuelve un error en vez de romper", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    H.anotar.mockRejectedValueOnce(new Error("base"));
    expect(await anotarFaltanteAccion({ texto: "Sobres", motivo: "POCO" })).toEqual({ ok: false, error: "No se pudo anotar. Probá de nuevo." });
  });
});

describe("buscarParaFaltante", () => {
  it("busca hasta 6 en el espacio de la sesión", async () => {
    expect(await buscarParaFaltante("sobres")).toEqual({ ok: true, productos: [{ id: "p1", name: "Sobres 19x24" }] });
    expect(H.candidatos).toHaveBeenCalledExactlyOnceWith("ws-1", "sobres", 6);
  });

  it("sin sesión o con datos mal formados no busca", async () => {
    H.usuario = null;
    expect((await buscarParaFaltante("sobres")).ok).toBe(false);
    H.usuario = { id: 7 };
    expect((await buscarParaFaltante(3 as never)).ok).toBe(false);
    expect((await buscarParaFaltante("a".repeat(81))).ok).toBe(false);
    expect(H.candidatos).not.toHaveBeenCalled();
  });
});
