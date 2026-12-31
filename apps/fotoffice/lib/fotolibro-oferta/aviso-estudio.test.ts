import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));

const { avisarEstudioPedidoOferta } = await import("./aviso-estudio");

const DATOS = {
  workspaceId: "ws-1",
  pedidoId: "ped-1",
  numero: "P-120",
  galeria: { numero: "G-1", nombre: "XV de Ana", ownerUserId: 7 },
  cliente: { nombre: "Ana Gómez", email: "ana@x.com", telefono: "3410000000" },
  forma: "UN_PAGO" as const,
  cuotas: 1,
  total: 536_000,
  primeraTransferencia: 536_001,
};

const enviarInterno = vi.fn(async () => ({ status: "SENT" as const }));

beforeEach(() => {
  vi.clearAllMocks();
  B.vaciar();
  B.agregar("workspaceMembership", { workspaceId: "ws-1", userId: 7, role: "WORKSPACE_MEMBER", createdAt: new Date("2026-01-02") });
  B.agregar("workspaceMembership", { workspaceId: "ws-1", userId: 1, role: "WORKSPACE_OWNER", createdAt: new Date("2026-01-01") });
  B.agregar("user", { id: 7, email: "responsable@estudio.com" });
  B.agregar("user", { id: 1, email: "dueno@estudio.com" });
});

describe("aviso al estudio del pedido de fotolibro", () => {
  it("va al responsable de la galería con los datos del pedido y el enlace al panel", async () => {
    const r = await avisarEstudioPedidoOferta(DATOS, { enviarInterno: enviarInterno as never, appOrigin: "https://app.test" });
    expect(r).toBe("ENVIADO");
    const m = (enviarInterno.mock.calls[0] as unknown as [{ to: string; subject: string; text: string }])[0];
    expect(m.to).toBe("responsable@estudio.com");
    expect(m.subject).toBe("Nuevo pedido de fotolibro: Ana Gómez");
    const texto = m.text.replace(/ /g, " ");
    for (const t of ["ana@x.com", "3410000000", "G-1 (XV de Ana)", "1 solo pago", "$ 536.000", "$ 536.001", "P-120", "https://app.test/pedidos/ped-1"]) {
      expect(texto).toContain(t);
    }
  });

  it("si el responsable ya no está, va al dueño; sin correo válido no se manda", async () => {
    B.datos.workspaceMembership.splice(0, 1);
    await avisarEstudioPedidoOferta(DATOS, { enviarInterno: enviarInterno as never });
    expect((enviarInterno.mock.calls[0] as unknown as [{ to: string }])[0].to).toBe("dueno@estudio.com");
    B.datos.user.find((u) => u.id === 1)!.email = "no-es-correo";
    expect(await avisarEstudioPedidoOferta(DATOS, { enviarInterno: enviarInterno as never })).toBe("SIN_CORREO");
  });

  it("un envío que falla no lanza", async () => {
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await avisarEstudioPedidoOferta(DATOS, { enviarInterno: async () => Promise.reject(new Error("smtp")) });
    expect(r).toBe("ERROR");
    expect(JSON.stringify(errores.mock.calls)).not.toMatch(/Ana|ana@x/);
    errores.mockRestore();
  });
});
