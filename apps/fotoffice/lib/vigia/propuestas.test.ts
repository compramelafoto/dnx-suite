import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearBaseEnMemoria } from "../circuitos/base-en-memoria";

const H = vi.hoisted(() => ({ prisma: {} as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ get prisma() { return H.prisma; } }));
vi.mock("@/lib/bandeja/acciones", () => ({ responder: vi.fn() }));
vi.mock("@/lib/bandeja/ctx-de-usuario", () => ({ ctxDeUsuario: vi.fn() }));

import { anularPendientesDelChat, cerrarVencidas, crearPropuesta, propuestasPendientes, resolverPropuesta } from "./propuestas";

const WS = "ws1";
const AHORA = new Date("2026-12-28T18:00:00.000Z");
const min = (n: number) => new Date(AHORA.getTime() - n * 60_000);
const DANIEL = { workspaceId: WS, userId: 4, via: "TELEGRAM" as const };
const ENVIAR = { tipo: "ENVIAR" as const };
let base: ReturnType<typeof crearBaseEnMemoria>;
let responder: ReturnType<typeof vi.fn>;
let d: Parameters<typeof resolverPropuesta>[3];

const crear = (p: Partial<Parameters<typeof crearPropuesta>[0]> = {}) =>
  crearPropuesta({ workspaceId: WS, chatId: "c1", texto: "Hola Mariana 😊", userId: 4, origen: "VIGIA", ahora: AHORA, ...p });
async function nueva(p: Partial<Parameters<typeof crearPropuesta>[0]> = {}): Promise<string> {
  const r = await crear(p);
  if (!r.ok) throw new Error(r.error);
  return r.id;
}
const fila = async (id: string) => (await base.tablas.fotofficePropuesta.findFirst({ where: { id } })) as Record<string, unknown>;
const cambiarChat = (data: Record<string, unknown>) => base.tablas.fotofficeWaChat.update({ where: { id: "c1" }, data });

beforeEach(async () => {
  base = crearBaseEnMemoria();
  H.prisma = base.prisma as unknown as Record<string, unknown>;
  responder = vi.fn(async () => ({ ok: true, mensajeId: "m1", estadoEnvio: "ENVIADO" }));
  d = { ahora: AHORA, responder: responder as never, ctxDe: (async (workspaceId: string, userId: number) => ({ workspaceId, userId })) as never };
  await base.tablas.fotofficeVigiaAjustes.create({ data: { workspaceId: WS, encendido: true, cuentasPropias: [4, 2] } });
  await base.tablas.fotofficeWaChat.create({ data: { id: "c1", workspaceId: WS, waId: "549", nombre: "Mariana", estado: "HUMANO", asignadoUserId: 4, motivoPase: null, ultimoEntranteEn: min(70), ultimoMensajeEn: min(70) } });
});

describe("crearPropuesta", () => {
  it("vence cuando cierra la ventana o a las 24 horas, lo que ocurra primero", async () => {
    expect((await fila(await nueva())).venceEn).toEqual(new Date(min(70).getTime() + 24 * 3_600_000));
  });
  it("una nueva reemplaza a la anterior del mismo chat", async () => {
    const vieja = await nueva();
    const id = await nueva({ texto: "Otra" });
    expect([(await fila(vieja)).estado, (await fila(id)).estado]).toEqual(["RECHAZADA", "PENDIENTE"]);
  });
  it("no se propone con la ventana cerrada, en un chat ajeno, en una consulta disponible, sin texto ni en otro espacio", async () => {
    expect((await crear({ workspaceId: "otro" })).ok).toBe(false);
    expect((await crear({ texto: "  " })).ok).toBe(false);
    await cambiarChat({ asignadoUserId: 995 });
    expect((await crear()).ok).toBe(false);
    await cambiarChat({ asignadoUserId: null, motivoPase: "EVENTO" });
    expect((await crear()).ok).toBe(false);
    await cambiarChat({ asignadoUserId: 4, motivoPase: null, ultimoEntranteEn: min(24 * 60) });
    expect((await crear()).ok).toBe(false);
  });
});

