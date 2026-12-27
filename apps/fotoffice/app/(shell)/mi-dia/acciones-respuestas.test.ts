import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("@/lib/circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({
  usuario: { id: 2 } as { id: number } | null, rol: "WORKSPACE_ADMIN" as string | null, revalidadas: [] as string[], resolver: vi.fn(), quitar: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: (ruta: string) => H.revalidadas.push(ruta) }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => H.usuario }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => ({ id: "w1", name: "DNX" }) }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: async () => H.rol }));
vi.mock("@/lib/bandeja/acciones", () => ({ responder: vi.fn() }));
vi.mock("@/lib/bandeja/ctx-de-usuario", () => ({ ctxDeUsuario: vi.fn() }));
vi.mock("@/lib/vigia/telegram", () => ({ quitarBotones: H.quitar }));
vi.mock("@/lib/vigia/propuestas", async (original) => ({ ...(await original<typeof import("@/lib/vigia/propuestas")>()), resolverPropuesta: H.resolver }));

const { resolverRespuesta } = await import("./acciones-respuestas");
const { respuestasParaAprobar } = await import("@/lib/vigia/mi-dia");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const AHORA = new Date("2026-12-28T18:00:00.000Z");

beforeEach(async () => {
  B.vaciar();
  H.usuario = { id: 2 };
  H.rol = "WORKSPACE_ADMIN";
  H.revalidadas = [];
  H.resolver.mockReset().mockResolvedValue({ ok: true, texto: "Enviado." });
  H.quitar.mockReset();
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: "w1", encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00.000Z") });
  await P.fotofficeVigiaAjustes.create({ data: { workspaceId: "w1", encendido: true, cuentasPropias: [4, 2] } });
});

describe("respuestasParaAprobar", () => {
  it("Daniel ve las de sus dos cuentas desde cualquiera de ellas; otra persona no ve ninguna", async () => {
    for (const [id, userId] of [["c1", 4], ["c2", 2]] as const) {
      await P.fotofficeWaChat.create({ data: { id, workspaceId: "w1", waId: `549${id}`, nombre: `Cliente ${id}`, asignadoUserId: userId, estado: "HUMANO", ultimoMensajeEn: AHORA } });
      await P.fotofficePropuesta.create({ data: { workspaceId: "w1", tipo: "MENSAJE", chatId: id, texto: "Hola", userId, estado: "PENDIENTE", origen: "VIGIA", datos: { asignadoUserId: userId, ultimoMensajeEn: AHORA.toISOString() }, venceEn: new Date(AHORA.getTime() + 3_600_000) } });
    }
    for (const quien of [4, 2]) expect((await respuestasParaAprobar("w1", quien, AHORA)).map((r) => r.cliente)).toEqual(["Cliente c1", "Cliente c2"]);
    expect((await respuestasParaAprobar("w1", 2, AHORA))[0]).toMatchObject({ vence: "hoy a las 16:00", enlace: "/bandeja/c1" });
    expect(await respuestasParaAprobar("w1", 995, AHORA)).toEqual([]);
  });
});

describe("resolverRespuesta", () => {
  it("resuelve con la sesión, le saca los botones a Telegram y refresca", async () => {
    expect(await resolverRespuesta({ id: "p1", accion: "ENVIAR" })).toEqual({ ok: true, texto: "Enviado." });
    expect(H.resolver).toHaveBeenCalledWith({ workspaceId: "w1", userId: 2, via: "SESION" }, "p1", { tipo: "ENVIAR" });
    expect(H.quitar).toHaveBeenCalledWith("w1", "p1");
    expect(H.revalidadas).toEqual(["/mi-dia"]);
  });
  it("corregir manda el texto nuevo", async () => {
    await resolverRespuesta({ id: "p1", accion: "CORREGIR", texto: "Otro texto" });
    expect(H.resolver.mock.calls[0][2]).toEqual({ tipo: "CORREGIR", texto: "Otro texto" });
  });
  it("sin sesión o con datos raros no hace nada", async () => {
    H.usuario = null;
    expect((await resolverRespuesta({ id: "p1", accion: "ENVIAR" })).ok).toBe(false);
    H.usuario = { id: 2 };
    expect((await resolverRespuesta({ id: "p1", accion: "BORRAR" as never })).ok).toBe(false);
    expect((await resolverRespuesta({ id: "p1", accion: "CORREGIR" })).ok).toBe(false);
    expect((await resolverRespuesta({ id: { gt: "" } as never, accion: "ENVIAR" })).ok).toBe(false);
    expect(H.resolver).not.toHaveBeenCalled();
  });
});
