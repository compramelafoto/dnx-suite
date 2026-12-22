import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));

const { liberarVencidas } = await import("./liberar");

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
  it("libera la vencida sin respuesta, con el SISTEMA a nombre de quien la tenía", async () => {
    const { id } = await tomada();
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    expect(chats().find((c) => c.id === id)).toMatchObject({
      estado: "HUMANO", asignadoUserId: null, vendedorUserId: null, tomadoEn: null, liberarSiSinRespuestaEn: null, motivoPase: "EVENTO",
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

  it("si no encuentra el nombre, igual la libera", async () => {
    await tomada({ asignadoUserId: 8 });
    expect(await liberarVencidas(AHORA, deps)).toBe(1);
    expect(mensajes()[0].texto).toBe("Volvió a Disponibles: quien la tomó no le escribió en 24 h");
  });
});
