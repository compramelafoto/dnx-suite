import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/integrations/telegram/credentials", () => ({ leerTokenTelegram: vi.fn(async () => "tok") }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));
vi.mock("@/lib/access/acceso", () => ({ resolverAcceso: vi.fn() }));
vi.mock("@/lib/modules/gating", () => ({ isModuleEnabledForWorkspace: vi.fn(async () => true) }));

const SIN_TABLAS = vi.hoisted(() => ({ activo: false }));
vi.mock("./propuestas", async (original) => {
  const real = await original<typeof import("./propuestas")>();
  return { ...real, propuestaDeTarjeta: async (...a: Parameters<typeof real.propuestaDeTarjeta>) => {
    if (SIN_TABLAS.activo) throw new Error("P2021");
    return real.propuestaDeTarjeta(...a);
  } };
});

const V = await import("./telegram");
const { atenderRespuesta } = await import("../bandeja/telegram");
const { crearPropuesta } = await import("./propuestas");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const AHORA = new Date("2026-12-28T18:00:00.000Z");
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000);
const TG = "555";
const CONEXION = {
  id: "conexion0001", workspaceId: "w1", botId: "1", botUsername: "bot", chatId: TG, chatNombre: "Daniel", linkCode: null, linkCodeExpiresAt: null,
  webhookSecretHash: "x", linkedAt: AHORA, connectedByUserId: 4, bandejaActiva: true,
};
const ctx = (userId: number) => ({ workspaceId: "w1", userId, userLabel: "Daniel", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: { "whatsapp-inbox": "MANAGE" } } });

function deps() {
  let n = 100;
  const api = { mandar: vi.fn(async (..._a: unknown[]): Promise<string | null> => String(n++)), contestar: vi.fn(async (..._a: unknown[]) => undefined), botones: vi.fn(async (..._a: unknown[]) => undefined) };
  const responder = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, mensajeId: "m1", estadoEnvio: "ENVIADO" }));
  return {
    api, responder, ahora: AHORA, origen: "https://fo.test", leerToken: async () => "tok", conexionDe: async () => CONEXION,
    ctxDe: async () => ctx(4), ctxDeUsuario: async (_w: string, u: number) => ctx(u), tomar: vi.fn(async () => ({ ok: true as const })), derivar: vi.fn(async () => ({ ok: true as const, cambio: true })),
  };
}
type D = Parameters<typeof V.atenderBotonVigia>[2];
const boton = (data: string, p: Record<string, unknown> = {}) => ({ tipo: "BOTON" as const, callbackId: "cb", chatId: TG, deId: TG, messageId: "100", data, ...p });
const DATOS = { nombre: "Mariana", desde: hace(70), cierre: new Date("2026-12-29T16:50:00.000Z"), ahora: AHORA, resumen: null, propuesta: "Hola 😊", tipo: "ESPERA" as const };

async function chat(p: Record<string, unknown> = {}) {
  return (await P.fotofficeWaChat.create({ data: { workspaceId: "w1", waId: "549341", nombre: "Mariana", estado: "HUMANO", asignadoUserId: 4, motivoPase: null, ultimoMensajeEn: hace(70), ultimoEntranteEn: hace(70), ...p } })) as { id: string };
}
async function conTarjeta(d: ReturnType<typeof deps>, p: Record<string, unknown> = {}, texto = "Hola 😊") {
  const c = await chat(p);
  const r = await crearPropuesta({ workspaceId: "w1", chatId: c.id, texto, userId: (p.asignadoUserId as number) ?? 4, origen: "VIGIA", ahora: AHORA });
  if (!r.ok) throw new Error(r.error);
  await V.mandarTarjetaPropia("w1", { ...DATOS, chatId: c.id, propuestaId: r.id, propuesta: texto }, d as unknown as D);
  return { chatId: c.id, id: r.id };
}
const estado = async (id: string) => (await P.fotofficePropuesta.findFirst({ where: { id } })).estado as string;

