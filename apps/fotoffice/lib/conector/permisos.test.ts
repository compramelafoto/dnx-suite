import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn() }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleAction: async () => true }));
vi.mock("@/lib/modules/gating", () => ({ isModuleEnabledForWorkspace: async () => true }));
vi.mock("@/lib/access/acceso", () => ({
  resolverAcceso: async (userId: number, workspaceId: string) => ({
    role: B.datos.workspaceMembership.find((m) => m.userId === userId && m.workspaceId === workspaceId)?.role ?? null, levels: { clients: "MANAGE" },
  }),
}));

const { cargarPersona, espaciosHabilitados } = await import("./persona");
const A = await import("./ajustes");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const AHORA = new Date("2026-12-30T15:00:00.000Z");
const duena = (workspaceId = "w1") => ({ workspaceId, role: "WORKSPACE_OWNER" });

beforeEach(async () => {
  B.vaciar();
  for (const id of ["w1", "w2"]) B.agregar("workspace", { id, name: `Estudio ${id}` });
  for (const [id, workspaceId, role] of [[4, "w1", "WORKSPACE_OWNER"], [2, "w1", "WORKSPACE_ADMIN"], [995, "w1", "STAFF"], [50, "w2", "WORKSPACE_OWNER"], [60, "w1", "COLLABORATOR"]] as const) {
    B.agregar("user", { id, name: `P${id}`, email: `${id}@x.com`, isBlocked: false });
    await P.workspaceMembership.create({ data: { workspaceId, userId: id, role } });
  }
  await A.cambiarEstudio(duena(), true);
  for (const userId of [4, 995, 60]) await A.atarConexion({ clientId: "cl", userId, workspaceId: "w1" }, AHORA);
});

describe("quién entra", () => {
  it("el dueño entra con el estudio encendido; apagarlo lo corta", async () => {
    expect(await cargarPersona(4, "cl")).toMatchObject({ userId: 4, workspaceId: "w1", userLabel: "P4", role: "WORKSPACE_OWNER", cuentasPropias: [4], vigia: false });
    await A.cambiarEstudio(duena(), false);
    expect(await cargarPersona(4, "cl")).toBeNull();
  });
  it("alguien del equipo necesita además su propio permiso", async () => {
    expect(await cargarPersona(995, "cl")).toBeNull();
    await A.cambiarPersona(duena(), 995, true);
    expect(await cargarPersona(995, "cl")).toMatchObject({ workspaceId: "w1", role: "STAFF", vigia: false });
    await A.cambiarPersona(duena(), 995, false);
    expect(await cargarPersona(995, "cl")).toBeNull();
  });
  it("bloqueada, fuera del estudio, colaboradora externa o sin conexión atada: no", async () => {
    await A.cambiarPersona(duena(), 995, true);
    await A.cambiarPersona(duena(), 60, true);
    expect(await cargarPersona(60, "cl")).toBeNull();
    expect(await cargarPersona(4, "otro")).toBeNull();
    B.datos.user.find((u) => u.id === 4)!.isBlocked = true;
    expect(await cargarPersona(4, "cl")).toBeNull();
    B.datos.workspaceMembership = B.datos.workspaceMembership.filter((m) => m.userId !== 995);
    expect(await cargarPersona(995, "cl")).toBeNull();
  });
  it("las cuentas del vigía sólo valen para quien está en la lista y administra", async () => {
    await P.fotofficeVigiaAjustes.create({ data: { workspaceId: "w1", cuentasPropias: [4, 995] } });
    await A.cambiarPersona(duena(), 995, true);
    expect(await cargarPersona(4, "cl")).toMatchObject({ cuentasPropias: [4, 995], vigia: true });
    expect(await cargarPersona(995, "cl")).toMatchObject({ cuentasPropias: [995], vigia: false });
  });
});

describe("a qué estudio se conecta", () => {
  it("sólo ofrece estudios encendidos donde la persona puede", async () => {
    expect(await espaciosHabilitados(4)).toEqual([{ id: "w1", nombre: "Estudio w1" }]);
    expect(await espaciosHabilitados(50)).toEqual([]);
    expect(await espaciosHabilitados(995)).toEqual([]);
  });
  it("cambiar de estudio anula los tokens anteriores de esa conexión; repetir el mismo, no", async () => {
    await P.workspaceMembership.create({ data: { workspaceId: "w2", userId: 4, role: "WORKSPACE_OWNER" } });
    await A.cambiarEstudio(duena("w2"), true);
    await P.mcpOAuthToken.create({ data: { clientId: "cl", userId: 4, accessHash: "a", refreshHash: "b" } });
    await P.mcpOAuthToken.create({ data: { clientId: "otro", userId: 4, accessHash: "c", refreshHash: "d" } });
    await A.atarConexion({ clientId: "cl", userId: 4, workspaceId: "w1" }, AHORA);
    expect(B.datos.mcpOAuthToken.map((t) => t.revokedAt)).toEqual([null, null]);
    await A.atarConexion({ clientId: "cl", userId: 4, workspaceId: "w2" }, AHORA);
    expect(B.datos.mcpOAuthToken.map((t) => t.revokedAt)).toEqual([AHORA, null]);
    expect(await cargarPersona(4, "cl")).toMatchObject({ workspaceId: "w2" });
  });
});

describe("configuración", () => {
  it("sólo dueño o administrador cambian los interruptores, y sólo de su equipo", async () => {
    for (const role of ["STAFF", "COLLABORATOR", null]) {
      expect((await A.cambiarEstudio({ workspaceId: "w1", role }, false)).ok).toBe(false);
      expect((await A.cambiarPersona({ workspaceId: "w1", role }, 995, true)).ok).toBe(false);
      expect((await A.desconectar({ workspaceId: "w1", role }, B.datos.fotofficeConectorConexion[0].id as string, AHORA)).ok).toBe(false);
    }
    expect((await A.cambiarPersona(duena(), 50, true)).ok).toBe(false);
    expect(B.datos.fotofficeConectorPersona).toHaveLength(0);
  });
  it("desconectar anula los tokens; una conexión de otro estudio no existe", async () => {
    await P.mcpOAuthToken.create({ data: { clientId: "cl", userId: 4, accessHash: "a", refreshHash: "b" } });
    const id = B.datos.fotofficeConectorConexion.find((c) => c.userId === 4)!.id as string;
    expect((await A.desconectar(duena("w2"), id, AHORA)).ok).toBe(false);
    expect((await A.desconectar(duena(), id, AHORA)).ok).toBe(true);
    expect(B.datos.mcpOAuthToken[0].revokedAt).toEqual(AHORA);
    expect(await cargarPersona(4, "cl")).toBeNull();
  });
});
