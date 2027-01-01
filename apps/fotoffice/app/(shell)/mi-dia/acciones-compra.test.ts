import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  usuario: { id: 20 } as { id: number } | null,
  workspace: { id: "ws-1", name: "DNX" } as { id: string; name: string } | null,
  rol: "STAFF" as string | null,
  encendido: true,
  revalidadas: [] as string[],
  editar: vi.fn(),
  agregar: vi.fn(),
  mandar: vi.fn(),
  pedido: vi.fn(),
  noSePide: vi.fn(),
}));

vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeMiDiaAjustes: {
      findUnique: async () => ({ encendido: H.encendido, encendidoDesde: new Date("2026-12-20T00:00:00.000Z") }),
    },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: (ruta: string) => H.revalidadas.push(ruta) }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => H.usuario }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => H.workspace }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: async () => H.rol }));
vi.mock("@/lib/mi-dia/telegram", () => ({ generarEnlaceTelegram: vi.fn() }));
vi.mock("@/lib/mi-dia/resolver-aprobacion", () => ({ resolverAprobacion: vi.fn() }));
vi.mock("@/lib/agentes/stock/faltantes-servidor", () => ({ anotarFaltante: vi.fn(), candidatos: vi.fn() }));
vi.mock("@/lib/agentes/stock/resolver", () => ({ editarRenglon: H.editar, agregarRenglon: H.agregar, mandarADaniel: H.mandar, marcarPedido: H.pedido, marcarNoSePide: H.noSePide }));

const { editarRenglonCompra, agregarRenglonCompra, mandarCompraADaniel, marcarRenglonPedido, marcarRenglonNoSePide } = await import("./acciones");

const LISTO = { ok: true, texto: "Listo." };

beforeEach(() => {
  H.usuario = { id: 20 };
  H.workspace = { id: "ws-1", name: "DNX" };
  H.rol = "STAFF";
  H.encendido = true;
  H.revalidadas = [];
  for (const f of [H.editar, H.agregar, H.mandar, H.pedido, H.noSePide]) f.mockReset().mockResolvedValue(LISTO);
});

describe("acciones de la propuesta de compra", () => {
  it("pasan el espacio de la sesión y quién toca (con si es Daniel), y refrescan «Mi día»", async () => {
    expect(await editarRenglonCompra("r1", { cantidad: 30 })).toEqual(LISTO);
    expect(H.editar).toHaveBeenCalledExactlyOnceWith("ws-1", "r1", { cantidad: 30 }, { userId: 20, esAdmin: false });
    expect(await agregarRenglonCompra("pc1", "p1", 2)).toEqual(LISTO);
    expect(H.agregar).toHaveBeenCalledExactlyOnceWith("ws-1", "pc1", "p1", 2, { userId: 20, esAdmin: false });
    H.rol = "WORKSPACE_OWNER";
    expect(await mandarCompraADaniel("pc1")).toEqual(LISTO);
    expect(H.mandar).toHaveBeenCalledExactlyOnceWith("ws-1", "pc1", { userId: 20, esAdmin: true });
    expect(H.revalidadas).toEqual(["/mi-dia", "/mi-dia", "/mi-dia"]);
  });

  it("lo que mande de más el navegador no pasa", async () => {
    await editarRenglonCompra("r1", { sacar: true, ...({ estado: "PEDIDO", workspaceId: "ajeno" } as object) });
    expect(H.editar).toHaveBeenCalledExactlyOnceWith("ws-1", "r1", { sacar: true }, { userId: 20, esAdmin: false });
  });

  it("con datos raros, sin sesión o con «Mi día» apagado no llama a nada", async () => {
    expect((await editarRenglonCompra("r1", { cantidad: 1.5 })).ok).toBe(false);
    expect((await editarRenglonCompra("", { cantidad: 1 })).ok).toBe(false);
    expect((await editarRenglonCompra("r1", { sacar: "si" as never })).ok).toBe(false);
    expect((await agregarRenglonCompra("pc1", "p1", "3" as never)).ok).toBe(false);
    expect((await mandarCompraADaniel("x".repeat(101))).ok).toBe(false);
    H.usuario = null;
    expect((await mandarCompraADaniel("pc1")).ok).toBe(false);
    H.usuario = { id: 20 };
    H.encendido = false;
    expect(await mandarCompraADaniel("pc1")).toEqual({ ok: false, texto: "«Mi día» no está encendido." });
    expect(H.editar).not.toHaveBeenCalled();
    expect(H.agregar).not.toHaveBeenCalled();
    expect(H.mandar).not.toHaveBeenCalled();
  });

  it("si el resolver lanza, lo dice sin romper", async () => {
    H.mandar.mockRejectedValue(new Error("base caída"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await mandarCompraADaniel("pc1")).toEqual({ ok: false, texto: "No se pudo hacer. Probá de nuevo." });
  });

  it("«Pedido» y «No se pide» pasan el espacio y quién toca; con un id raro no llaman a nada", async () => {
    expect(await marcarRenglonPedido("r1")).toEqual(LISTO);
    expect(H.pedido).toHaveBeenCalledExactlyOnceWith("ws-1", "r1", { userId: 20, esAdmin: false });
    expect(await marcarRenglonNoSePide("r2")).toEqual(LISTO);
    expect(H.noSePide).toHaveBeenCalledExactlyOnceWith("ws-1", "r2", { userId: 20, esAdmin: false });
    expect((await marcarRenglonPedido("")).ok).toBe(false);
    expect((await marcarRenglonNoSePide(3 as never)).ok).toBe(false);
    expect(H.pedido).toHaveBeenCalledTimes(1);
    expect(H.noSePide).toHaveBeenCalledTimes(1);
  });
});
