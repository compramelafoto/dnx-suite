import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  user: { id: 7 } as { id: number } | null,
  level: "MANAGE",
  usa: true,
  publicarYa: vi.fn(async (_w: string, _id: string, _o: unknown) => ({ ok: true as const, mensaje: "Publicada en Instagram." })),
  reintentar: vi.fn(async (_w: string, _id: string, _o: unknown) => ({ ok: true as const, mensaje: "Publicada en Instagram." })),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => H.user }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => ({ id: "w" }) }));
vi.mock("@/lib/permissions/module-access", () => ({ getModuleLevel: async () => H.level }));
vi.mock("@/lib/galerias/contexto", () => ({ contextoDeGalerias: async () => null }));
vi.mock("@/lib/historias/ajustes", () => ({ guardarAjustes: vi.fn() }));
vi.mock("@/lib/historias/cuentas", () => ({ ConexionHistoriasConfigError: class extends Error {}, conectarCuentasDnx: vi.fn() }));
vi.mock("@/lib/historias/panel-servidor", () => ({
  publicarYa: H.publicarYa,
  workspaceUsaHistorias: async () => H.usa,
  guardarHistoriasGaleria: vi.fn(),
  guardarProveedores: vi.fn(),
  rehacerHistoria: vi.fn(),
  reintentarHistoria: H.reintentar,
  releerCuestionario: vi.fn(),
  sacarHistoria: vi.fn(),
}));

import { publicarYa, reintentarHistoria } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  H.user = { id: 7 };
  H.level = "MANAGE";
  H.usa = true;
});

describe("acción publicarYa", () => {
  it("pasa `confirmado` tal cual al servidor, en el espacio de la sesión", async () => {
    await publicarYa("h1", true);
    expect(H.publicarYa).toHaveBeenCalledWith("w", "h1", { confirmado: true });
    await publicarYa("h1");
    expect(H.publicarYa).toHaveBeenLastCalledWith("w", "h1", { confirmado: undefined });
  });

  it("un `confirmado` que no es booleano no pasa", async () => {
    expect((await publicarYa("h1", "true")).ok).toBe(false);
    expect(H.publicarYa).not.toHaveBeenCalled();
  });

  it("sin gestionar Comunicación, o en un espacio sin historias: sin permiso", async () => {
    H.level = "VIEW";
    expect(await publicarYa("h1", true)).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    H.level = "MANAGE";
    H.usa = false;
    expect((await publicarYa("h1", true)).ok).toBe(false);
    expect(H.publicarYa).not.toHaveBeenCalled();
  });
});

describe("acción reintentarHistoria", () => {
  it("exige `confirmado` booleano y pasa al servidor el espacio de la sesión", async () => {
    expect((await reintentarHistoria("h1", "true")).ok).toBe(false);
    expect((await reintentarHistoria("h1")).ok).toBe(false);
    expect(H.reintentar).not.toHaveBeenCalled();
    await reintentarHistoria("h1", true);
    expect(H.reintentar).toHaveBeenCalledWith("w", "h1", { confirmado: true });
  });

  it("sin gestionar Comunicación: sin permiso", async () => {
    H.level = "VIEW";
    expect(await reintentarHistoria("h1", true)).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    expect(H.reintentar).not.toHaveBeenCalled();
  });
});
