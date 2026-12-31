import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));

const { liberarVencidas } = await import("./liberar");
const A = await import("../acciones");

const AHORA = new Date("2026-12-21T15:00:00.000Z");
const HORA = 3_600_000;
const personas = vi.fn(async () => [{ userId: 5, nombre: "Cami", puedeOperar: true }]);
const deps = { personas };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const chats = () => B.datos.fotofficeWaChat;
const mensajes = () => B.datos.fotofficeWaMensaje;

async function tomada(p: Record<string, unknown> = {}) {
  return (await P.fotofficeWaChat.create({
    data: {
      workspaceId: "w1", waId: `549341${Math.random().toString().slice(2, 9)}`, ultimoMensajeEn: new Date(AHORA.getTime() - 25 * HORA),
      estado: "HUMANO", motivoPase: "EVENTO", asignadoUserId: 5, vendedorUserId: 5, tomadoEn: new Date(AHORA.getTime() - 25 * HORA),
      liberarSiSinRespuestaEn: new Date(AHORA.getTime() - HORA), ...p,
    },
  })) as { id: string };
}

beforeEach(() => {
  B.vaciar();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("liberarVencidas", () => {
  it("libera la vencida sin respuesta (vuelve al bot y a Disponibles), con el SISTEMA a nombre de quien la tenía", async () => {
    const { id } = await tomada();
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    expect(chats().find((c) => c.id === id)).toMatchObject({
      estado: "BOT", botPausadoHasta: null, asignadoUserId: null, vendedorUserId: null, tomadoEn: null, liberarSiSinRespuestaEn: null, motivoPase: "EVENTO",
    });
    expect(mensajes()).toHaveLength(1);
    expect(mensajes()[0]).toMatchObject({ chatId: id, direccion: "SISTEMA", texto: "Volvió a Disponibles: Cami no le escribió en 24 h", autorUserId: 5 });
  });

  it("no toca la que ya contestó (sin plazo) ni la de plazo futuro", async () => {
    await tomada({ liberarSiSinRespuestaEn: null });
    await tomada({ liberarSiSinRespuestaEn: new Date(AHORA.getTime() + HORA) });
    expect(await liberarVencidas(AHORA, deps)).toBe(0);
    expect(chats().every((c) => c.asignadoUserId === 5)).toBe(true);
    expect(mensajes()).toHaveLength(0);
  });

  it("no toca un chat que ya no está en HUMANO aunque le haya quedado la fecha", async () => {
    await tomada({ estado: "BOT" });
    expect(await liberarVencidas(AHORA, deps)).toBe(0);
    expect(chats()[0].asignadoUserId).toBe(5);
  });

  it("es idempotente: la segunda corrida devuelve 0", async () => {
    await tomada();
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    expect(await liberarVencidas(AHORA, deps)).toBe(0);
    expect(mensajes()).toHaveLength(1);
  });

  it("I3: los presupuestos sin pedido de quien la tenía quedan sin vendedor/a y los recibe la siguiente que la toma", async () => {
    B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu" });
    B.agregar("fotofficePresupuesto", { id: "p-suyo", workspaceId: "w1", clientId: "c1", consultaLeadId: "l1", vendedorUserId: 5, ownerUserId: 5 });
    B.agregar("fotofficePresupuesto", { id: "p-con-pedido", workspaceId: "w1", clientId: "c1", consultaLeadId: "l2", vendedorUserId: 5, ownerUserId: 5 });
    B.agregar("fotofficePresupuesto", { id: "p-otro-cliente", workspaceId: "w1", clientId: "c2", consultaLeadId: "l3", vendedorUserId: 5, ownerUserId: 5 });
    B.agregar("fotofficePedido", { id: "ped1", workspaceId: "w1", number: 1, clientId: "c1", presupuestoId: "p-con-pedido" });
    const { id } = await tomada({ clientId: "c1", ultimoEntranteEn: new Date(AHORA.getTime() - HORA) });
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    const por = (pid: string) => B.datos.fotofficePresupuesto.find((p) => p.id === pid);
    expect(por("p-suyo")).toMatchObject({ vendedorUserId: null, ownerUserId: 5 });
    expect(por("p-con-pedido")).toMatchObject({ vendedorUserId: 5 });
    expect(por("p-otro-cliente")).toMatchObject({ vendedorUserId: 5 });
    const SABI = { workspaceId: "w1", userId: 6, userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels: { "whatsapp-inbox": "MANAGE" } } as never };
    expect(await A.tomar(SABI, id, { ahora: AHORA, personas })).toMatchObject({ ok: true });
    expect(por("p-suyo")).toMatchObject({ vendedorUserId: 6, ownerUserId: 6 });
  });

  it("si no encuentra el nombre, igual la libera", async () => {
    await tomada({ asignadoUserId: 8 });
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    expect(mensajes()[0].texto).toBe("Volvió a Disponibles: quien la tomó no le escribió en 24 h");
  });

  it("la consulta vuelve a quedar sin dueña y sus presupuestos sin pedido sin vendedor/a", async () => {
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: "w1", status: "QUOTED" });
    B.agregar("fotofficeConsulta", { id: "co1", workspaceId: "w1", leadId: "l1", clientId: "c1", vendedoraUserId: 5 });
    B.agregar("fotofficePresupuesto", { id: "p1", workspaceId: "w1", clientId: "c1", consultaLeadId: "l1", status: "ENVIADO", vendedorUserId: 5 });
    await tomada({ clientId: "c1" });
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    expect(B.datos.fotofficeConsulta[0].vendedoraUserId).toBeNull();
    expect(B.datos.fotofficePresupuesto[0].vendedorUserId).toBeNull();
  });
});