describe("lo que se leyó de verdad", () => {
  const VISTO = { ultimoEntranteEn: min(70), ultimoMensajeEn: min(70) };
  it("si el cliente escribió después de leer el chat, no se guarda", async () => {
    await cambiarChat({ ultimoEntranteEn: min(1), ultimoMensajeEn: min(1) });
    expect(await crear({ visto: VISTO })).toMatchObject({ ok: false, cambio: true });
  });
  it("si alguien contestó después de leerlo, tampoco", async () => {
    await cambiarChat({ ultimoMensajeEn: min(1) });
    expect(await crear({ visto: VISTO })).toMatchObject({ ok: false, cambio: true });
    expect(base.datos.fotofficePropuesta).toHaveLength(0);
  });
  it("una respuesta del celular que llega tarde, con hora anterior a la propuesta, también la frena", async () => {
    const id = await nueva({ visto: VISTO });
    await cambiarChat({ ultimoMensajeEn: min(2) });
    expect((await resolverPropuesta(DANIEL, id, ENVIAR, d)).ok).toBe(false);
    expect(responder).not.toHaveBeenCalled();
  });
});

describe("resolverPropuesta: enviar", () => {
  it("envía con la cuenta que tiene el chat y un identificador propio", async () => {
    await cambiarChat({ asignadoUserId: 2 });
    const id = await nueva({ userId: 2 });
    const r = await resolverPropuesta(DANIEL, id, ENVIAR, d);
    expect(r.ok).toBe(true);
    expect(responder).toHaveBeenCalledWith(expect.objectContaining({ userId: 2 }), "c1", "Hola Mariana 😊", `prop-${id}`);
    expect(await fila(id)).toMatchObject({ estado: "HECHA", aprobadaPorUserId: 4, resueltaEn: AHORA });
  });
  it("un doble toque envía una sola vez", async () => {
    const id = await nueva();
    const r = await Promise.all([resolverPropuesta(DANIEL, id, ENVIAR, d), resolverPropuesta(DANIEL, id, ENVIAR, d)]);
    expect(responder).toHaveBeenCalledOnce();
    expect(r.filter((x) => x.ok)).toHaveLength(1);
  });
  it.each([
    ["el cliente escribió de nuevo", () => cambiarChat({ ultimoEntranteEn: min(1) })],
    ["alguien contestó desde el celular", () => base.tablas.fotofficeWaMensaje.create({ data: { workspaceId: WS, chatId: "c1", direccion: "SALIENTE", autor: "CELULAR", texto: "x", createdAt: new Date(AHORA.getTime() + 1000) } })],
    ["el chat se resolvió", () => cambiarChat({ estado: "RESUELTO", asignadoUserId: null })],
    ["el chat pasó a otra persona", () => cambiarChat({ asignadoUserId: 995 })],
  ])("no envía si %s", async (_n, cambio) => {
    const id = await nueva();
    await cambio();
    expect((await resolverPropuesta(DANIEL, id, ENVIAR, d)).ok).toBe(false);
    expect(responder).not.toHaveBeenCalled();
    expect((await fila(id)).estado).toBe("VENCIDA");
  });
  it("con un dato entre corchetes no envía y sigue pendiente", async () => {
    const id = await nueva({ texto: "Sale [precio]" });
    expect((await resolverPropuesta(DANIEL, id, ENVIAR, d)).ok).toBe(false);
    expect(responder).not.toHaveBeenCalled();
    expect((await fila(id)).estado).toBe("PENDIENTE");
  });
  it("vencida no envía", async () => {
    const id = await nueva();
    expect((await resolverPropuesta(DANIEL, id, ENVIAR, { ...d, ahora: new Date(AHORA.getTime() + 23 * 3_600_000) })).ok).toBe(false);
    expect(responder).not.toHaveBeenCalled();
    expect((await fila(id)).estado).toBe("VENCIDA");
  });
  it("sólo una cuenta propia puede resolverla, y sólo en su espacio", async () => {
    const id = await nueva();
    expect((await resolverPropuesta({ ...DANIEL, userId: 995 }, id, ENVIAR, d)).ok).toBe(false);
    expect((await resolverPropuesta({ ...DANIEL, workspaceId: "otro" }, id, ENVIAR, d)).ok).toBe(false);
    expect((await fila(id)).estado).toBe("PENDIENTE");
  });
  it("si WhatsApp lo rechaza queda como fallo, con el motivo, y no se reintenta", async () => {
    responder.mockResolvedValue({ ok: false, error: "No se pudo enviar" });
    const id = await nueva();
    expect(await resolverPropuesta(DANIEL, id, ENVIAR, d)).toEqual({ ok: false, texto: "No se pudo enviar" });
    expect(await fila(id)).toMatchObject({ estado: "FALLO", resultado: "No se pudo enviar" });
    await resolverPropuesta(DANIEL, id, ENVIAR, d);
    expect(responder).toHaveBeenCalledOnce();
  });
});

