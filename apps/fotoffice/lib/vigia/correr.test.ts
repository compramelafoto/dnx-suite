import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const T = vi.hoisted(() => ({
  mandarTarjetaPropia: vi.fn(), mandarAvisoAjeno: vi.fn(), mandarAvisoPersona: vi.fn(), mandarLista: vi.fn(), mandarTexto: vi.fn(), tieneTelegram: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("./telegram", () => T);
vi.mock("@/lib/bandeja/acciones", () => ({ responder: vi.fn() }));
vi.mock("@/lib/bandeja/ctx-de-usuario", () => ({ ctxDeUsuario: vi.fn() }));

const { correrVigia, elegirAvisada } = await import("./correr");
const { resolverPropuesta } = await import("./propuestas");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const W = "w1";
const AHORA = new Date("2026-12-28T18:00:00.000Z"); // 15:00 en Argentina
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000);
const luego = (min: number) => new Date(AHORA.getTime() + min * 60_000);
const redactar = vi.fn();
const correr = (ahora = AHORA, o: Record<string, unknown> = {}) => correrVigia(W, ahora, { redactar, ...o });
let n = 0;

async function chat(p: Record<string, unknown> = {}) {
  n++;
  const cuando = (p.ultimoEntranteEn as Date) ?? hace(70);
  return (await P.fotofficeWaChat.create({
    data: { id: `c${n}`, workspaceId: W, waId: `54934${n}`, nombre: `Cliente ${n}`, estado: "HUMANO", asignadoUserId: 4, marca: null, motivoPase: null, ultimoMensajeEn: cuando, ultimoEntranteEn: cuando, ...p },
  })) as { id: string };
}
const avisos = () => B.datos.fotofficeVigiaAviso;

beforeEach(async () => {
  B.vaciar();
  n = 0;
  for (const f of Object.values(T)) f.mockReset().mockResolvedValue(true);
  redactar.mockReset().mockResolvedValue({ clase: "necesita_respuesta", resumen: "Pregunta", respuesta: "Hola 😊" });
  for (const [id, name] of [[4, "DNX Owner"], [995, "Sabi"], [997, "Cami"]] as const) {
    B.agregar("user", { id, name, email: `${id}@x.com` });
    await P.workspaceMembership.create({ data: { workspaceId: W, userId: id, role: id === 4 ? "WORKSPACE_OWNER" : "STAFF" } });
  }
  await P.fotofficeWaConexion.create({ data: { workspaceId: W, atencionUserIds: [995, 997] } });
  await P.fotofficeVigiaAjustes.create({ data: { workspaceId: W, encendido: true, encendidoDesde: hace(10_000), cuentasPropias: [4, 2] } });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("chats de Daniel", () => {
  it("a los 60 minutos manda la tarjeta con la propuesta; antes, nada", async () => {
    const c = await chat({ ultimoEntranteEn: hace(59) });
    expect(await correr()).toMatchObject({ avisos: 0 });
    expect(await correr(luego(1))).toMatchObject({ avisos: 1, fallidos: 0 });
    const [p] = B.datos.fotofficePropuesta;
    expect(p).toMatchObject({ chatId: c.id, texto: "Hola 😊", userId: 4, origen: "VIGIA", estado: "PENDIENTE" });
    expect(T.mandarTarjetaPropia).toHaveBeenCalledWith(W, expect.objectContaining({ chatId: c.id, propuestaId: p.id, propuesta: "Hola 😊", tipo: "ESPERA" }), expect.anything());
  });
  it("la propuesta sale con la cuenta que tiene el chat", async () => {
    await chat({ asignadoUserId: 2 });
    await correr();
    expect(B.datos.fotofficePropuesta[0].userId).toBe(2);
  });
  it("si la IA no responde, el aviso sale igual sin propuesta", async () => {
    redactar.mockResolvedValue(null);
    await chat();
    expect(await correr()).toMatchObject({ avisos: 1 });
    expect(T.mandarTarjetaPropia).toHaveBeenCalledWith(W, expect.objectContaining({ propuestaId: null, propuesta: null }), expect.anything());
  });
  it("un cierre no avisa, ni ahora ni antes de que cierre la ventana", async () => {
    redactar.mockResolvedValue({ clase: "cierre", resumen: "Agradece", respuesta: null });
    await chat();
    expect(await correr()).toMatchObject({ avisos: 0, cerrados: 1 });
    await correr(new Date(hace(70).getTime() + 22 * 3_600_000));
    expect(T.mandarTarjetaPropia).not.toHaveBeenCalled();
    expect(redactar).toHaveBeenCalledOnce();
  });
  it("el último aviso reutiliza la propuesta pendiente", async () => {
    await chat({ ultimoEntranteEn: hace(300) });
    await correr();
    await correr(luego(17 * 60)); // 8:00, faltan 2 h
    expect(T.mandarTarjetaPropia.mock.calls.map((c) => c[1].tipo)).toEqual(["ESPERA", "CIERRE"]);
    expect(B.datos.fotofficePropuesta).toHaveLength(1);
    expect(redactar).toHaveBeenCalledOnce();
  });
});

describe("chats del equipo", () => {
  it("asignado a alguien con Telegram: le llega a esa persona", async () => {
    const c = await chat({ asignadoUserId: 997 });
    await correr();
    expect(T.mandarAvisoPersona).toHaveBeenCalledWith(W, 997, expect.objectContaining({ chatId: c.id, propuesta: "Hola 😊" }), expect.anything());
    expect(T.mandarTarjetaPropia).not.toHaveBeenCalled();
    expect(B.datos.fotofficePropuesta).toHaveLength(0);
  });
  it("sin responsable: se reparte entre Sabi y Cami, y la espera siguiente va a la misma", async () => {
    await chat({ asignadoUserId: 995 });
    const libre = await chat({ asignadoUserId: null });
    await correr();
    expect(avisos().find((a) => a.refId === libre.id)?.avisadoUserId).toBe(997);
    await chat({ asignadoUserId: 997 });
    await chat({ asignadoUserId: 997 });
    await P.fotofficeWaChat.update({ where: { id: libre.id }, data: { ultimoEntranteEn: luego(10), ultimoMensajeEn: luego(10) } });
    await correr(luego(80));
    expect(avisos().filter((a) => a.refId === libre.id).map((a) => a.avisadoUserId)).toEqual([997, 997]);
  });
  it("el vigía no asigna el chat ni le escribe al cliente", async () => {
    const c = await chat({ asignadoUserId: null });
    await correr();
    expect(await P.fotofficeWaChat.findFirst({ where: { id: c.id } })).toMatchObject({ asignadoUserId: null, estado: "HUMANO" });
    expect(B.datos.fotofficeWaMensaje).toHaveLength(0);
  });
  it("si no conectó su Telegram, va a Daniel diciendo a quién le toca", async () => {
    T.tieneTelegram.mockResolvedValue(false);
    await chat({ asignadoUserId: 995 });
    await correr();
    expect(T.mandarAvisoAjeno).toHaveBeenCalledWith(W, expect.objectContaining({ responsable: "Sabi", motivo: "SIN_TELEGRAM" }), expect.anything());
  });
  it("antes del cierre avisa a Daniel, sea de quien sea", async () => {
    await chat({ asignadoUserId: 995, ultimoEntranteEn: hace(21 * 60) });
    await correr();
    expect(T.mandarAvisoAjeno).toHaveBeenCalledWith(W, expect.objectContaining({ responsable: "Sabi", motivo: "CIERRE", tipo: "CIERRE" }), expect.anything());
    expect(T.mandarAvisoPersona).not.toHaveBeenCalled();
  });
  it("una consulta disponible para el equipo sólo entra en el último aviso", async () => {
    await chat({ asignadoUserId: null, estado: "BOT", motivoPase: "EVENTO" });
    expect(await correr()).toMatchObject({ avisos: 0 });
    await correr(luego(17 * 60 + 5 * 60));
    expect(T.mandarAvisoAjeno).toHaveBeenCalledOnce();
  });
});

describe("cuando algo falla", () => {
  it("si el cliente escribe mientras se redacta, no sale una respuesta vieja y se vuelve a mirar después", async () => {
    const c = await chat();
    redactar.mockImplementationOnce(async () => {
      await P.fotofficeWaChat.update({ where: { id: c.id }, data: { ultimoEntranteEn: hace(1), ultimoMensajeEn: hace(1) } });
      return { clase: "necesita_respuesta", resumen: "x", respuesta: "vieja" };
    });
    expect(await correr()).toMatchObject({ avisos: 0, fallidos: 0 });
    expect(T.mandarTarjetaPropia).not.toHaveBeenCalled();
    expect(B.datos.fotofficePropuesta).toHaveLength(0);
    expect(await correr(luego(60))).toMatchObject({ avisos: 1 });
  });
  it("con la IA lenta, pasado el plazo avisa a todos igual, sin propuesta", async () => {
    let t = 0;
    redactar.mockImplementation(async () => {
      t += 25_000;
      return null;
    });
    for (let i = 0; i < 20; i++) await chat({ asignadoUserId: i % 2 ? 995 : 4 });
    expect(await correr(AHORA, { reloj: () => t })).toMatchObject({ avisos: 20 });
    expect(redactar.mock.calls.length).toBeLessThan(20);
  });
  it("si el Telegram de la persona falla, le llega a Daniel en la misma corrida", async () => {
    T.mandarAvisoPersona.mockResolvedValue(false);
    await chat({ asignadoUserId: 995 });
    expect(await correr()).toMatchObject({ avisos: 1, fallidos: 0 });
    expect(T.mandarAvisoAjeno).toHaveBeenCalledWith(W, expect.objectContaining({ responsable: "Sabi", motivo: "SIN_TELEGRAM", propuesta: "Hola 😊" }), expect.anything());
  });
  it("una lista que no le llega a la persona va a Daniel, diciendo de quién es", async () => {
    T.mandarLista.mockResolvedValueOnce(false);
    for (let i = 0; i < 6; i++) await chat({ asignadoUserId: 995 });
    expect(await correr()).toMatchObject({ avisos: 6, fallidos: 0 });
    expect(T.mandarLista.mock.calls.map((c) => c[1])).toEqual([995, null]);
    expect(T.mandarLista.mock.calls[1][2][0].detalle).toContain("le toca a Sabi");
  });
  it("si Telegram está caído, los reintentos no vuelven a pagar la IA", async () => {
    T.mandarAvisoPersona.mockResolvedValue(false);
    T.mandarAvisoAjeno.mockResolvedValue(false);
    await chat({ asignadoUserId: 995 });
    for (const m of [0, 5, 10]) expect(await correr(luego(m))).toMatchObject({ avisos: 0, fallidos: 1 });
    T.mandarAvisoAjeno.mockResolvedValue(true);
    expect(await correr(luego(15))).toMatchObject({ avisos: 1 });
    expect(await correr(luego(20))).toMatchObject({ avisos: 0 });
    expect(redactar).toHaveBeenCalledOnce();
  });
  it("si Daniel dijo «No hace falta», no hay último aviso; si el cliente escribe de nuevo, sí hay otro", async () => {
    const c = await chat({ ultimoEntranteEn: hace(300) });
    await correr();
    const [p] = B.datos.fotofficePropuesta;
    await resolverPropuesta({ workspaceId: W, userId: 4, via: "TELEGRAM" }, p.id as string, { tipo: "RECHAZAR" }, { ahora: AHORA });
    await correr(luego(17 * 60));
    expect(T.mandarTarjetaPropia).toHaveBeenCalledOnce();
    await P.fotofficeWaChat.update({ where: { id: c.id }, data: { ultimoEntranteEn: luego(17 * 60), ultimoMensajeEn: luego(17 * 60) } });
    await correr(luego(18 * 60 + 1));
    expect(T.mandarTarjetaPropia).toHaveBeenCalledTimes(2);
  });
});

describe("no repetir ni perder", () => {
  it("dos corridas a la vez mandan un solo aviso", async () => {
    await chat();
    await Promise.all([correr(), correr()]);
    await correr(luego(5));
    expect(T.mandarTarjetaPropia).toHaveBeenCalledOnce();
  });
  it("lo que esperaba desde antes de encenderlo no genera avisos", async () => {
    await P.fotofficeVigiaAjustes.update({ where: { workspaceId: W }, data: { encendidoDesde: hace(30) } });
    await chat();
    expect(await correr()).toMatchObject({ avisos: 0 });
  });
  it("si Telegram falla se reintenta en la corrida siguiente, sin otra propuesta", async () => {
    T.mandarTarjetaPropia.mockResolvedValueOnce(false);
    await chat();
    expect(await correr()).toMatchObject({ avisos: 0, fallidos: 1 });
    expect(await correr(luego(5))).toMatchObject({ avisos: 1 });
    expect(B.datos.fotofficePropuesta).toHaveLength(1);
  });
  it("un aviso reservado por una corrida que se cortó vuelve a salir", async () => {
    const c = await chat();
    await P.fotofficeVigiaAviso.create({ data: { workspaceId: W, refId: c.id, momento: hace(70), tipo: "ESPERA", createdAt: hace(11) } });
    expect(await correr()).toMatchObject({ avisos: 1 });
  });
  it("más de 5 para la misma persona van en una sola lista", async () => {
    for (let i = 0; i < 6; i++) await chat();
    expect(await correr()).toMatchObject({ avisos: 6 });
    expect(T.mandarTarjetaPropia).not.toHaveBeenCalled();
    expect(T.mandarLista).toHaveBeenCalledOnce();
    expect(T.mandarLista.mock.calls[0][1]).toBeNull();
    expect(T.mandarLista.mock.calls[0][2]).toHaveLength(6);
    expect(B.datos.fotofficePropuesta).toHaveLength(6);
  });
  it("un chat que falla no frena a los demás", async () => {
    await chat();
    await chat();
    T.mandarTarjetaPropia.mockRejectedValueOnce(new Error("x"));
    expect(await correr()).toMatchObject({ avisos: 1, fallidos: 1 });
  });
  it("de noche no avisa", async () => {
    await chat({ ultimoEntranteEn: luego(6 * 60) });
    expect(await correr(luego(8 * 60))).toMatchObject({ avisos: 0 });
  });
});

describe("contar y apagado", () => {
  it("sólo contar no escribe, no redacta ni manda, y dice a quién avisaría aunque esté apagado", async () => {
    await P.fotofficeVigiaAjustes.update({ where: { workspaceId: W }, data: { encendido: false, encendidoDesde: null } });
    const c = await chat({ asignadoUserId: 995 });
    const r = await correr(AHORA, { soloContar: true });
    expect(r.detalle).toEqual([{ chatId: c.id, cliente: "Cliente 1", tipo: "ESPERA", para: "Sabi" }]);
    expect(avisos()).toHaveLength(0);
    expect(redactar).not.toHaveBeenCalled();
    expect(T.mandarAvisoPersona).not.toHaveBeenCalled();
  });
  it("apagado no hace nada", async () => {
    await P.fotofficeVigiaAjustes.update({ where: { workspaceId: W }, data: { encendido: false } });
    await chat();
    expect(await correr()).toMatchObject({ avisos: 0, recordatorios: 0 });
    expect(avisos()).toHaveLength(0);
  });
});

describe("recordatorios", () => {
  const tarea = (p: Record<string, unknown> = {}) =>
    P.fotofficeTask.create({ data: { workspaceId: W, subjectType: "RECORDATORIO", subjectId: W, title: "Llamar a <Mariana>", dueAt: hace(2), assigneeUserId: 2, origenKey: `recordatorio:${++n}`, ...p } });
  it("avisa una vez cuando llega la hora", async () => {
    await tarea();
    await tarea({ dueAt: luego(30) });
    await tarea({ doneAt: hace(1) });
    await tarea({ origenKey: null });
    expect(await correr()).toMatchObject({ recordatorios: 1 });
    expect(T.mandarTexto).toHaveBeenCalledWith(W, null, expect.stringContaining("Llamar a &lt;Mariana&gt;"), expect.anything());
    expect(await correr(luego(5))).toMatchObject({ recordatorios: 0 });
  });
});

describe("elegirAvisada", () => {
  it("la misma de antes si sigue; si no, la menos cargada; sin nadie, null", () => {
    expect(elegirAvisada([995, 997], new Map([[995, 9]]), 995)).toBe(995);
    expect(elegirAvisada([995, 997], new Map([[995, 2], [997, 1]]), 50)).toBe(997);
    expect(elegirAvisada([], new Map(), null)).toBeNull();
  });
});
