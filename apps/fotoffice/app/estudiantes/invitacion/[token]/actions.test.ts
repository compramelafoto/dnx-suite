import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  buscar: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  reset: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@repo/db", () => ({ prisma: { user: { findUnique: M.findUnique, upsert: M.upsert } } }));
vi.mock("@repo/auth", () => ({ requestPasswordReset: M.reset }));
vi.mock("@/lib/registro-docente/cuentas-servidor", () => ({
  buscarInvitacion: M.buscar,
  aceptarInvitacion: vi.fn(),
}));

const { crearContrasenaAction } = await import("./actions");

const fd = (token: string) => {
  const f = new FormData();
  f.set("token", token);
  return f;
};

beforeEach(() => {
  vi.resetAllMocks();
  process.env.APP_URL = "https://app.test";
  M.buscar.mockResolvedValue({
    id: "i1", email: "a@x.com", estado: "PENDIENTE", estudiante: { nombre: "A", vinculado: false },
    curso: "c", escuela: "e", docente: "d",
  });
});

describe("crearContrasenaAction", () => {
  it("un usuario que ya tiene contraseña recibe INICIAR_SESION y no se manda ningún correo", async () => {
    M.findUnique.mockResolvedValue({ id: 1, password: "hash" });
    const r = await crearContrasenaAction(undefined, fd("tok"));
    expect(r.estado).toBe("INICIAR_SESION");
    expect(r.mensaje).toBe("Ya tenés una cuenta con este correo. Iniciá sesión.");
    expect(M.reset).not.toHaveBeenCalled();
    expect(M.upsert).not.toHaveBeenCalled();
  });

  it("una invitación inexistente no crea usuario ni manda correo", async () => {
    M.buscar.mockResolvedValue(null);
    const r = await crearContrasenaAction(undefined, fd("tok"));
    expect(r.estado).toBe("INVALIDA");
    expect(M.upsert).not.toHaveBeenCalled();
    expect(M.reset).not.toHaveBeenCalled();
  });
});
