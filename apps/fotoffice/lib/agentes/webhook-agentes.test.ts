import { beforeEach, describe, expect, it, vi } from "vitest";

// La base en memoria tipa sus tablas como unknown: lo que estas pruebas usan de ellas.
type Modelo = { updateMany(a: unknown): Promise<unknown>; findFirst(a: unknown): Promise<unknown> };

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
// El vínculo de personas se espía; el resto de la base (y la búsqueda de la persona) es la base en memoria.
const P = vi.hoisted(() => ({
  updateMany: vi.fn(async (_a: unknown) => ({ count: 0 })),
  findFirst: vi.fn(async (a: unknown): Promise<unknown> => (B.prisma.fotofficeTelegramPersona as Modelo).findFirst(a as never)),
}));
vi.mock("@repo/db", () => ({
  prisma: new Proxy(B.prisma, {
    get: (base, k) =>
      k === "fotofficeTelegramPersona" ? { ...(Reflect.get(base, k) as object), updateMany: P.updateMany, findFirst: P.findFirst } : Reflect.get(base, k),
  }),
}));
vi.mock("@/lib/mi-dia/datos", () => ({ cargarMiDia: vi.fn() }));
vi.mock("./periodista/flujo", () => ({
  correrPeriodista: vi.fn(),
  publicarPropuesta: vi.fn(),
  descartarPropuesta: vi.fn(),
  corregirPropuesta: vi.fn(),
  corregirPropuestaPorId: vi.fn(),
}));
// El agente de Saludos real (el que se usa si no se inyecta otro): se espía.
const S = vi.hoisted(() => ({
  resolver: vi.fn<(...a: unknown[]) => Promise<{ ok: boolean; texto: string }>>(async () => ({ ok: false, texto: "No encontré ese saludo." })),
}));
vi.mock("./saludos/resolver", () => ({ resolverSaludo: S.resolver }));
// El agente de Cobranzas real (el que se usa si no se inyecta otro): se espía.
const C = vi.hoisted(() => ({
  resolver: vi.fn<(...a: unknown[]) => Promise<{ ok: boolean; texto: string; copiar?: string }>>(async () => ({ ok: false, texto: "No encontré ese reclamo." })),
}));
vi.mock("./cobranzas/resolver", () => ({ resolverCobranza: C.resolver }));
// El agente de Seguimiento real (el que se usa si no se inyecta otro): se espía.
const SC = vi.hoisted(() => ({
  resolver: vi.fn<(...a: unknown[]) => Promise<{ ok: boolean; texto: string; copiar?: string }>>(async () => ({ ok: false, texto: "No encontré ese seguimiento." })),
}));
vi.mock("./seguimiento/resolver", () => ({ resolverSeguimiento: SC.resolver }));
vi.mock("./vendedor/modelos", () => ({
  procesarBotonVendedor: vi.fn(),
  corregirVendedor: vi.fn(),
  corregirVendedorPorId: vi.fn(),
  esMensajeDelVendedor: vi.fn(async () => false),
}));

beforeEach(() => {
  B.vaciar();
  // Vuelven a su comportamiento original (algunas pruebas les fijan una respuesta permanente).
  P.updateMany.mockReset();
  P.findFirst.mockReset();
});

const { procesarUpdateAgentes } = await import("./webhook-agentes");
import type { CanalAgentes } from "./canal-reglas";

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const ID = "ckpropuesta00000000000001";
const canal: CanalAgentes = {
  botId: "1",
  botUsername: "dnx_agentes_bot",
  chatId: "555",
  chatNombre: "Daniel",
  webhookSecretHash: "a".repeat(64),
  linkCode: null,
  linkCodeExpiresAt: null,
  linkedAt: "2026-11-07T12:00:00.000Z",
};

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

const boton = (data: string, de = "555") => ({ tipo: "BOTON" as const, callbackId: "cb", chatId: de, deId: de, messageId: "77", data });

function deps() {
  const api = botApi();
  const d = {
    fetch: api.f,
    token: TOKEN,
    publicar: vi.fn(async () => ({ ok: true, texto: "✅ Aprobada: sale publicada hoy a las 11:00." })),
    descartar: vi.fn(async () => ({ ok: true, texto: "❌ Descartada." })),
    correr: vi.fn(async () => ({ estado: "CREADA" as const, mensaje: "ok" })),
    corregir: vi.fn(async () => undefined),
    vincular: vi.fn(async () => undefined),
  };
  return { api, d };
}

