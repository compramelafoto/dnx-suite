import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearBaseEnMemoria } from "../circuitos/base-en-memoria";

const H = vi.hoisted(() => ({ prisma: {} as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ get prisma() { return H.prisma; } }));

import { esCuentaPropia, leerAjustes } from "./ajustes";
import { chatsEnEspera, parecenCerrados } from "./datos";

const WS = "ws1";
const AHORA = new Date("2026-12-28T18:00:00.000Z");
const min = (n: number) => new Date(AHORA.getTime() - n * 60_000);
let base: ReturnType<typeof crearBaseEnMemoria>;

async function chat(id: string, d: Record<string, unknown> = {}) {
  await base.tablas.fotofficeWaChat.create({ data: { id, workspaceId: WS, waId: `549${id}`, nombre: `Cliente ${id}`, estado: "HUMANO", marca: null, motivoPase: null, ultimoEntranteEn: min(70), ultimoMensajeEn: min(70), ...d } });
}
async function mensaje(chatId: string, d: Record<string, unknown>) {
  await base.tablas.fotofficeWaMensaje.create({ data: { workspaceId: WS, chatId, direccion: "SALIENTE", autor: "BOT", texto: "hola", estadoEnvio: "ENVIADO", ...d } });
}

beforeEach(() => {
  base = crearBaseEnMemoria();
  H.prisma = base.prisma as unknown as Record<string, unknown>;
});

describe("chatsEnEspera", () => {
  it("trae al que escribió último y al que el bot derivó sin que nadie le contestara, del que más espera al que menos", async () => {
    await chat("a");
    await chat("b", { ultimoEntranteEn: min(200), ultimoMensajeEn: min(199) });
    await mensaje("b", { direccion: "SISTEMA", autor: "SISTEMA", texto: "El bot pasó el chat a una persona (Sabi): consulta", createdAt: min(198) });
    await chat("c", { ultimoEntranteEn: min(200), ultimoMensajeEn: min(50) });
    await mensaje("c", { direccion: "SISTEMA", autor: "SISTEMA", texto: "El bot pasó el chat a una persona: consulta", createdAt: min(198) });
    await mensaje("c", { autor: "CELULAR", createdAt: min(50) });
    await chat("d", { marca: "CLF" });
    await chat("e", { workspaceId: "otro" });
    const r = await chatsEnEspera(WS, AHORA);
    expect(r.map((x) => [x.id, x.desde])).toEqual([["b", min(198)], ["a", min(70)]]);
    expect(r[1].cierre).toEqual(new Date(min(70).getTime() + 24 * 3_600_000));
  });
  it("un mensaje del equipo que falló no cuenta como respuesta", async () => {
    await chat("b", { ultimoEntranteEn: min(200), ultimoMensajeEn: min(100) });
    await mensaje("b", { direccion: "SISTEMA", autor: "SISTEMA", texto: "El bot pasó el chat a una persona: consulta", createdAt: min(198) });
    await mensaje("b", { autor: "USUARIO", createdAt: min(100), estadoEnvio: "FALLO" });
    expect((await chatsEnEspera(WS, AHORA)).map((x) => x.id)).toEqual(["b"]);
  });
  it.each([["HUMANO", "USUARIO"], ["BOT", "BOT"]])("si lo último que se le mandó falló, sigue esperando (%s)", async (estado, autor) => {
    await chat("a", { estado, ultimoMensajeEn: min(30) });
    await mensaje("a", { autor, createdAt: min(30), estadoEnvio: "FALLO" });
    const [c] = await chatsEnEspera(WS, AHORA);
    expect(c).toMatchObject({ id: "a", desde: min(70), ultimoMensajeEn: min(30) });
    await mensaje("a", { autor, createdAt: min(20) });
    expect(await chatsEnEspera(WS, AHORA)).toEqual([]);
  });
  it("parecenCerrados: sólo los clasificados como cierre en esa misma espera", async () => {
    await chat("a");
    await chat("b");
    const aviso = (refId: string, momento: Date) => base.tablas.fotofficeVigiaAviso.create({ data: { workspaceId: WS, refId, momento, tipo: "ESPERA", clasificacion: "cierre" } });
    await aviso("a", min(70));
    await aviso("b", min(500));
    expect([...(await parecenCerrados(WS, await chatsEnEspera(WS, AHORA)))]).toEqual(["a"]);
  });
  it("usa el nombre del cliente vinculado y `desde` limita qué tan atrás mira", async () => {
    await base.tablas.client.create({ data: { id: "cl1", workspaceId: WS, kind: "PERSONA", firstName: "Mariana", lastName: "López", businessName: null } });
    await chat("a", { clientId: "cl1" });
    await chat("viejo", { ultimoEntranteEn: min(3000), ultimoMensajeEn: min(3000) });
    const r = await chatsEnEspera(WS, AHORA, { desde: min(24 * 60) });
    expect(r.map((x) => x.nombre)).toEqual(["Mariana López"]);
  });
});

describe("ajustes", () => {
  it("sin fila no hay vigía; las cuentas propias son las de la lista", async () => {
    expect(await leerAjustes(WS)).toBeNull();
    await base.tablas.fotofficeVigiaAjustes.create({ data: { workspaceId: WS, encendido: true, cuentasPropias: [4, 2] } });
    const a = (await leerAjustes(WS))!;
    expect(a).toMatchObject({ encendido: true, encendidoDesde: null, cuentasPropias: [4, 2] });
    expect([4, 2, 995, null].map((u) => esCuentaPropia(a, u))).toEqual([true, true, false, false]);
  });
});