describe("resolverPropuesta: corregir y rechazar", () => {
  it("corregir envía el texto nuevo", async () => {
    const id = await nueva({ texto: "Sale [precio]" });
    expect((await resolverPropuesta(DANIEL, id, { tipo: "CORREGIR", texto: " Sale $10.000 " }, d)).ok).toBe(true);
    expect(responder.mock.calls[0][2]).toBe("Sale $10.000");
    expect((await fila(id)).texto).toBe("Sale $10.000");
  });
  it("rechazar no envía nada", async () => {
    const id = await nueva();
    expect((await resolverPropuesta(DANIEL, id, { tipo: "RECHAZAR" }, d)).ok).toBe(true);
    expect(responder).not.toHaveBeenCalled();
    expect((await fila(id)).estado).toBe("RECHAZADA");
  });
});

describe("listas y limpieza", () => {
  it("las pendientes de esas cuentas, sin las vencidas", async () => {
    const id = await nueva({ texto: "Sale [precio]", resumen: "Pregunta el precio" });
    expect(await propuestasPendientes(WS, [4, 2], AHORA)).toMatchObject([{ id, chatId: "c1", cliente: "Mariana", texto: "Sale [precio]", resumen: "Pregunta el precio", faltanDatos: true }]);
    expect(await propuestasPendientes(WS, [995], AHORA)).toEqual([]);
    expect(await propuestasPendientes(WS, [4], new Date(AHORA.getTime() + 25 * 3_600_000))).toEqual([]);
  });
  it.each([
    ["ya le contestaron", { ultimoMensajeEn: min(1) }],
    ["escribió de nuevo", { ultimoEntranteEn: min(1), ultimoMensajeEn: min(1) }],
    ["se resolvió", { estado: "RESUELTO" }],
    ["lo tiene otra persona", { asignadoUserId: 995 }],
  ])("no muestra la de un chat que cambió: %s", async (_n, cambio) => {
    await nueva();
    await cambiarChat(cambio);
    expect(await propuestasPendientes(WS, [4, 2], AHORA)).toEqual([]);
  });
  it("cierra las vencidas y las que quedaron a medio enviar", async () => {
    const a = await nueva();
    await base.tablas.fotofficePropuesta.create({ data: { id: "colgada", workspaceId: WS, tipo: "MENSAJE", origen: "VIGIA", userId: 4, estado: "EJECUTANDO", venceEn: AHORA, resueltaEn: min(20) } });
    await cerrarVencidas(WS, new Date(AHORA.getTime() + 25 * 3_600_000));
    expect([(await fila(a)).estado, (await fila("colgada")).estado]).toEqual(["VENCIDA", "FALLO"]);
  });
  it("citar la tarjeta anula la propuesta pendiente de ese chat", async () => {
    const id = await nueva();
    await anularPendientesDelChat(WS, "c1", AHORA);
    expect((await fila(id)).estado).toBe("RECHAZADA");
  });
});