describe("procesarUpdateAgentes", () => {
  it("Publicar desde el chat vinculado: aprueba, saca los botones y lo confirma", async () => {
    const { api, d } = deps();
    await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`), d);
    expect(d.publicar).toHaveBeenCalledWith(ID);
    expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
    expect(api.llamadas[1]!.cuerpo).toMatchObject({ chat_id: "555", message_id: 77, reply_markup: { inline_keyboard: [] } });
  });

  it("Otra noticia: descarta y vuelve a correr con forzar", async () => {
    const { d } = deps();
    await procesarUpdateAgentes(canal, boton(`pe:o:${ID}`), d);
    expect(d.descartar).toHaveBeenCalledWith(ID, { otra: true });
    expect(d.correr).toHaveBeenCalledWith({ motivo: "OTRA", forzar: true }, undefined);
  });

  it("si la corrida nueva choca con el tope, se lo cuenta", async () => {
    const { api, d } = deps();
    d.correr.mockResolvedValueOnce({ estado: "TOPE" as never, mensaje: "El Periodista ya corrió 3 veces hoy" });
    await procesarUpdateAgentes(canal, boton(`pe:o:${ID}`), d);
    expect(String(api.llamadas.at(-1)!.cuerpo.text)).toContain("3 veces");
  });

  it("botones o respuestas de otro chat: silencio total", async () => {
    const { api, d } = deps();
    await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "666"), d);
    await procesarUpdateAgentes(canal, { tipo: "RESPUESTA", chatId: "666", chatPrivado: true, deId: "666", messageId: "5", respondeA: "77", texto: "publicá" }, d);
    expect(d.publicar).not.toHaveBeenCalled();
    expect(d.corregir).not.toHaveBeenCalled();
    expect(api.llamadas).toHaveLength(0);
  });

  it("una respuesta del chat vinculado es una corrección", async () => {
    const { d } = deps();
    await procesarUpdateAgentes(canal, { tipo: "RESPUESTA", chatId: "555", chatPrivado: true, deId: "555", messageId: "5", respondeA: "77", texto: "más corto" }, d);
    expect(d.corregir).toHaveBeenCalledWith("77", "más corto", undefined);
  });

  it("un botón que no es del Periodista se contesta sin hacer nada", async () => {
    const { api, d } = deps();
    await procesarUpdateAgentes(canal, boton("ap:ckaprobacion0001"), d);
    expect(d.publicar).not.toHaveBeenCalled();
    expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery"]);
  });

  it("/start va al vínculo; sin token no hace nada", async () => {
    const { d } = deps();
    const start = { tipo: "START" as const, chatId: "555", chatPrivado: true, codigo: "ABCD234567", nombre: "Daniel" };
    await procesarUpdateAgentes(canal, start, d);
    expect(d.vincular).toHaveBeenCalledOnce();
    const sinToken = deps();
    await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`), { ...sinToken.d, token: null });
    expect(sinToken.d.publicar).not.toHaveBeenCalled();
  });

  describe("/start de una persona («Mi día»)", () => {
    const start = (codigo: string | null, chatPrivado = true) => ({ tipo: "START" as const, chatId: "777", chatPrivado, codigo, nombre: "Cami" });

    it("con un código vigente de persona vincula a la persona y no toca el canal de agentes", async () => {
      P.updateMany.mockReset().mockResolvedValueOnce({ count: 1 });
      const { api, d } = deps();
      await procesarUpdateAgentes(canal, start("PERS234567"), d);
      expect(P.updateMany).toHaveBeenCalledOnce();
      const arg = P.updateMany.mock.calls[0]![0] as { where: Record<string, unknown>; data: Record<string, unknown> };
      // El código es de un solo uso: sólo se toma si sigue guardado y vigente, y se borra al vincular.
      expect(arg.where).toMatchObject({ linkCode: "PERS234567", linkCodeExpiresAt: { gt: expect.any(Date) } });
      expect(arg.data).toMatchObject({ chatId: "777", chatNombre: "Cami", linkCode: null, linkCodeExpiresAt: null });
      expect(d.vincular).not.toHaveBeenCalled();
      expect(api.llamadas.map((l) => l.metodo)).toEqual(["sendMessage"]);
      expect(api.llamadas[0]!.cuerpo).toMatchObject({ chat_id: "777", text: "Listo, vas a recibir acá tu resumen de cada día." });
    });

    it("con el código del canal sigue vinculando el canal, como antes", async () => {
      P.updateMany.mockReset().mockResolvedValueOnce({ count: 0 });
      const { api, d } = deps();
      await procesarUpdateAgentes(canal, start("CANAL23456"), d);
      expect(d.vincular).toHaveBeenCalledOnce();
      expect(api.llamadas).toHaveLength(0);
    });

    it("un código vencido de persona: le avisa que genere otro, no vincula y no pasa al canal", async () => {
      P.updateMany.mockReset().mockResolvedValue({ count: 0 });
      P.findFirst.mockReset().mockResolvedValueOnce({ id: "tp1" });
      const { api, d } = deps();
      await procesarUpdateAgentes(canal, start("VENC234567"), d);
      expect(P.findFirst).toHaveBeenCalledWith({ where: { linkCode: "VENC234567" }, select: { id: true } });
      expect(api.llamadas.map((l) => l.metodo)).toEqual(["sendMessage"]);
      expect(api.llamadas[0]!.cuerpo).toMatchObject({
        chat_id: "777",
        text: "Este enlace ya venció. Generá uno nuevo desde «Mi día» con el botón «Conectar Telegram».",
      });
      expect(d.vincular).not.toHaveBeenCalled();
    });

    it("un código con otra forma ni se busca entre los vencidos", async () => {
      P.updateMany.mockReset().mockResolvedValue({ count: 0 });
      P.findFirst.mockReset();
      const { d } = deps();
      await procesarUpdateAgentes(canal, start("otro-codigo"), d);
      expect(P.findFirst).not.toHaveBeenCalled();
      expect(d.vincular).toHaveBeenCalledOnce();
    });

    it("un código usado o inventado no vincula a nadie", async () => {
      P.updateMany.mockReset().mockResolvedValue({ count: 0 });
      P.findFirst.mockReset().mockResolvedValue(null);
      const { api, d } = deps();
      await procesarUpdateAgentes(canal, start("USADO23456"), d);
      expect(api.llamadas).toHaveLength(0);
      // Pasa al canal de agentes, que con un código que no es el suyo no hace nada.
      expect(d.vincular).toHaveBeenCalledOnce();
    });

    it("en un grupo o sin código ni se busca la persona", async () => {
      P.updateMany.mockReset();
      const { d } = deps();
      await procesarUpdateAgentes(canal, start("PERS234567", false), d);
      await procesarUpdateAgentes(canal, start(null), d);
      expect(P.updateMany).not.toHaveBeenCalled();
      expect(d.vincular).toHaveBeenCalledTimes(2);
    });

    it("si falla la base de las personas, el canal de agentes se vincula igual", async () => {
      P.updateMany.mockReset().mockRejectedValueOnce(new Error("falta la tabla"));
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { d } = deps();
      await procesarUpdateAgentes(canal, start("CANAL23456"), d);
      expect(d.vincular).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledOnce();
      log.mockRestore();
    });
  });

  describe("Vendedor (ve:)", () => {
    const MODELO = "cmh7x2k9a0001qz8w3e5r6t7y";
    function conVendedor(delVendedor = true) {
      const { api, d } = deps();
      const vendedor = {
        boton: vi.fn(async () => ({ ok: true, texto: "✅ Aprobado." })),
        corregir: vi.fn(async () => undefined),
        esDelVendedor: vi.fn(async () => delVendedor),
      };
      return { api, d: { ...d, vendedor } };
    }
    const respuesta = (de = "555") => ({ tipo: "RESPUESTA" as const, chatId: de, chatPrivado: true, deId: de, messageId: "5", respondeA: "77", texto: "más corto" });

    it("ve:a aprueba y no toca las propuestas del Periodista", async () => {
      const { api, d } = conVendedor();
      await procesarUpdateAgentes(canal, boton(`ve:a:${MODELO}`), d);
      expect(d.vendedor.boton).toHaveBeenCalledWith({ accion: "APROBAR", id: MODELO, aprobadoPor: "DANIEL" }, undefined);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(d.descartar).not.toHaveBeenCalled();
      expect(d.correr).not.toHaveBeenCalled();
      expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
      expect(api.llamadas[0]!.cuerpo).toMatchObject({ text: "✅ Aprobado." });
    });

    it("un ve: que no sale bien deja los botones", async () => {
      const { api, d } = conVendedor();
      d.vendedor.boton.mockResolvedValueOnce({ ok: false, texto: "Ese modelo ya no está propuesto." });
      await procesarUpdateAgentes(canal, boton(`ve:d:${MODELO}`), d);
      expect(d.vendedor.boton).toHaveBeenCalledWith({ accion: "DESCARTAR", id: MODELO }, undefined);
      expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery"]);
    });

    it("pe:p sigue publicando igual", async () => {
      const { api, d } = conVendedor();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`), d);
      expect(d.publicar).toHaveBeenCalledWith(ID);
      expect(d.vendedor.boton).not.toHaveBeenCalled();
      expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
    });

    it("ve:c sólo pide responder al mensaje", async () => {
      const { api, d } = conVendedor();
      await procesarUpdateAgentes(canal, boton(`ve:c:${MODELO}`), d);
      expect(d.vendedor.boton).not.toHaveBeenCalled();
      expect(d.vendedor.corregir).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(1);
      expect(api.llamadas[0]).toMatchObject({ metodo: "answerCallbackQuery", cuerpo: { text: "Respondé a este mensaje con lo que querés cambiar." } });
    });

    it("responder a un mensaje del Vendedor corrige el Vendedor, no el Periodista", async () => {
      const { d } = conVendedor(true);
      await procesarUpdateAgentes(canal, respuesta(), d);
      expect(d.vendedor.esDelVendedor).toHaveBeenCalledWith("77");
      expect(d.vendedor.corregir).toHaveBeenCalledWith("77", "más corto", undefined);
      expect(d.corregir).not.toHaveBeenCalled();

      const otro = conVendedor(false);
      await procesarUpdateAgentes(canal, respuesta(), otro.d);
      expect(otro.d.corregir).toHaveBeenCalledWith("77", "más corto", undefined);
      expect(otro.d.vendedor.corregir).not.toHaveBeenCalled();
    });

    it("si no se puede saber de quién es el mensaje, corrige el Periodista", async () => {
      const { d } = conVendedor();
      d.vendedor.esDelVendedor.mockRejectedValueOnce(new Error("falta la tabla"));
      await procesarUpdateAgentes(canal, respuesta(), d);
      expect(d.corregir).toHaveBeenCalledWith("77", "más corto", undefined);
      expect(d.vendedor.corregir).not.toHaveBeenCalled();
    });

    it("un ve: de otro chat se ignora", async () => {
      const { api, d } = conVendedor();
      await procesarUpdateAgentes(canal, boton(`ve:a:${MODELO}`, "666"), d);
      await procesarUpdateAgentes(canal, respuesta("666"), d);
      expect(d.vendedor.boton).not.toHaveBeenCalled();
      expect(d.vendedor.esDelVendedor).not.toHaveBeenCalled();
      expect(d.vendedor.corregir).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });
  });

  describe("la responsable desde su Telegram", () => {
    const WS = "cmv5z6qxwwmmhf0q5gp8qja1j";
    const SABI = 7;
    const CAMI = 8;
    const MODELO = "cmh7x2k9a0001qz8w3e5r6t7y";

    function equipo(o: { encendido?: boolean; miDia?: boolean; responsable?: number | null; sabiMiembro?: boolean } = {}) {
      B.agregar("fotofficeMiDiaAjustes", {
        workspaceId: WS, agentesEncendido: o.encendido ?? true, encendido: o.miDia ?? true, encendidoDesde: new Date("2026-12-20T00:00:00.000Z"), respaldoUserId: null,
      });
      if (o.sabiMiembro ?? true) B.agregar("workspaceMembership", { userId: SABI, workspaceId: WS });
      B.agregar("workspaceMembership", { userId: CAMI, workspaceId: WS });
      B.agregar("user", { id: CAMI, name: "Camila", email: "cami@ejemplo.com" });
      B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "900" });
      B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: CAMI, chatId: "901" });
      B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "PERIODISTA", userId: o.responsable === undefined ? SABI : o.responsable, plazoHoras: 24 });
      // La propuesta mandada a Sabi es el mensaje 77 de su chat.
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "PERIODISTA", refId: ID, chatId: "900", messageId: 77, tipo: "PROPUESTA" });
    }

    function conResponsable() {
      const { api, d } = deps();
      const extra = {
        corregirPorId: vi.fn(async () => ({ ok: true, texto: "Versión nueva mandada." })),
        vendedor: {
          boton: vi.fn(async () => ({ ok: true, texto: "✅ Aprobado." })),
          corregir: vi.fn(async () => undefined),
          corregirPorId: vi.fn(async () => ({ ok: true, texto: "Versión nueva mandada." })),
          esDelVendedor: vi.fn(async () => false),
        },
      };
      return { api, d: { ...d, ...extra } };
    }
    const responde = (chat: string, respondeA: string, texto = "más corto") => ({ tipo: "RESPUESTA" as const, chatId: chat, chatPrivado: true, deId: chat, messageId: "5", respondeA, texto });
    const chats = (api: ReturnType<typeof botApi>) => api.llamadas.filter((l) => l.metodo !== "answerCallbackQuery").map((l) => l.cuerpo.chat_id);

    it("Sabi publica desde su chat y la confirmación le llega a ella", async () => {
      equipo();
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "900"), d);
      expect(d.publicar).toHaveBeenCalledWith(ID);
      expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
      expect(chats(api)).toEqual(["900", "900"]);
    });

    it("su respuesta a un mensaje registrado corrige esa propuesta y la versión nueva va a su chat", async () => {
      equipo();
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, responde("900", "77"), d);
      expect(d.corregirPorId).toHaveBeenCalledWith(ID, "más corto", { chat: { token: TOKEN, chatId: "900" } });
      expect(d.corregir).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });

    it("si la corrección no sale, se lo cuenta en su chat", async () => {
      equipo();
      const { api, d } = conResponsable();
      d.corregirPorId.mockResolvedValueOnce({ ok: false, texto: "Esa nota ya no está pendiente (se publicó o se descartó)." });
      await procesarUpdateAgentes(canal, responde("900", "77"), d);
      expect(api.llamadas).toEqual([{ metodo: "sendMessage", cuerpo: expect.objectContaining({ chat_id: "900", text: "Esa nota ya no está pendiente (se publicó o se descartó)." }) }]);
    });

    it("una respuesta de una persona a un mensaje que no está en el registro (p. ej. su resumen de «Mi día»): silencio", async () => {
      equipo();
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, responde("900", "78"), d);
      expect(d.corregirPorId).not.toHaveBeenCalled();
      expect(d.corregir).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });

    it("Cami, que no es la responsable, toca «Publicar»: no hace nada y se lo dice", async () => {
      equipo();
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "901"), d);
      await procesarUpdateAgentes(canal, boton(`ve:a:${MODELO}`, "901"), d);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(d.vendedor.boton).not.toHaveBeenCalled();
      expect(api.llamadas).toEqual([
        { metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Esto ya no está a tu cargo." }) },
        { metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Esto ya no está a tu cargo." }) },
      ]);
    });

    it("después de pasarle el Periodista a Cami, el botón viejo de Sabi se rechaza y el de Cami anda", async () => {
      equipo();
      await (B.prisma.fotofficeAgenteResponsable as Modelo).updateMany({ where: { workspaceId: WS, agente: "PERIODISTA" }, data: { userId: CAMI } });
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "900"), d);
      await procesarUpdateAgentes(canal, responde("900", "77"), d);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(d.corregirPorId).not.toHaveBeenCalled();
      expect(api.llamadas.map((l) => String(l.cuerpo.text))).toEqual(["Esto ya no está a tu cargo.", "Esto ya no está a tu cargo."]);

      await procesarUpdateAgentes(canal, boton(`pe:d:${ID}`, "901"), d);
      expect(d.descartar).toHaveBeenCalledWith(ID);
    });

    it("con el interruptor apagado, el chat de una persona queda en silencio total, como hoy", async () => {
      equipo({ encendido: false });
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "900"), d);
      await procesarUpdateAgentes(canal, responde("900", "77"), d);
      await procesarUpdateAgentes(canal, responde("900", "78"), d);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(d.corregirPorId).not.toHaveBeenCalled();
      expect(d.corregir).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });

    it("con agentes prendido pero «Mi día» apagado, el chat de una persona también queda en silencio", async () => {
      equipo({ miDia: false });
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "900"), d);
      await procesarUpdateAgentes(canal, responde("900", "77"), d);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(d.corregirPorId).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });

    it("si Sabi ya no es del equipo, no puede", async () => {
      equipo({ sabiMiembro: false });
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "900"), d);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(String(api.llamadas[0]!.cuerpo.text)).toBe("Esto ya no está a tu cargo.");
    });

    it("una respuesta sin remitente (deId null) desde el chat de una persona se ignora", async () => {
      equipo();
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, { ...responde("900", "77"), deId: null }, d);
      expect(d.corregirPorId).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });

    it("un chat que no es de nadie se ignora sin contestar", async () => {
      equipo();
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "666"), d);
      await procesarUpdateAgentes(canal, responde("666", "77"), d);
      expect(d.publicar).not.toHaveBeenCalled();
      expect(d.corregirPorId).not.toHaveBeenCalled();
      expect(api.llamadas).toHaveLength(0);
    });

    it("el chat de Daniel sigue pudiendo todo, aunque haya responsable", async () => {
      equipo();
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "PERIODISTA", refId: ID, chatId: "555", messageId: 90, tipo: "VENCIDA" });
      const { api, d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`pe:p:${ID}`, "555"), d);
      expect(d.publicar).toHaveBeenCalledWith(ID);
      expect(chats(api)).toEqual(["555", "555"]);
      await procesarUpdateAgentes(canal, responde("555", "90"), d);
      expect(d.corregirPorId).toHaveBeenCalledWith(ID, "más corto", { chat: { token: TOKEN, chatId: "555" } });
    });

    it("el mismo número de mensaje en dos chats no se confunde", async () => {
      equipo();
      B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "VENDEDOR", userId: null, plazoHoras: 48 });
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "VENDEDOR", refId: `modelo:${MODELO}`, chatId: "555", messageId: 77, tipo: "PROPUESTA" });
      const { d } = conResponsable();
      await procesarUpdateAgentes(canal, responde("555", "77", "sin vueltas"), d);
      expect(d.vendedor.corregirPorId).toHaveBeenCalledWith("MODELO", MODELO, "sin vueltas", { chat: { token: TOKEN, chatId: "555" } });
      expect(d.corregirPorId).not.toHaveBeenCalled();
      await procesarUpdateAgentes(canal, responde("900", "77"), d);
      expect(d.corregirPorId).toHaveBeenCalledWith(ID, "más corto", { chat: { token: TOKEN, chatId: "900" } });
      expect(d.vendedor.corregirPorId).toHaveBeenCalledOnce();
    });

    it("la responsable del Vendedor corrige una respuesta (hilo) desde su chat", async () => {
      equipo();
      B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "VENDEDOR", userId: CAMI, plazoHoras: 48 });
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "VENDEDOR", refId: "hilo:h1", chatId: "901", messageId: 30, tipo: "PROPUESTA" });
      const { d } = conResponsable();
      await procesarUpdateAgentes(canal, responde("901", "30"), d);
      expect(d.vendedor.corregirPorId).toHaveBeenCalledWith("HILO", "h1", "más corto", { chat: { token: TOKEN, chatId: "901" } });
      await procesarUpdateAgentes(canal, boton(`ve:a:${MODELO}`, "901"), d);
      expect(d.vendedor.boton).toHaveBeenCalledWith({ accion: "APROBAR", id: MODELO, aprobadoPor: "Camila" }, undefined);
    });

    it("quién aprueba un modelo: «DANIEL» desde su chat, el nombre de la responsable desde el suyo", async () => {
      equipo();
      B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "VENDEDOR", userId: CAMI, plazoHoras: 48 });
      const { d } = conResponsable();
      await procesarUpdateAgentes(canal, boton(`ve:a:${MODELO}`, "555"), d);
      await procesarUpdateAgentes(canal, boton(`ve:a:${MODELO}`, "901"), d);
      await procesarUpdateAgentes(canal, boton(`ve:d:${MODELO}`, "901"), d);
      expect(d.vendedor.boton.mock.calls.map((c) => c[0 as never])).toEqual([
        { accion: "APROBAR", id: MODELO, aprobadoPor: "DANIEL" },
        { accion: "APROBAR", id: MODELO, aprobadoPor: "Camila" },
        { accion: "DESCARTAR", id: MODELO },
      ]);
    });

    it("Saludos (sa:): por omisión usa el agente de Saludos; si se inyecta otro, lo llama", async () => {
      equipo();
      B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "SALUDOS", userId: CAMI, plazoHoras: null });
      S.resolver.mockClear();
      const sin = conResponsable();
      await procesarUpdateAgentes(canal, boton("sa:a:sal1", "901"), sin.d);
      expect(S.resolver).toHaveBeenCalledWith("sal1", "APROBAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });
      expect(sin.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "No encontré ese saludo." }) }]);

      const con = conResponsable();
      const resolver = vi.fn(async () => ({ ok: true, texto: "✅ Aprobado.", abrir: "https://wa.me/5493415551234?text=Hola" }));
      await procesarUpdateAgentes(canal, boton("sa:a:sal1", "901"), { ...con.d, saludos: { resolver } });
      expect(resolver).toHaveBeenCalledWith("sal1", "APROBAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });
      expect(con.api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
      expect(String(con.api.llamadas[2]!.cuerpo.text)).toContain("https://wa.me/5493415551234?text=Hola");

      // Sabi no es la responsable de Saludos.
      const sabi = conResponsable();
      await procesarUpdateAgentes(canal, boton("sa:d:sal1", "900"), { ...sabi.d, saludos: { resolver } });
      expect(resolver).toHaveBeenCalledOnce();

      // Una respuesta a un saludo registrado es una corrección.
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "SALUDOS", refId: "sal1", chatId: "901", messageId: 40, tipo: "PROPUESTA" });
      const corr = conResponsable();
      await procesarUpdateAgentes(canal, responde("901", "40", "más cálido"), { ...corr.d, saludos: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("sal1", "CORREGIR", { userId: CAMI, pedido: "más cálido" }, { chat: { token: TOKEN, chatId: "901" } });
    });

    it("Cobranzas (co:): aprobar, descartar y corregir respondiendo, con el agente de Cobranzas", async () => {
      equipo();
      B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "COBRANZAS", userId: CAMI, plazoHoras: null });
      C.resolver.mockClear();
      const sin = conResponsable();
      await procesarUpdateAgentes(canal, boton("co:a:cob1", "901"), sin.d);
      expect(C.resolver).toHaveBeenCalledWith("cob1", "APROBAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });
      expect(sin.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "No encontré ese reclamo." }) }]);

      // Sin WhatsApp: el mensaje para copiar llega al chat.
      const con = conResponsable();
      const resolver = vi.fn(async () => ({ ok: true, texto: "No tiene WhatsApp cargado: copiá el mensaje y mandalo por otro lado.", copiar: "Hola Ana" }));
      await procesarUpdateAgentes(canal, boton("co:a:cob1", "901"), { ...con.d, cobranzas: { resolver } });
      expect(resolver).toHaveBeenCalledWith("cob1", "APROBAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });
      expect(con.api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
      expect(String(con.api.llamadas[2]!.cuerpo.text)).toContain("Hola Ana");

      const desc = conResponsable();
      await procesarUpdateAgentes(canal, boton("co:d:cob1", "901"), { ...desc.d, cobranzas: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("cob1", "DESCARTAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });

      // Sabi no es la responsable de Cobranzas.
      const sabi = conResponsable();
      await procesarUpdateAgentes(canal, boton("co:a:cob1", "900"), { ...sabi.d, cobranzas: { resolver } });
      expect(resolver).toHaveBeenCalledTimes(2);

      // Una respuesta a un reclamo registrado es una corrección.
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "COBRANZAS", refId: "cob1", chatId: "901", messageId: 41, tipo: "PROPUESTA" });
      const corr = conResponsable();
      await procesarUpdateAgentes(canal, responde("901", "41", "más corto"), { ...corr.d, cobranzas: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("cob1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, { chat: { token: TOKEN, chatId: "901" } });
    });

    describe("Stock: /falta y sus botones", () => {
      const comando = (chat: string, texto: string) => {
        const [c, ...resto] = texto.slice(1).split(" ");
        return { tipo: "COMANDO" as const, comando: c!, argumento: resto.join(" "), chatId: chat, deId: chat, messageId: "12" };
      };
      const faltantes = () => B.datos.fotofficeFaltante as Record<string, unknown>[];
      const enviados = (api: ReturnType<typeof botApi>) => api.llamadas.filter((l) => l.metodo === "sendMessage");
      const datosDe = (cuerpo: Record<string, unknown>) =>
        ((cuerpo.reply_markup as { inline_keyboard: { callback_data: string }[][] } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.callback_data);

      /** El equipo, con Sabi a cargo de Stock (sin responsable, `/falta` no anota). */
      function equipoConStock(o: Parameters<typeof equipo>[0] = {}) {
        equipo(o);
        B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
      }

      function productos() {
        B.agregar("product", { id: "sobre19", workspaceId: WS, name: "Sobre 19x24", kind: "INSUMO" });
        B.agregar("product", { id: "sobre13", workspaceId: WS, name: "Sobre 13x18", kind: "INSUMO" });
        B.agregar("product", { id: "ribbon", workspaceId: WS, name: "Ribbon Kodak 6x8" });
      }

      it("Sabi anota «sobre»: queda con el texto, y le ofrece los dos sobres, «Ninguno» y los motivos", async () => {
        equipoConStock();
        productos();
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, comando("900", "/falta sobre"), d);
        expect(faltantes()).toEqual([expect.objectContaining({ workspaceId: WS, productId: null, texto: "sobre", motivo: "POCO", origen: "TELEGRAM", creadoPorUserId: SABI })]);
        const id = faltantes()[0]!.id as string;
        expect(enviados(api)).toHaveLength(1);
        const cuerpo = enviados(api)[0]!.cuerpo;
        expect(cuerpo.chat_id).toBe("900");
        expect(String(cuerpo.text)).toContain("Anotado: sobre · Queda poco");
        expect(datosDe(cuerpo)).toEqual([`st:fp:${id}:sobre13`, `st:fp:${id}:sobre19`, `st:fn:${id}`, `st:fm:${id}:P`, `st:fm:${id}:A`, `st:fm:${id}:C`]);
      });

      it("con un solo parecido queda unido al producto; sin texto, pide qué falta", async () => {
        equipoConStock();
        productos();
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, comando("901", "/falta ribbón kodak"), d);
        expect(faltantes()).toEqual([expect.objectContaining({ productId: "ribbon", texto: null, creadoPorUserId: CAMI })]);
        expect(String(enviados(api)[0]!.cuerpo.text)).toContain("Anotado: Ribbon Kodak 6x8 · Queda poco");
        await procesarUpdateAgentes(canal, comando("901", "/falta"), d);
        expect(enviados(api)[1]!.cuerpo).toMatchObject({ chat_id: "901", text: "Escribí qué falta, por ejemplo: /falta sobres 19x24" });
        expect(faltantes()).toHaveLength(1);
      });

      it("algo que no se vende queda con el texto; un texto inválido se explica", async () => {
        equipoConStock();
        productos();
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, comando("900", "/falta cuadro VGO 30x40"), d);
        expect(faltantes()).toEqual([expect.objectContaining({ productId: null, texto: "cuadro VGO 30x40" })]);
        expect(String(enviados(api)[0]!.cuerpo.text)).toContain("no está cargado como producto");
        await procesarUpdateAgentes(canal, comando("900", "/falta x"), d);
        expect(String(enviados(api)[1]!.cuerpo.text)).toContain("Escribí qué falta, entre 2 y 80 letras.");
        expect(faltantes()).toHaveLength(1);
      });

      it("un texto más largo que el de «Falta algo» se recorta a 80 letras (no da error)", async () => {
        equipoConStock();
        const { d } = deps();
        await procesarUpdateAgentes(canal, comando("900", `/falta ${"x".repeat(150)}`), d);
        expect(faltantes()).toEqual([expect.objectContaining({ texto: "x".repeat(80) })]);
      });

      it("sin nadie a cargo de Stock no anota: lo dice", async () => {
        equipo();
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, comando("900", "/falta sobre"), d);
        await procesarUpdateAgentes(canal, comando("555", "/falta sobre"), d);
        expect(faltantes()).toHaveLength(0);
        expect(enviados(api).map((m) => m.cuerpo.text)).toEqual(["Todavía no hay nadie a cargo de Stock.", "Todavía no hay nadie a cargo de Stock."]);
      });

      it("Daniel anota desde su chat (sin persona); otro comando, otro chat o el interruptor apagado: silencio", async () => {
        equipoConStock();
        productos();
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, comando("555", "/falta sobre 19"), d);
        expect(faltantes()).toEqual([expect.objectContaining({ productId: "sobre19", creadoPorUserId: null })]);
        await procesarUpdateAgentes(canal, comando("900", "/ayuda"), d);
        await procesarUpdateAgentes(canal, comando("666", "/falta sobre"), d);
        expect(enviados(api)).toHaveLength(1);
        expect(faltantes()).toHaveLength(1);
      });

      it("con los agentes apagados no anota nada, ni para Daniel", async () => {
        equipoConStock({ encendido: false });
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, comando("900", "/falta sobre"), d);
        await procesarUpdateAgentes(canal, comando("555", "/falta sobre"), d);
        expect(api.llamadas).toHaveLength(0);
        expect(faltantes()).toHaveLength(0);
      });

      async function anotadoPorSabi(texto = "sobre") {
        await procesarUpdateAgentes(canal, comando("900", `/falta ${texto}`), deps().d);
        return faltantes()[0]!.id as string;
      }

      it("«Se terminó» con el producto ya unido: cambia el motivo, confirma en el mismo mensaje y saca los botones", async () => {
        equipoConStock();
        productos();
        const id = await anotadoPorSabi("ribbon");
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:A`, "900"), d);
        expect(faltantes()[0]).toMatchObject({ motivo: "AGOTADO" });
        expect(api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageText"]);
        expect(api.llamadas[0]!.cuerpo).toMatchObject({ text: "Anotado: Ribbon Kodak 6x8 · Se terminó" });
        expect(api.llamadas[1]!.cuerpo).toMatchObject({ chat_id: "900", message_id: 77, text: "Anotado: Ribbon Kodak 6x8 · Se terminó", reply_markup: { inline_keyboard: [] } });
        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:C`, "900"), d);
        expect(faltantes()[0]).toMatchObject({ motivo: "PEDIDO_SIN_STOCK" });
      });

      it("motivo primero sin producto: sigue ofreciendo los parecidos; al elegir uno, queda sin botones", async () => {
        equipoConStock();
        productos();
        const id = await anotadoPorSabi();
        const motivo = deps();
        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:A`, "900"), motivo.d);
        expect(faltantes()[0]).toMatchObject({ motivo: "AGOTADO", productId: null });
        expect(motivo.api.llamadas[1]!.cuerpo).toMatchObject({ text: "Anotado: sobre · Se terminó\n¿Es alguno de estos?" });
        expect(datosDe(motivo.api.llamadas[1]!.cuerpo)).toEqual([`st:fp:${id}:sobre13:1`, `st:fp:${id}:sobre19:1`, `st:fn:${id}:1`]);

        const producto = deps();
        await procesarUpdateAgentes(canal, boton(`st:fp:${id}:sobre19:1`, "900"), producto.d);
        expect(faltantes()[0]).toMatchObject({ motivo: "AGOTADO", productId: "sobre19", texto: "sobre" });
        expect(producto.api.llamadas[1]!.cuerpo).toMatchObject({ text: "Anotado: Sobre 19x24 · Se terminó", reply_markup: { inline_keyboard: [] } });

        const ninguno = deps();
        await procesarUpdateAgentes(canal, boton(`st:fn:${id}:1`, "900"), ninguno.d);
        expect(ninguno.api.llamadas[1]!.cuerpo).toMatchObject({ reply_markup: { inline_keyboard: [] } });
      });

      it("algo que no se vende: al elegir el motivo queda sin botones", async () => {
        equipoConStock();
        productos();
        const id = await anotadoPorSabi("cuadro VGO");
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:C`, "900"), d);
        expect(api.llamadas[1]!.cuerpo).toMatchObject({ text: "Anotado: cuadro VGO · Un cliente lo pidió y no había", reply_markup: { inline_keyboard: [] } });
      });

      it("elegir el producto lo une y conserva el texto; «Ninguno» lo deja así; los dos siguen ofreciendo el motivo", async () => {
        equipoConStock();
        productos();
        const id = await anotadoPorSabi();
        const elegir = deps();
        await procesarUpdateAgentes(canal, boton(`st:fp:${id}:sobre13`, "900"), elegir.d);
        expect(faltantes()[0]).toMatchObject({ productId: "sobre13", texto: "sobre", motivo: "POCO" });
        expect(elegir.api.llamadas[1]!.cuerpo).toMatchObject({ text: expect.stringContaining("Anotado: Sobre 13x18 · Queda poco") });
        expect(datosDe(elegir.api.llamadas[1]!.cuerpo)).toEqual([`st:fm:${id}:P:1`, `st:fm:${id}:A:1`, `st:fm:${id}:C:1`]);
        // Elegido el motivo después del producto: queda sin botones.
        const fin = deps();
        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:A:1`, "900"), fin.d);
        expect(fin.api.llamadas[1]!.cuerpo).toMatchObject({ text: "Anotado: Sobre 13x18 · Se terminó", reply_markup: { inline_keyboard: [] } });

        const ninguno = deps();
        await procesarUpdateAgentes(canal, boton(`st:fn:${id}`, "900"), ninguno.d);
        expect(ninguno.api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageText"]);
        expect(datosDe(ninguno.api.llamadas[1]!.cuerpo)).toHaveLength(3);
      });

      it("un producto de otro espacio no se une", async () => {
        equipoConStock();
        productos();
        B.agregar("product", { id: "ajeno", workspaceId: "otro-espacio", name: "Sobre ajeno" });
        const id = await anotadoPorSabi();
        const { api, d } = deps();
        await procesarUpdateAgentes(canal, boton(`st:fp:${id}:ajeno`, "900"), d);
        expect(faltantes()[0]).toMatchObject({ productId: null });
        expect(api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "No encontré esa anotación." }) }]);
      });

      it("Cami no puede cambiar lo que anotó Sabi; Daniel sí", async () => {
        equipoConStock();
        productos();
        const id = await anotadoPorSabi();
        const cami = deps();
        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:A`, "901"), cami.d);
        expect(faltantes()[0]).toMatchObject({ motivo: "POCO" });
        expect(cami.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Esto lo anotó otra persona." }) }]);

        await procesarUpdateAgentes(canal, boton(`st:fm:${id}:A`), deps().d);
        expect(faltantes()[0]).toMatchObject({ motivo: "AGOTADO" });
      });

      it("«Deshacer el ajuste» (st:u:) del conteo: sólo Daniel; Sabi no puede", async () => {
        equipoConStock();
        const deshacer = vi.fn(async () => ({ ok: true, texto: "Listo: deshice el ajuste de Kit Kodak 305 (+238)." }));
        const sabi = deps();
        await procesarUpdateAgentes(canal, boton("st:u:rk1", "900"), { ...sabi.d, stock: { deshacer } });
        expect(deshacer).not.toHaveBeenCalled();
        expect(sabi.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Esto ya no está a tu cargo." }) }]);

        const daniel = deps();
        await procesarUpdateAgentes(canal, boton("st:u:rk1"), { ...daniel.d, stock: { deshacer } });
        expect(deshacer).toHaveBeenCalledWith(WS, "rk1", null);
        expect(daniel.api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);

        // La segunda vez el ajuste ya se deshizo: lo dice y deja el mensaje como está.
        deshacer.mockResolvedValueOnce({ ok: false, texto: "Ese ajuste ya se deshizo." });
        const otra = deps();
        await procesarUpdateAgentes(canal, boton("st:u:rk1"), { ...otra.d, stock: { deshacer } });
        expect(otra.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Ese ajuste ya se deshizo." }) }]);
      });

      it("la compra (st:a / st:d): sólo Daniel aprueba o descarta, en el espacio de los agentes", async () => {
        equipo();
        B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
        const compra = vi.fn(async () => ({ ok: true, texto: "✅ Compra aprobada. Le avisé a Sabi que haga el pedido." }));
        const sabi = deps();
        await procesarUpdateAgentes(canal, boton("st:a:pc1", "900"), { ...sabi.d, stock: { compra } });
        expect(compra).not.toHaveBeenCalled();
        expect(sabi.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Esto ya no está a tu cargo." }) }]);

        const daniel = deps();
        await procesarUpdateAgentes(canal, boton("st:a:pc1"), { ...daniel.d, stock: { compra } });
        expect(compra).toHaveBeenLastCalledWith("pc1", "APROBAR", { userId: null, workspaceId: WS }, expect.anything());
        expect(daniel.api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);

        compra.mockResolvedValueOnce({ ok: false, texto: "Esta compra ya se resolvió." });
        const otra = deps();
        await procesarUpdateAgentes(canal, boton("st:d:pc1"), { ...otra.d, stock: { compra } });
        expect(compra).toHaveBeenLastCalledWith("pc1", "DESCARTAR", { userId: null, workspaceId: WS }, expect.anything());
        expect(otra.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "Esta compra ya se resolvió." }) }]);
      });

      it("la respuesta de Daniel a la compra la corrige con su nota; la de Sabi no, y nunca cae en Saludos", async () => {
        equipo();
        B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
        B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "STOCK", refId: "compra:pc1", chatId: "555", messageId: 60, tipo: "PROPUESTA" });
        B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "STOCK", refId: "compra:pc1", chatId: "900", messageId: 61, tipo: "PROPUESTA" });
        S.resolver.mockClear();
        const compra = vi.fn(async () => ({ ok: true, texto: "✏️ Listo: la compra volvió a Sabi con tu nota." }));

        const daniel = deps();
        await procesarUpdateAgentes(canal, { tipo: "RESPUESTA", chatId: "555", chatPrivado: true, deId: "555", messageId: "5", respondeA: "60", texto: "100 sobres, no 200" }, { ...daniel.d, stock: { compra } });
        expect(compra).toHaveBeenCalledExactlyOnceWith("pc1", "CORREGIR", { userId: null, nota: "100 sobres, no 200", workspaceId: WS }, expect.anything());
        expect(daniel.api.llamadas).toEqual([{ metodo: "sendMessage", cuerpo: expect.objectContaining({ chat_id: "555", text: "✏️ Listo: la compra volvió a Sabi con tu nota." }) }]);

        const sabi = deps();
        await procesarUpdateAgentes(canal, responde("900", "61", "dale"), { ...sabi.d, stock: { compra } });
        expect(compra).toHaveBeenCalledTimes(1);
        expect(sabi.api.llamadas).toEqual([{ metodo: "sendMessage", cuerpo: expect.objectContaining({ chat_id: "900", text: "Para cambiar la compra, entrá a tu «Mi día»." }) }]);

        // Un mensaje de Stock que no es de una compra (refId raro) tampoco va a Saludos.
        B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "STOCK", refId: "otra-cosa", chatId: "555", messageId: 62, tipo: "PROPUESTA" });
        const raro = deps();
        await procesarUpdateAgentes(canal, { tipo: "RESPUESTA", chatId: "555", chatPrivado: true, deId: "555", messageId: "6", respondeA: "62", texto: "x" }, { ...raro.d, stock: { compra } });
        expect(compra).toHaveBeenCalledTimes(1);
        expect(raro.api.llamadas).toEqual([{ metodo: "sendMessage", cuerpo: expect.objectContaining({ text: "No encontré esa propuesta." }) }]);
        expect(S.resolver).not.toHaveBeenCalled();
      });

      it("una anotación de otro espacio o un botón de Stock que no es de /falta no hace nada", async () => {
        equipoConStock();
        B.agregar("fotofficeFaltante", { id: "ajena", workspaceId: "otro-espacio", motivo: "POCO", origen: "TELEGRAM", texto: "x", creadoPorUserId: SABI });
        const ajena = deps();
        await procesarUpdateAgentes(canal, boton("st:fm:ajena:A", "900"), ajena.d);
        expect(ajena.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "No encontré esa anotación." }) }]);
        expect(faltantes()[0]).toMatchObject({ motivo: "POCO" });

        const otro = deps();
        await procesarUpdateAgentes(canal, boton("st:xx:algo"), otro.d);
        expect(otro.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "No entendí ese botón." }) }]);
      });
    });

    it("Seguimiento (sc:): aprobar, descartar, posponer y corregir respondiendo, con quien escribe", async () => {
      equipo();
      SC.resolver.mockClear();
      // No hay responsable del agente: cada propuesta tiene su dueña y la comprueba el resolver.
      const sin = conResponsable();
      await procesarUpdateAgentes(canal, boton("sc:a:seg1", "901"), sin.d);
      expect(SC.resolver).toHaveBeenCalledWith("seg1", "APROBAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });
      expect(sin.api.llamadas).toEqual([{ metodo: "answerCallbackQuery", cuerpo: expect.objectContaining({ text: "No encontré ese seguimiento." }) }]);

      const resolver = vi.fn(async () => ({ ok: true, texto: "Listo", copiar: "Hola Ana" }));
      const con = conResponsable();
      await procesarUpdateAgentes(canal, boton("sc:d:seg1", "901"), { ...con.d, seguimiento: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("seg1", "DESCARTAR", { userId: CAMI }, { chat: { token: TOKEN, chatId: "901" } });
      expect(con.api.llamadas.map((l) => l.metodo)).toEqual(["answerCallbackQuery", "editMessageReplyMarkup", "sendMessage"]);
      expect(String(con.api.llamadas[2]!.cuerpo.text)).toContain("Hola Ana");

      await procesarUpdateAgentes(canal, boton("sc:p:seg1", "900"), { ...conResponsable().d, seguimiento: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("seg1", "POSPONER", expect.objectContaining({ userId: expect.any(Number) }), { chat: { token: TOKEN, chatId: "900" } });

      // El chat de Daniel: sin persona.
      await procesarUpdateAgentes(canal, boton("sc:a:seg1"), { ...conResponsable().d, seguimiento: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("seg1", "APROBAR", { userId: null }, { chat: { token: TOKEN, chatId: "555" } });

      // Un botón que no existe no llama a nada.
      resolver.mockClear();
      await procesarUpdateAgentes(canal, boton("sc:x:seg1", "901"), { ...conResponsable().d, seguimiento: { resolver } });
      expect(resolver).not.toHaveBeenCalled();

      // Una respuesta a un seguimiento registrado es una corrección.
      B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "SEGUIMIENTO", refId: "seg1", chatId: "901", messageId: 42, tipo: "PROPUESTA" });
      await procesarUpdateAgentes(canal, responde("901", "42", "más corto"), { ...conResponsable().d, seguimiento: { resolver } });
      expect(resolver).toHaveBeenLastCalledWith("seg1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, { chat: { token: TOKEN, chatId: "901" } });
    });
  });
});