beforeEach(async () => {
  B.vaciar();
  B.agregar("user", { id: 4, name: "Daniel", email: "d@x.com" });
  await P.fotofficeVigiaAjustes.create({ data: { workspaceId: "w1", encendido: true, cuentasPropias: [4, 2] } });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("mandar", () => {
  it("la tarjeta propia queda atada al chat y a la propuesta", async () => {
    const d = deps();
    const { id, chatId } = await conTarjeta(d);
    expect(await P.fotofficePropuesta.findFirst({ where: { id } })).toMatchObject({ telegramChatId: TG, telegramMessageId: "100" });
    expect(B.datos.fotofficeWaTelegramAviso).toMatchObject([{ chatId, telegramMessageId: "100" }]);
  });
  it("si Telegram no la acepta, avisa que no salió", async () => {
    const d = deps();
    d.api.mandar.mockResolvedValue(null);
    const c = await chat();
    expect(await V.mandarTarjetaPropia("w1", { ...DATOS, chatId: c.id, propuestaId: null }, d as unknown as D)).toBe(false);
  });
});

describe("botones", () => {
  it("Enviar manda la propuesta, le saca los botones y cuenta cómo salió", async () => {
    const d = deps();
    const { id } = await conTarjeta(d);
    expect(await V.atenderBotonVigia(CONEXION, boton(`vg:e:${id}`), d as unknown as D)).toBe(true);
    expect(d.responder.mock.calls[0].slice(1)).toEqual([expect.any(String), "Hola 😊", `prop-${id}`]);
    expect(await estado(id)).toBe("HECHA");
    expect(d.api.botones).toHaveBeenCalledWith("tok", TG, "100", expect.anything());
    expect(d.api.mandar.mock.calls.at(-1)![2]).toContain("✅ Enviado a Mariana");
  });
  it("desde otro chat de Telegram se rechaza", async () => {
    const d = deps();
    const { id } = await conTarjeta(d);
    await V.atenderBotonVigia(CONEXION, boton(`vg:e:${id}`, { deId: "666" }), d as unknown as D);
    await V.atenderBotonVigia(CONEXION, boton(`vg:e:${id}`, { chatId: "666", deId: "666" }), d as unknown as D);
    expect(d.responder).not.toHaveBeenCalled();
    expect(await estado(id)).toBe("PENDIENTE");
  });
  it("No hace falta la descarta; Corregir explica cómo", async () => {
    const d = deps();
    const { id } = await conTarjeta(d);
    await V.atenderBotonVigia(CONEXION, boton(`vg:c:${id}`), d as unknown as D);
    expect(d.api.contestar.mock.calls[0][2]).toMatch(/citá/i);
    expect(await estado(id)).toBe("PENDIENTE");
    await V.atenderBotonVigia(CONEXION, boton(`vg:n:${id}`), d as unknown as D);
    expect(await estado(id)).toBe("RECHAZADA");
    expect(d.responder).not.toHaveBeenCalled();
  });
  it("Pasármelo: el de otra persona se deriva; el que no tiene nadie se toma", async () => {
    const d = deps();
    const ajeno = await chat({ asignadoUserId: 995 });
    const libre = await chat({ asignadoUserId: null, waId: "549342" });
    await V.atenderBotonVigia(CONEXION, boton(`vg:p:${ajeno.id}`), d as unknown as D);
    expect(d.derivar).toHaveBeenCalledWith(expect.anything(), ajeno.id, 4);
    await V.atenderBotonVigia(CONEXION, boton(`vg:p:${libre.id}`), d as unknown as D);
    expect(d.tomar).toHaveBeenCalledWith(expect.anything(), libre.id);
  });
  it("un botón que no es del vigía no lo atiende", async () => {
    expect(await V.atenderBotonVigia(CONEXION, boton("bj:r:c1"), deps() as unknown as D)).toBe(false);
  });
});

describe("citar la tarjeta", () => {
  const cita = (texto: string, messageId = "900") => ({ tipo: "RESPUESTA" as const, chatId: TG, chatPrivado: true, deId: TG, messageId, respondeA: "100", texto });
  it("envía lo que escribió Daniel con la cuenta que tiene el chat, y la propuesta queda resuelta", async () => {
    const d = deps();
    const { id } = await conTarjeta(d, { asignadoUserId: 2 });
    expect(await atenderRespuesta(CONEXION, cita("Mejor así"), d as never)).toBe(true);
    expect(d.responder).toHaveBeenCalledOnce();
    expect(d.responder.mock.calls[0]).toEqual([expect.objectContaining({ userId: 2 }), expect.any(String), "Mejor así", "tg-conexion0001-900"]);
    expect(await estado(id)).toBe("HECHA");
  });
  it("si el cliente escribió de nuevo, frena y lo cuenta", async () => {
    const d = deps();
    const { id, chatId } = await conTarjeta(d);
    await P.fotofficeWaChat.update({ where: { id: chatId }, data: { ultimoEntranteEn: hace(1) } });
    await atenderRespuesta(CONEXION, cita("Mejor así"), d as never);
    expect(d.responder).not.toHaveBeenCalled();
    expect(await estado(id)).toBe("VENCIDA");
    expect(d.api.mandar.mock.calls.at(-1)![2]).toContain("escribió de nuevo");
  });
  it("sin las tablas del vigía, lo citado sale igual por el camino de siempre", async () => {
    const d = deps();
    const c = await chat();
    await P.fotofficeWaTelegramAviso.create({ data: { workspaceId: "w1", conexionId: CONEXION.id, chatId: c.id, telegramChatId: TG, telegramMessageId: "100" } });
    SIN_TABLAS.activo = true;
    await atenderRespuesta(CONEXION, cita("Hola"), d as never);
    SIN_TABLAS.activo = false;
    expect(d.responder).toHaveBeenCalledOnce();
  });
  it("citar otro aviso del mismo chat también anula la propuesta pendiente", async () => {
    const d = deps();
    const { id, chatId } = await conTarjeta(d);
    await P.fotofficeWaTelegramAviso.create({ data: { workspaceId: "w1", conexionId: CONEXION.id, chatId, telegramChatId: TG, telegramMessageId: "50" } });
    await atenderRespuesta(CONEXION, { ...cita("Hola"), respondeA: "50" }, d as never);
    expect(d.responder).toHaveBeenCalledOnce();
    expect(await estado(id)).toBe("RECHAZADA");
  });
});
