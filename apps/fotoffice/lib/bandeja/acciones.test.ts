import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));

vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: vi.fn(async () => true) }));

const A = await import("./acciones");
const { atiendeElBot, esDisponible, estadoVisible } = await import("./reglas");
const { aEstado } = A;

const AHORA = new Date("2026-10-09T15:00:00.000Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000);
const WA = "5493413419869";

const ctxDe = (userId: number, label: string, levels: Record<string, "VIEW" | "MANAGE" | "NONE">, workspaceId = "w1") => ({
  workspaceId, userId, userLabel: label, role: "STAFF", acceso: { role: "STAFF", levels } as never,
});
const ANA = ctxDe(2, "Ana", { "whatsapp-inbox": "MANAGE", clients: "MANAGE" });
const LEO = ctxDe(3, "Leo", { "whatsapp-inbox": "VIEW", clients: "VIEW" });
const OTRA_INSTITUCION = ctxDe(2, "Ana", { "whatsapp-inbox": "MANAGE", clients: "MANAGE" }, "w2");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const chats = () => B.datos.fotofficeWaChat;
const mensajes = () => B.datos.fotofficeWaMensaje;
const conexionReal = { workspaceId: "w1", modo: "REAL", phoneNumberId: "123" };

async function chatNuevo(p: Record<string, unknown> = {}) {
  return (await P.fotofficeWaChat.create({
    data: { workspaceId: "w1", waId: WA, ultimoMensajeEn: hace(1), ultimoEntranteEn: hace(1), noLeidos: 2, ...p },
  })) as { id: string };
}

beforeEach(() => {
  B.vaciar();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("permisos", () => {
  it("con sólo Ver no se puede responder, tomar, devolver, resolver ni vincular, pero sí marcar leído", async () => {
    const { id } = await chatNuevo();
    const sin = { ok: false, error: "No tenés permiso para hacer esto." };
    expect(await A.responder(LEO, id, "hola", "tok-1", { ahora: AHORA })).toEqual(sin);
    expect(await A.tomar(LEO, id)).toEqual(sin);
    expect(await A.devolverAlBot(LEO, id)).toEqual(sin);
    expect(await A.resolver(LEO, id)).toEqual(sin);
    expect(await A.vincularCliente(LEO, id, "c1")).toEqual(sin);
    expect(await A.crearContactoDesdeChat(LEO, id)).toEqual(sin);
    expect(chats()[0]).toMatchObject({ estado: "BOT", noLeidos: 2 });
    expect(mensajes()).toHaveLength(0);
    expect(await A.marcarLeido(LEO, id)).toEqual({ ok: true });
    expect(chats()[0].noLeidos).toBe(0);
  });

  it("sin nivel en el módulo ni siquiera marca leído", async () => {
    const { id } = await chatNuevo();
    expect(await A.marcarLeido(ctxDe(4, "Nadie", {}), id)).toMatchObject({ ok: false });
  });

  it("otra institución no ve ni toca el chat (todas las acciones)", async () => {
    const { id } = await chatNuevo();
    B.agregar("client", { id: "c-w1", workspaceId: "w1", firstName: "Lu" });
    const noExiste = { ok: false, error: "No encontramos ese chat." };
    expect(await A.responder(OTRA_INSTITUCION, id, "hola", "tok-1", { ahora: AHORA })).toEqual(noExiste);
    expect(await A.tomar(OTRA_INSTITUCION, id)).toEqual(noExiste);
    expect(await A.devolverAlBot(OTRA_INSTITUCION, id)).toEqual(noExiste);
    expect(await A.resolver(OTRA_INSTITUCION, id)).toEqual(noExiste);
    expect(await A.marcarLeido(OTRA_INSTITUCION, id)).toEqual(noExiste);
    expect(await A.crearContactoDesdeChat(OTRA_INSTITUCION, id)).toEqual(noExiste);
    expect(await A.vincularCliente(OTRA_INSTITUCION, id, "c-w1")).toMatchObject({ ok: false });
    expect(chats()[0]).toMatchObject({ estado: "BOT", noLeidos: 2, clientId: null });
    expect(mensajes()).toHaveLength(0);
  });
});

describe("tomar, devolver, resolver", () => {
  it("tomar: HUMANO asignado a quien toma, con candado de fila y mensaje SISTEMA", async () => {
    const { id } = await chatNuevo();
    expect(await A.tomar(ANA, id, { ahora: AHORA })).toEqual({ ok: true, cambio: true });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 2, botPausadoHasta: null });
    expect(mensajes()).toHaveLength(1);
    expect(mensajes()[0]).toMatchObject({ direccion: "SISTEMA", autor: "SISTEMA", texto: "Ana tomó el chat", createdAt: AHORA });
    expect(B.sql.some((s) => s.texto.includes('FOR UPDATE'))).toBe(true);
  });

  it("tomar dos veces no repite el aviso", async () => {
    const { id } = await chatNuevo();
    await A.tomar(ANA, id, { ahora: AHORA });
    await A.tomar(ANA, id, { ahora: AHORA });
    expect(mensajes()).toHaveLength(1);
  });

  it("devolver al bot y resolver dejan su aviso; repetirlos no", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 2 });
    await A.devolverAlBot(ANA, id, { ahora: AHORA });
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null });
    await A.devolverAlBot(ANA, id, { ahora: AHORA });
    await A.resolver(ANA, id, { ahora: AHORA });
    await A.resolver(ANA, id, { ahora: AHORA });
    expect(chats()[0].estado).toBe("RESUELTO");
    expect(mensajes().map((m) => m.texto)).toEqual(["Ana devolvió el chat al bot", "Ana marcó el chat como resuelto"]);
  });
});

describe("pausarDesdeElSistema", () => {
  const pausaDe = (horas: number) => {
    const hasta = (chats()[0]!.botPausadoHasta as Date).getTime() - Date.now();
    expect(Math.abs(hasta - horas * 3_600_000)).toBeLessThan(60_000);
  };

  it("chat del bot: el bot se pausa las horas de la conexión, sin asignar a nadie, y queda la nota", async () => {
    B.agregar("fotofficeWaConexion", { ...conexionReal, pausaBotHoras: 6 });
    const { id } = await chatNuevo();
    await A.pausarDesdeElSistema("w1", id, "Cami", "COBRANZA");
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
    pausaDe(6);
    expect(mensajes().map((m) => [m.direccion, m.texto])).toEqual([["SISTEMA", "Reclamo de cuota enviado por Cami. El bot vuelve a atender en 6 h."]]);
  });

  it("sin conexión guardada: usa la pausa por omisión (4 h)", async () => {
    const { id } = await chatNuevo();
    await A.pausarDesdeElSistema("w1", id, "Daniel", "COBRANZA");
    pausaDe(4);
    expect(mensajes().map((m) => m.texto)).toEqual(["Reclamo de cuota enviado por Daniel. El bot vuelve a atender en 4 h."]);
  });

  it("vencida la pausa, el bot vuelve a atender solo", async () => {
    const { id } = await chatNuevo();
    await A.pausarDesdeElSistema("w1", id, "Cami", "COBRANZA");
    const chat = chats()[0]!;
    const { atiendeElBot } = await import("./reglas");
    const estado = { estado: chat.estado, asignadoUserId: chat.asignadoUserId, botPausadoHasta: chat.botPausadoHasta, ultimoEntranteEn: null, botExcluido: false } as Parameters<typeof atiendeElBot>[0];
    expect(atiendeElBot(estado, new Date())).toBe(false);
    expect(atiendeElBot(estado, new Date(Date.now() + 5 * 3_600_000))).toBe(true);
  });

  it("chat cerrado: se reabre en pausa", async () => {
    const { id } = await chatNuevo({ estado: "RESUELTO" });
    await A.pausarDesdeElSistema("w1", id, "Cami", "COBRANZA");
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
  });

  it("chat que ya atiende una persona: no se toca, sólo queda la nota", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 3 });
    await A.pausarDesdeElSistema("w1", id, "Cami", "COBRANZA");
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 3, botPausadoHasta: null });
    expect(mensajes().map((m) => m.texto)).toEqual(["Reclamo de cuota enviado por Cami"]);
  });

  it("consulta de evento en Disponibles: no se pausa, pero queda la nota del reclamo", async () => {
    const { id } = await chatNuevo({ motivoPase: "EVENTO", estado: "BOT", asignadoUserId: null });
    await A.pausarDesdeElSistema("w1", id, "Cami", "COBRANZA");
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null, motivoPase: "EVENTO" });
    expect(mensajes().map((m) => [m.direccion, m.texto])).toEqual([["SISTEMA", "Reclamo de cuota enviado por Cami"]]);
  });

  it("seguimiento de consulta: la misma pausa, con la nota del seguimiento", async () => {
    const { id } = await chatNuevo();
    await A.pausarDesdeElSistema("w1", id, "Sabi", "SEGUIMIENTO");
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
    pausaDe(4);
    expect(mensajes().map((m) => m.texto)).toEqual(["Seguimiento enviado por Sabi. El bot vuelve a atender en 4 h."]);
  });

  it("seguimiento en un chat que ya atiende una persona: sólo la nota", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 3 });
    await A.pausarDesdeElSistema("w1", id, "Sabi", "SEGUIMIENTO");
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 3, botPausadoHasta: null });
    expect(mensajes().map((m) => m.texto)).toEqual(["Seguimiento enviado por Sabi"]);
  });

  it("chat de otro espacio: no lo toca", async () => {
    const { id } = await chatNuevo();
    await A.pausarDesdeElSistema("w2", id, "Cami", "COBRANZA");
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null });
    expect(mensajes()).toHaveLength(0);
  });
});

describe("responder", () => {
  it("fuera de las 24 h no envía ni escribe nada", async () => {
    const { id } = await chatNuevo({ ultimoEntranteEn: hace(25) });
    const enviar = vi.fn();
    const r = await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA, enviar });
    expect(r).toEqual({ ok: false, error: "Pasaron más de 24 horas desde el último mensaje del cliente: WhatsApp sólo permite responder con una plantilla aprobada." });
    expect(enviar).not.toHaveBeenCalled();
    expect(mensajes()).toHaveLength(0);
    expect(chats()[0].estado).toBe("BOT");
  });

  it("un chat sin mensajes del cliente tampoco admite texto libre", async () => {
    const { id } = await chatNuevo({ ultimoEntranteEn: null });
    expect(await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA })).toMatchObject({ ok: false });
  });

  it("texto vacío o de más de 4096 caracteres se rechaza", async () => {
    const { id } = await chatNuevo();
    expect(await A.responder(ANA, id, "   ", "tok-1", { ahora: AHORA })).toMatchObject({ ok: false });
    expect(await A.responder(ANA, id, "a".repeat(4097), "tok-1", { ahora: AHORA })).toMatchObject({ ok: false });
    expect(await A.responder(ANA, id, 42, "tok-1", { ahora: AHORA })).toMatchObject({ ok: false });
    expect(mensajes()).toHaveLength(0);
  });

  it("sin haber tomado el chat lo toma (SISTEMA) y deja el mensaje con su autor; simulado", async () => {
    const { id } = await chatNuevo();
    const r = await A.responder(ANA, id, "  Hola Lucía  ", "tok-1", { ahora: AHORA });
    expect(r).toMatchObject({ ok: true, estadoEnvio: "SIMULADO" });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 2, noLeidos: 0 });
    const [sistema, saliente] = mensajes();
    expect(sistema).toMatchObject({ direccion: "SISTEMA", texto: "Ana tomó el chat" });
    expect(saliente).toMatchObject({
      direccion: "SALIENTE", autor: "USUARIO", autorUserId: 2, autorLabel: "Ana", texto: "Hola Lucía", estadoEnvio: "SIMULADO", waMessageId: null,
    });
    expect((sistema.createdAt as Date).getTime()).toBeLessThan((saliente.createdAt as Date).getTime());
  });

  it("si ya es suyo, no repite el aviso de que lo tomó", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 2 });
    await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA });
    expect(mensajes()).toHaveLength(1);
    expect(mensajes()[0].direccion).toBe("SALIENTE");
  });

  it("envío real exitoso: ENVIADO con el id de Meta", async () => {
    const { id } = await chatNuevo();
    B.agregar("fotofficeWaConexion", { workspaceId: "w1", modo: "REAL", phoneNumberId: "123" });
    const enviar = vi.fn(async () => ({ ok: true as const, simulado: false as const, waMessageId: "wamid.OK" }));
    const r = await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA, enviar });
    expect(r).toMatchObject({ ok: true, estadoEnvio: "ENVIADO" });
    expect(enviar).toHaveBeenCalledWith(expect.objectContaining(conexionReal), WA, "hola");
    expect(mensajes().at(-1)).toMatchObject({ estadoEnvio: "ENVIADO", waMessageId: "wamid.OK", errorCodigo: null });
  });

  it("falla de Meta: el mensaje queda FALLO con el código y la acción avisa; el chat igual quedó tomado", async () => {
    const { id } = await chatNuevo();
    const enviar = vi.fn(async () => ({ ok: false as const, codigo: "131047" }));
    const r = await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA, enviar });
    expect(r).toMatchObject({ ok: false });
    expect(mensajes().at(-1)).toMatchObject({ direccion: "SALIENTE", estadoEnvio: "FALLO", errorCodigo: "131047" });
    expect(chats()[0].estado).toBe("HUMANO");
  });

  it("el envío ocurre FUERA de la transacción y con el mensaje ya PENDIENTE", async () => {
    const { id } = await chatNuevo();
    let estadoAlEnviar: string | undefined;
    const enviar = vi.fn(async () => {
      estadoAlEnviar = mensajes().at(-1)?.estadoEnvio as string;
      return { ok: true as const, simulado: true as const };
    });
    await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA, enviar });
    expect(estadoAlEnviar).toBe("PENDIENTE");
  });

  it("si el envío revienta, queda FALLO y no se pierde el mensaje", async () => {
    const { id } = await chatNuevo();
    const enviar = vi.fn(async () => { throw new Error("boom con el texto hola"); });
    const r = await A.responder(ANA, id, "hola", "tok-1", { ahora: AHORA, enviar });
    expect(r).toMatchObject({ ok: false });
    expect(mensajes().at(-1)).toMatchObject({ estadoEnvio: "FALLO", errorCodigo: "INTERNO" });
  });

  it("no loguea el texto ni el teléfono", async () => {
    const { id } = await chatNuevo();
    const enviar = vi.fn(async () => ({ ok: false as const, codigo: "RED" }));
    await A.responder(ANA, id, "texto-secreto", "tok-1", { ahora: AHORA, enviar });
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toMatch(/texto-secreto|549341/);
  });
});

describe("vincular y crear contacto", () => {
  it("si el chat ya tiene otro cliente, no lo pisa salvo `reemplazar`", async () => {
    const { id } = await chatNuevo({ clientId: "c1" });
    B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu" });
    B.agregar("client", { id: "c3", workspaceId: "w1", firstName: "Otro" });
    expect(await A.vincularCliente(ANA, id, "c3")).toEqual({ ok: false, error: "Este chat ya está vinculado a otro cliente." });
    expect(chats()[0].clientId).toBe("c1");
    expect(await A.vincularCliente(ANA, id, "c1")).toEqual({ ok: true });
    expect(await A.vincularCliente(ANA, id, "c3", { reemplazar: true })).toEqual({ ok: true });
    expect(chats()[0].clientId).toBe("c3");
    expect(B.sql.some((q) => q.texto.includes("FOR UPDATE"))).toBe(true);
  });

  it("vincula un cliente del mismo workspace y rechaza el de otro", async () => {
    const { id } = await chatNuevo();
    B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu" });
    B.agregar("client", { id: "c2", workspaceId: "w2", firstName: "Ajeno" });
    expect(await A.vincularCliente(ANA, id, "c2")).toMatchObject({ ok: false });
    expect(chats()[0].clientId).toBeNull();
    expect(await A.vincularCliente(ANA, id, "c1")).toEqual({ ok: true });
    expect(chats()[0].clientId).toBe("c1");
    expect(await A.vincularCliente(ANA, id, 7)).toMatchObject({ ok: false });
  });

  it("crea el cliente con el teléfono del chat, el nombre del perfil, y lo vincula", async () => {
    const { id } = await chatNuevo({ nombre: "Lucía Pérez Gómez" });
    const r = await A.crearContactoDesdeChat(ANA, id);
    expect(r).toMatchObject({ ok: true, clientId: expect.any(String) });
    const c = B.datos.client.find((x) => x.id === (r as { clientId: string }).clientId)!;
    expect(c).toMatchObject({ workspaceId: "w1", phone: WA, firstName: "Lucía", lastName: "Pérez Gómez", createdByUserId: 2 });
    expect(chats()[0].clientId).toBe(c.id);
    expect(B.datos.clientAudit[0]).toMatchObject({ clientId: c.id, actorUserId: 2, actorLabel: "Ana" });
  });

  it("usa el nombre indicado, y rechaza si el chat ya tiene cliente", async () => {
    const { id } = await chatNuevo({ nombre: "Perfil" });
    const r = await A.crearContactoDesdeChat(ANA, id, "Marta Díaz");
    expect(B.datos.client[0]).toMatchObject({ firstName: "Marta", lastName: "Díaz" });
    expect(r).toMatchObject({ ok: true });
    expect(await A.crearContactoDesdeChat(ANA, id)).toEqual({ ok: false, error: "Este chat ya tiene un cliente vinculado." });
    expect(B.datos.client).toHaveLength(1);
  });

  it("si ya hay un cliente con ese teléfono lo vincula en vez de duplicar", async () => {
    const { id } = await chatNuevo();
    B.agregar("client", { id: "viejo", workspaceId: "w1", firstName: "Lu", phone: "341 341-9869" });
    expect(await A.crearContactoDesdeChat(ANA, id)).toMatchObject({ ok: true, clientId: "viejo" });
    expect(B.datos.client).toHaveLength(1);
  });

  it("un chat de Instagram crea la ficha sin teléfono y nunca vincula por el IGSID", async () => {
    const { id } = await chatNuevo({ canal: "INSTAGRAM", waId: "3413419869", nombre: "Lu Pérez", usuarioInstagram: "lu" });
    B.agregar("client", { id: "viejo", workspaceId: "w1", firstName: "Lu", phone: "341 341-9869" });
    B.agregar("client", { id: "sinTel", workspaceId: "w1", firstName: "Lu", lastName: "Pérez", phone: null });
    const r = await A.crearContactoDesdeChat(ANA, id);
    expect(r).toMatchObject({ ok: true });
    const clientId = (r as { clientId: string }).clientId;
    expect(["viejo", "sinTel"]).not.toContain(clientId);
    expect(B.datos.client.find((c) => c.id === clientId)).toMatchObject({ phone: null, firstName: "Lu", lastName: "Pérez" });
    expect(chats()[0].clientId).toBe(clientId);
  });

  it("sin nombre de perfil, la ficha de Instagram se llama @usuario", async () => {
    const { id } = await chatNuevo({ canal: "INSTAGRAM", waId: "17841400000001", usuarioInstagram: "sofi.rodriguez" });
    const r = await A.crearContactoDesdeChat(ANA, id);
    expect(B.datos.client.find((c) => c.id === (r as { clientId: string }).clientId)).toMatchObject({ phone: null, firstName: "@sofi.rodriguez" });
  });

  it("crear la ficha exige también Gestionar en Clientes", async () => {
    const { id } = await chatNuevo();
    const sinClientes = ctxDe(5, "Sol", { "whatsapp-inbox": "MANAGE", clients: "VIEW" });
    expect(await A.crearContactoDesdeChat(sinClientes, id)).toMatchObject({ ok: false });
    expect(B.datos.client).toHaveLength(0);
  });
});

describe("responder: idempotencia, resultado real y modo REAL sin token", () => {
  const ok = async () => ({ ok: true as const, simulado: false as const, waMessageId: "wamid.OK" });

  it("exige un clientToken válido", async () => {
    const { id } = await chatNuevo();
    for (const t of [undefined, "", "a".repeat(65), "con espacio", 5]) {
      expect(await A.responder(ANA, id, "hola", t, { ahora: AHORA })).toMatchObject({ ok: false });
    }
    expect(mensajes()).toHaveLength(0);
  });

  it("reintento con el mismo token: no envía otra vez y devuelve el estado guardado", async () => {
    const { id } = await chatNuevo();
    B.agregar("fotofficeWaConexion", { workspaceId: "w1", modo: "REAL", phoneNumberId: "123" });
    const enviar = vi.fn(ok);
    const a = await A.responder(ANA, id, "hola", "tok-9", { ahora: AHORA, enviar });
    const b = await A.responder(ANA, id, "hola", "tok-9", { ahora: AHORA, enviar });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(b).toEqual(a);
    expect(b).toMatchObject({ ok: true, estadoEnvio: "ENVIADO" });
    expect(mensajes().filter((m) => m.direccion === "SALIENTE")).toHaveLength(1);
    // Otro token es otro mensaje.
    await A.responder(ANA, id, "hola", "tok-10", { ahora: AHORA, enviar });
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it("el reintento tras un envío fallido sigue siendo fallido y tampoco reenvía; fuera de ventana igual devuelve lo guardado", async () => {
    const { id } = await chatNuevo();
    const enviar = vi.fn(async () => ({ ok: false as const, codigo: "131047" }));
    await A.responder(ANA, id, "hola", "t", { ahora: AHORA, enviar });
    const dos = await A.responder(ANA, id, "hola", "t", { ahora: new Date(AHORA.getTime() + 30 * 3_600_000), enviar });
    expect(dos).toMatchObject({ ok: false });
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("choque del único (otra petición ganó la carrera): devuelve su estado sin enviar", async () => {
    const { id } = await chatNuevo();
    const enviar = vi.fn(ok);
    // Nuestra transacción choca con el único porque la otra petición confirmó su mensaje primero.
    const dp = B.prisma as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const original = dp.$transaction;
    dp.$transaction = async () => {
      dp.$transaction = original;
      B.agregar("fotofficeWaMensaje", {
        workspaceId: "w1", chatId: id, direccion: "SALIENTE", autor: "USUARIO", estadoEnvio: "ENVIADO", clientToken: "t-carrera", waMessageId: "wamid.R",
      });
      throw Object.assign(new Error("unique"), { code: "P2002" });
    };
    const r = await A.responder(ANA, id, "hola", "t-carrera", { ahora: AHORA, enviar });
    expect(r).toMatchObject({ ok: true, estadoEnvio: "ENVIADO" });
    expect(enviar).not.toHaveBeenCalled();
    expect(mensajes().filter((m) => m.direccion === "SALIENTE")).toHaveLength(1);
  });

  it("P2002 al guardar el waMessageId: queda ENVIADO sin id", async () => {
    const { id } = await chatNuevo();
    B.agregar("fotofficeWaMensaje", { workspaceId: "w1", chatId: id, direccion: "SALIENTE", autor: "CELULAR", estadoEnvio: "ENVIADO", waMessageId: "wamid.OK" });
    const r = await A.responder(ANA, id, "hola", "t", { ahora: AHORA, enviar: vi.fn(ok) });
    expect(r).toMatchObject({ ok: true, estadoEnvio: "ENVIADO" });
    expect(mensajes().find((m) => m.clientToken === "t")).toMatchObject({ estadoEnvio: "ENVIADO", waMessageId: null });
  });

  it("si falla el registro del resultado tras un envío real: PENDIENTE con aviso, nunca ENVIADO", async () => {
    const { id } = await chatNuevo();
    const dp = B.prisma as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const originalTabla = dp.fotofficeWaMensaje;
    dp.fotofficeWaMensaje = new Proxy(originalTabla, {
      get: (t, m: string) => (m === "update" ? async () => { throw new Error("db caída"); } : t[m]),
    });
    try {
      const r = await A.responder(ANA, id, "hola", "t", { ahora: AHORA, enviar: vi.fn(ok) });
      expect(r).toMatchObject({ ok: true, estadoEnvio: "PENDIENTE", aviso: expect.stringContaining("No pudimos confirmar") });
      expect(mensajes().find((m) => m.clientToken === "t")?.estadoEnvio).toBe("PENDIENTE");
    } finally {
      dp.fotofficeWaMensaje = originalTabla;
    }
  });

  it("modo REAL sin token usable: FALLO SIN_TOKEN y mensaje claro (no simula)", async () => {
    const { id } = await chatNuevo();
    B.agregar("fotofficeWaConexion", { workspaceId: "w1", modo: "REAL", phoneNumberId: "123" });
    const r = await A.responder(ANA, id, "hola", "t", { ahora: AHORA }); // envío real de lib: el vault simulado no tiene token
    expect(r).toEqual({ ok: false, error: "Falta el token de WhatsApp en Configuración → WhatsApp." });
    expect(mensajes().at(-1)).toMatchObject({ estadoEnvio: "FALLO", errorCodigo: "SIN_TOKEN" });
  });
});

describe("marcarLeido bajo candado", () => {
  it("toma el candado de la fila", async () => {
    const { id } = await chatNuevo();
    await A.marcarLeido(ANA, id);
    expect(B.sql.some((q) => q.texto.includes("FOR UPDATE"))).toBe(true);
  });
});

describe("estadoVisible", () => {
  it("un PENDIENTE de más de 2 minutos es INCIERTO; el resto no cambia", () => {
    const m = (estadoEnvio: string, min: number) => ({ estadoEnvio, createdAt: new Date(AHORA.getTime() - min * 60_000) });
    expect(estadoVisible(m("PENDIENTE", 1), AHORA)).toBe("PENDIENTE");
    expect(estadoVisible(m("PENDIENTE", 3), AHORA)).toBe("INCIERTO");
    expect(estadoVisible(m("ENVIADO", 60), AHORA)).toBe("ENVIADO");
    expect(estadoVisible(m("FALLO", 60), AHORA)).toBe("FALLO");
  });
});

describe("vista previa del chat", () => {
  it("responder desde el panel la actualiza; tomar (mensaje de sistema) no la cambia", async () => {
    await P.fotofficeWaConexion.create({ data: conexionReal });
    const { id } = await chatNuevo({ ultimoMensajeTexto: "del cliente", ultimoMensajeTipo: "TEXTO", ultimoMensajeEn: hace(2) });
    await A.tomar(ANA, id);
    expect(chats()[0]).toMatchObject({ ultimoMensajeTexto: "del cliente", ultimoMensajeTipo: "TEXTO" });
    const enviar = vi.fn(async () => ({ ok: true as const, waMessageId: "wamid.x" }));
    await A.responder(ANA, id, "Te paso el presupuesto", "tok-prev", { ahora: AHORA, enviar } as never);
    expect(chats()[0]).toMatchObject({ ultimoMensajeTexto: "Te paso el presupuesto", ultimoMensajeTipo: "TEXTO" });
  });
});

describe("responder en un chat de Instagram", () => {
  it("le pasa el canal INSTAGRAM y el IGSID al envío", async () => {
    const { id } = await chatNuevo({ canal: "INSTAGRAM", waId: "5550001" });
    const enviar = vi.fn(async () => ({ ok: true as const, simulado: false as const, waMessageId: "m_1" }));
    const r = await A.responder(ANA, id, "hola", "t-ig", { ahora: AHORA, enviar });
    expect(r).toMatchObject({ ok: true, estadoEnvio: "ENVIADO" });
    const [, destino, texto, deps, canal] = enviar.mock.calls[0] as unknown as [unknown, string, string, unknown, string];
    expect([destino, texto, deps, canal]).toEqual(["5550001", "hola", {}, "INSTAGRAM"]);
    expect(mensajes().find((m) => m.clientToken === "t-ig")).toMatchObject({ estadoEnvio: "ENVIADO", waMessageId: "m_1" });
  });

  it("Instagram sin conectar: el aviso habla de Instagram, no del token de WhatsApp", async () => {
    const { id } = await chatNuevo({ canal: "INSTAGRAM", waId: "5550001" });
    B.agregar("fotofficeWaConexion", { workspaceId: "w1", modo: "REAL", phoneNumberId: "123", igPageId: null, igActivo: false });
    const r = await A.responder(ANA, id, "hola", "t-ig2", { ahora: AHORA });
    expect(r).toEqual({ ok: false, error: "Instagram no está conectado: revisá la conexión en Configuración → WhatsApp → Instagram." });
    expect(mensajes().at(-1)).toMatchObject({ estadoEnvio: "FALLO", errorCodigo: "SIN_PAGINA" });
  });

  it("un chat de WhatsApp sigue llamando al envío como siempre (sin canal: WhatsApp por omisión)", async () => {
    const { id } = await chatNuevo();
    const enviar = vi.fn(async () => ({ ok: true as const, simulado: true as const }));
    await A.responder(ANA, id, "hola", "t-wa", { ahora: AHORA, enviar });
    expect(enviar.mock.calls[0] as unknown as unknown[]).toHaveLength(3);
  });
});

describe("derivar", () => {
  const CAMI = { userId: 7, nombre: "Camila", puedeOperar: true };
  const deps = (persona: typeof CAMI | null = CAMI) => ({ ahora: AHORA, personaQuePuedeAtender: vi.fn(async () => persona) });

  it("a una persona: HUMANO, asignado a ella y el SISTEMA «Ana se lo derivó a Camila»", async () => {
    const { id } = await chatNuevo();
    const d = deps();
    expect(await A.derivar(ANA, id, 7, d)).toEqual({ ok: true, cambio: true });
    expect(d.personaQuePuedeAtender).toHaveBeenCalledWith("w1", 7);
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 7, botPausadoHasta: null });
    expect(mensajes().map((m) => m.texto)).toEqual(["Ana se lo derivó a Camila"]);
  });

  it("a alguien sin Gestionar o de otra institución: no", async () => {
    const { id } = await chatNuevo();
    expect(await A.derivar(ANA, id, 7, deps(null))).toEqual({ ok: false, error: "Esa persona no puede atender la Bandeja." });
    expect(await A.derivar(ANA, id, "7; drop", deps())).toEqual({ ok: false, error: "Esa persona no puede atender la Bandeja." });
    expect(chats()[0].asignadoUserId).toBeNull();
  });

  it("con sólo Ver o desde otra institución: no", async () => {
    const { id } = await chatNuevo();
    expect(await A.derivar(LEO, id, 7, deps())).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    expect(await A.derivar(OTRA_INSTITUCION, id, 7, deps())).toEqual({ ok: false, error: "No encontramos ese chat." });
  });

  it("al bot: como devolver; con el número excluido, no", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 2 });
    expect(await A.derivar(ANA, id, "bot", deps())).toEqual({ ok: true, cambio: true });
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null });
    expect(mensajes().map((m) => m.texto)).toEqual(["Ana se lo derivó al bot"]);
    const otro = await P.fotofficeWaChat.create({ data: { workspaceId: "w1", waId: "549111", ultimoMensajeEn: hace(1), estado: "HUMANO", asignadoUserId: 2, botExcluido: true } });
    expect(await A.derivar(ANA, otro.id, "bot", deps())).toEqual({ ok: false, error: "El bot no atiende este número." });
  });

  it("a quien ya lo tiene: sin cambio ni aviso; un RESUELTO se reabre asignado", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 7 });
    expect(await A.derivar(ANA, id, 7, deps())).toEqual({ ok: true, cambio: false });
    expect(mensajes()).toHaveLength(0);
    const r = await P.fotofficeWaChat.create({ data: { workspaceId: "w1", waId: "549222", ultimoMensajeEn: hace(1), estado: "RESUELTO", resueltoPorUserId: 2 } });
    await A.derivar(ANA, r.id, 7, deps());
    expect(chats().find((c) => c.id === r.id)).toMatchObject({ estado: "HUMANO", asignadoUserId: 7, resueltoPorUserId: null });
  });

  it("resolver guarda quién lo resolvió", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 2 });
    await A.resolver(ANA, id, { ahora: AHORA });
    expect(chats()[0]).toMatchObject({ estado: "RESUELTO", asignadoUserId: null, resueltoPorUserId: 2 });
  });
});

describe("notas internas", () => {
  it("guarda una NOTA con autor y no toca la hora, los no leídos ni la vista previa", async () => {
    const { id } = await chatNuevo({ ultimoMensajeTexto: "hola", ultimoMensajeTipo: "TEXTO" });
    const antes = { ...chats()[0] };
    expect(await A.agregarNota(ANA, id, "  Ya le pasé el Oro  ", { ahora: AHORA })).toEqual({ ok: true });
    expect(mensajes()).toHaveLength(1);
    expect(mensajes()[0]).toMatchObject({ direccion: "NOTA", autor: "USUARIO", autorUserId: 2, autorLabel: "Ana", texto: "Ya le pasé el Oro" });
    expect(chats()[0]).toMatchObject({ ultimoMensajeEn: antes.ultimoMensajeEn, noLeidos: antes.noLeidos, ultimoMensajeTexto: "hola", estado: antes.estado });
  });
  it("pide Gestionar, texto y el chat de su institución", async () => {
    const { id } = await chatNuevo();
    expect(await A.agregarNota(LEO, id, "x")).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    expect(await A.agregarNota(ANA, id, "   ")).toEqual({ ok: false, error: "Escribí la nota antes de guardarla." });
    expect(await A.agregarNota(ANA, id, "x".repeat(4097))).toEqual({ ok: false, error: "El mensaje puede tener hasta 4096 caracteres." });
    expect(await A.agregarNota(OTRA_INSTITUCION, id, "x")).toEqual({ ok: false, error: "No encontramos ese chat." });
    expect(mensajes()).toHaveLength(0);
  });
});

describe("Nuevo para vos", () => {
  const deps = { ahora: AHORA, personaQuePuedeAtender: vi.fn(async (_w: string, userId: number) => ({ userId, nombre: "Camila", puedeOperar: true })) };
  it("derivar a otra persona la marca; derivarse a uno mismo o al bot, no", async () => {
    const { id } = await chatNuevo();
    await A.derivar(ANA, id, 7, deps);
    expect(chats()[0].derivadoSinVerUserId).toBe(7);
    await A.derivar(ANA, id, 2, deps);
    expect(chats()[0].derivadoSinVerUserId).toBeNull();
    await A.derivar(ANA, id, 7, deps);
    await A.derivar(ANA, id, "bot", deps);
    expect(chats()[0].derivadoSinVerUserId).toBeNull();
  });
  it("abrir el chat la borra sólo para esa persona", async () => {
    const { id } = await chatNuevo({ derivadoSinVerUserId: 7 });
    await A.marcarLeido(ANA, id);
    expect(chats()[0].derivadoSinVerUserId).toBe(7);
    await A.marcarLeido({ ...ANA, userId: 7 }, id);
    expect(chats()[0].derivadoSinVerUserId).toBeNull();
  });
});

describe("consultas de eventos Disponibles", () => {
  const CAMI = ctxDe(5, "Cami", { "whatsapp-inbox": "MANAGE", clients: "MANAGE" });
  const personas = vi.fn(async () => [
    { userId: 2, nombre: "Ana", puedeOperar: true },
    { userId: 5, nombre: "Cami", puedeOperar: true },
  ]);
  const deps = { ahora: AHORA, personas };
  const disponible = (p: Record<string, unknown> = {}) => chatNuevo({ estado: "HUMANO", motivoPase: "EVENTO", ...p });
  const presupuestos = () => B.datos.fotofficePresupuesto;

  it("tomar una disponible: asignada, con hora, vendedora, plazo y el SISTEMA a su nombre", async () => {
    const { id } = await disponible();
    expect(await A.tomar(CAMI, id, deps)).toEqual({ ok: true, cambio: true });
    expect(chats()[0]).toMatchObject({
      estado: "HUMANO", asignadoUserId: 5, vendedorUserId: 5, tomadoEn: AHORA, motivoPase: "EVENTO",
      liberarSiSinRespuestaEn: new Date(AHORA.getTime() + 24 * 3_600_000),
    });
    expect(mensajes()).toHaveLength(1);
    expect(mensajes()[0]).toMatchObject({ direccion: "SISTEMA", texto: "Cami tomó la consulta", autorUserId: 5 });
  });

  it("si otra persona ya la tomó, la segunda falla con su nombre y el chat no cambia", async () => {
    const { id } = await disponible();
    await A.tomar(CAMI, id, deps);
    const antes = { ...chats()[0] };
    expect(await A.tomar(ANA, id, deps)).toEqual({ ok: false, error: "Ya la tomó Cami" });
    expect(chats()[0]).toEqual(antes);
    expect(mensajes()).toHaveLength(1);
  });

  it("al tomarla, los presupuestos abiertos sin vendedora del cliente pasan a quien tomó; los demás quedan igual", async () => {
    B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu" });
    B.agregar("fotofficePresupuesto", { id: "p-libre", workspaceId: "w1", clientId: "c1", consultaLeadId: "l1", vendedorUserId: null, ownerUserId: 9 });
    B.agregar("fotofficePresupuesto", { id: "p-ajeno", workspaceId: "w1", clientId: "c1", consultaLeadId: "l2", vendedorUserId: 2, ownerUserId: 2 });
    B.agregar("fotofficePresupuesto", { id: "p-con-pedido", workspaceId: "w1", clientId: "c1", consultaLeadId: "l3", vendedorUserId: null, ownerUserId: 9 });
    B.agregar("fotofficePresupuesto", { id: "p-otro-cliente", workspaceId: "w1", clientId: "c2", consultaLeadId: "l4", vendedorUserId: null, ownerUserId: 9 });
    B.agregar("fotofficePedido", { id: "ped1", workspaceId: "w1", number: 1, clientId: "c1", presupuestoId: "p-con-pedido" });
    const { id } = await disponible({ clientId: "c1" });
    expect(await A.tomar(CAMI, id, deps)).toMatchObject({ ok: true });
    const por = (pid: string) => presupuestos().find((p) => p.id === pid);
    expect(por("p-libre")).toMatchObject({ vendedorUserId: 5, ownerUserId: 5 });
    expect(por("p-ajeno")).toMatchObject({ vendedorUserId: 2, ownerUserId: 2 });
    expect(por("p-con-pedido")).toMatchObject({ vendedorUserId: null, ownerUserId: 9 });
    expect(por("p-otro-cliente")).toMatchObject({ vendedorUserId: null, ownerUserId: 9 });
  });

  it("tomar un chat común no toca presupuestos ni pone plazo", async () => {
    B.agregar("fotofficePresupuesto", { id: "p1", workspaceId: "w1", clientId: "c1", consultaLeadId: "l1", vendedorUserId: null, ownerUserId: 9 });
    const { id } = await chatNuevo({ clientId: "c1" });
    await A.tomar(CAMI, id, deps);
    expect(chats()[0]).toMatchObject({ asignadoUserId: 5, liberarSiSinRespuestaEn: null });
    expect(chats()[0].vendedorUserId ?? null).toBeNull();
    expect(presupuestos()[0]).toMatchObject({ vendedorUserId: null, ownerUserId: 9 });
    expect(mensajes()[0].texto).toBe("Cami tomó el chat");
  });

  it("soltar: sólo quien la tomó; vuelve a Disponibles con el SISTEMA a su nombre", async () => {
    const { id } = await disponible();
    await A.tomar(CAMI, id, deps);
    expect(await A.soltar(ANA, id, deps)).toEqual({ ok: false, error: "Sólo quien tomó la consulta puede soltarla" });
    expect(chats()[0].asignadoUserId).toBe(5);
    expect(await A.soltar(CAMI, id, deps)).toMatchObject({ ok: true });
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null, vendedorUserId: null, tomadoEn: null, liberarSiSinRespuestaEn: null, motivoPase: "EVENTO", botPausadoHasta: null });
    expect(mensajes().at(-1)).toMatchObject({ direccion: "SISTEMA", texto: "Cami soltó la consulta", autorUserId: 5 });
    // Vuelve a Disponibles con el bot atendiendo.
    expect(esDisponible(aEstado(chats()[0] as never))).toBe(true);
    expect(atiendeElBot(aEstado(chats()[0] as never), AHORA)).toBe(true);
  });

  it("marcada por el bot (BOT + EVENTO): tomarla calla al bot y queda como venta de quien la toma", async () => {
    const { id } = await disponible({ estado: "BOT" });
    expect(await A.tomar(CAMI, id, deps)).toEqual({ ok: true, cambio: true });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 5, vendedorUserId: 5, tomadoEn: AHORA, botPausadoHasta: null, motivoPase: "EVENTO" });
    expect(atiendeElBot(aEstado(chats()[0] as never), AHORA)).toBe(false);
    expect(mensajes()[0]).toMatchObject({ direccion: "SISTEMA", texto: "Cami tomó la consulta" });
  });

  it("marcada por el bot: responderle desde el panel la toma como venta", async () => {
    const { id } = await disponible({ estado: "BOT" });
    expect(await A.responder(CAMI, id, "Hola, soy Cami", "tok-bot-ev", { ahora: AHORA })).toMatchObject({ ok: true });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 5, vendedorUserId: 5, liberarSiSinRespuestaEn: null });
  });

  it("marcada por el bot: devolver al bot y resolver la sacan de Disponibles", async () => {
    const { id } = await disponible({ estado: "BOT" });
    expect(await A.devolverAlBot(CAMI, id, deps)).toEqual({ ok: true, cambio: true });
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null, motivoPase: null });
    const otra = await disponible({ estado: "BOT", waId: "5493410000999" });
    expect(await A.resolver(CAMI, otra.id, deps)).toEqual({ ok: true, cambio: true });
    expect(chats().find((c) => c.id === otra.id)).toMatchObject({ estado: "RESUELTO", motivoPase: null });
  });

  it("soltar un chat que no es de evento no se puede", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", asignadoUserId: 5 });
    expect(await A.soltar(CAMI, id, deps)).toEqual({ ok: false, error: "Sólo quien tomó la consulta puede soltarla" });
  });

  it("responder quien la tomó apaga el plazo", async () => {
    const { id } = await disponible();
    await A.tomar(CAMI, id, deps);
    expect(chats()[0].liberarSiSinRespuestaEn).not.toBeNull();
    expect(await A.responder(CAMI, id, "Hola, te paso precios", "tok-v1", { ahora: AHORA })).toMatchObject({ ok: true });
    expect(chats()[0]).toMatchObject({ asignadoUserId: 5, vendedorUserId: 5, liberarSiSinRespuestaEn: null });
  });

  it("responder a una disponible sin tomarla es tomarla como venta, y el plazo queda apagado porque ya contestó", async () => {
    B.agregar("fotofficePresupuesto", { id: "p1", workspaceId: "w1", clientId: "c1", consultaLeadId: "l1", vendedorUserId: null, ownerUserId: 9 });
    const { id } = await disponible({ clientId: "c1" });
    expect(await A.responder(CAMI, id, "Hola!", "tok-d1", deps)).toMatchObject({ ok: true });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 5, vendedorUserId: 5, tomadoEn: AHORA, liberarSiSinRespuestaEn: null });
    expect(presupuestos()[0]).toMatchObject({ vendedorUserId: 5, ownerUserId: 5 });
    const [sistema, saliente] = mensajes();
    expect(sistema).toMatchObject({ direccion: "SISTEMA", texto: "Cami tomó la consulta", autorUserId: 5 });
    expect(saliente).toMatchObject({ direccion: "SALIENTE", autorUserId: 5, texto: "Hola!" });
  });

  const DUENO = { workspaceId: "w1", userId: 1, userLabel: "Daniel", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: { "whatsapp-inbox": "MANAGE" } } as never };

  it("I5: el dueño puede escribir en una consulta tomada por otra persona: sale el mensaje sin sacársela ni tocar el plazo", async () => {
    const { id } = await disponible();
    await A.tomar(CAMI, id, deps);
    const plazo = chats()[0].liberarSiSinRespuestaEn;
    expect(await A.responder(DUENO, id, "Te ayudo yo", "tok-o1", deps)).toMatchObject({ ok: true });
    expect(chats()[0]).toMatchObject({ asignadoUserId: 5, vendedorUserId: 5, liberarSiSinRespuestaEn: plazo });
    expect(mensajes().map((m) => m.direccion)).toEqual(["SISTEMA", "SALIENTE"]);
    expect(mensajes()[1]).toMatchObject({ autorUserId: 1, texto: "Te ayudo yo" });
  });

  it("I5: alguien del equipo no puede escribir en una consulta tomada por otra persona: «Esta consulta la tiene Cami» y no sale nada", async () => {
    const { id } = await disponible();
    await A.tomar(CAMI, id, deps);
    const antes = { ...chats()[0] };
    const enviar = vi.fn();
    expect(await A.responder(ANA, id, "Te ayudo yo", "tok-o2", { ...deps, enviar })).toEqual({ ok: false, error: "Esta consulta la tiene Cami" });
    expect(enviar).not.toHaveBeenCalled();
    expect(chats()[0]).toEqual(antes);
    expect(mensajes().map((m) => m.direccion)).toEqual(["SISTEMA"]);
  });

  it("I1: en modo RESPONSABLE (consulta de evento sin tomadoEn) responder la toma como siempre", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", motivoPase: "EVENTO", asignadoUserId: 5 });
    expect(await A.responder(ANA, id, "Hola, te paso precios", "tok-r1", deps)).toMatchObject({ ok: true });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 2 });
    expect(chats()[0].vendedorUserId ?? null).toBeNull();
    expect(mensajes().map((m) => m.direccion)).toEqual(["SISTEMA", "SALIENTE"]);
    expect(mensajes()[0].texto).toBe("Ana tomó el chat");
  });

  it("I2: no se puede soltar una consulta de evento que no se tomó de Disponibles (modo RESPONSABLE)", async () => {
    const { id } = await chatNuevo({ estado: "HUMANO", motivoPase: "EVENTO", asignadoUserId: 5 });
    expect(await A.soltar(CAMI, id, deps)).toEqual({ ok: false, error: "Sólo quien tomó la consulta puede soltarla" });
    expect(chats()[0]).toMatchObject({ asignadoUserId: 5 });
    expect(mensajes()).toHaveLength(0);
  });

  it("I3: al soltar, los presupuestos sin pedido de esa venta quedan sin vendedor/a y los recibe quien la toma después", async () => {
    B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu" });
    B.agregar("fotofficePresupuesto", { id: "p-libre", workspaceId: "w1", clientId: "c1", consultaLeadId: "l1", vendedorUserId: null, ownerUserId: 9 });
    B.agregar("fotofficePresupuesto", { id: "p-con-pedido", workspaceId: "w1", clientId: "c1", consultaLeadId: "l2", vendedorUserId: 5, ownerUserId: 5 });
    B.agregar("fotofficePresupuesto", { id: "p-ajeno", workspaceId: "w1", clientId: "c1", consultaLeadId: "l3", vendedorUserId: 7, ownerUserId: 7 });
    B.agregar("fotofficePedido", { id: "ped1", workspaceId: "w1", number: 1, clientId: "c1", presupuestoId: "p-con-pedido" });
    const { id } = await disponible({ clientId: "c1" });
    await A.tomar(CAMI, id, deps);
    const por = (pid: string) => presupuestos().find((p) => p.id === pid);
    expect(por("p-libre")).toMatchObject({ vendedorUserId: 5, ownerUserId: 5 });
    expect(await A.soltar(CAMI, id, deps)).toMatchObject({ ok: true });
    expect(por("p-libre")).toMatchObject({ vendedorUserId: null, ownerUserId: 5 });
    expect(por("p-con-pedido")).toMatchObject({ vendedorUserId: 5, ownerUserId: 5 });
    expect(por("p-ajeno")).toMatchObject({ vendedorUserId: 7, ownerUserId: 7 });
    expect(await A.tomar(ANA, id, deps)).toMatchObject({ ok: true });
    expect(por("p-libre")).toMatchObject({ vendedorUserId: 2, ownerUserId: 2 });
  });

  it("menor 1: si el envío falla, quien la tomó conserva el plazo", async () => {
    const { id } = await disponible();
    await A.tomar(CAMI, id, deps);
    const plazo = chats()[0].liberarSiSinRespuestaEn;
    expect(plazo).not.toBeNull();
    const enviar = vi.fn(async () => ({ ok: false as const, codigo: "131047" }));
    expect(await A.responder(CAMI, id, "Hola", "tok-f1", { ...deps, enviar })).toMatchObject({ ok: false });
    expect(chats()[0]).toMatchObject({ asignadoUserId: 5, liberarSiSinRespuestaEn: plazo });
    expect(mensajes().at(-1)).toMatchObject({ direccion: "SALIENTE", estadoEnvio: "FALLO" });
  });

  it("menor 1: escribirle a una disponible con un envío que falla la toma, pero con el plazo de 24 h corriendo", async () => {
    const { id } = await disponible();
    const enviar = vi.fn(async () => { throw new Error("sin red"); });
    expect(await A.responder(CAMI, id, "Hola", "tok-f2", { ...deps, enviar })).toMatchObject({ ok: false });
    expect(chats()[0]).toMatchObject({ asignadoUserId: 5, vendedorUserId: 5, tomadoEn: AHORA, liberarSiSinRespuestaEn: new Date(AHORA.getTime() + 24 * 3_600_000) });
  });

  describe("la dueña de la consulta", () => {
    const consulta = (leadId: string, vendedoraUserId: number | null, createdAt: Date) => {
      B.agregar("serviceSalesLead", { id: leadId, workspaceId: "w1", status: "QUOTED" });
      B.agregar("fotofficeConsulta", { id: `consulta-${leadId}`, workspaceId: "w1", leadId, clientId: "c1", vendedoraUserId, createdAt });
    };
    const duenas = () => Object.fromEntries(B.datos.fotofficeConsulta.map((c) => [c.leadId, c.vendedoraUserId]));
    beforeEach(() => {
      B.agregar("workspaceMembership", { workspaceId: "w1", userId: 1, role: "WORKSPACE_OWNER" });
      B.agregar("workspaceMembership", { workspaceId: "w1", userId: 5, role: "STAFF" });
      B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu" });
      consulta("vieja", null, hace(100));
      consulta("nueva", null, hace(2));
      B.agregar("fotofficePresupuesto", { id: "p1", workspaceId: "w1", clientId: "c1", consultaLeadId: "nueva", status: "ENVIADO", vendedorUserId: null, ownerUserId: 9 });
    });

    it("tomar una disponible deja como dueña de la consulta abierta más reciente a quien tomó", async () => {
      const { id } = await disponible({ clientId: "c1" });
      expect(await A.tomar(CAMI, id, deps)).toMatchObject({ ok: true });
      expect(duenas()).toEqual({ vieja: null, nueva: 5 });
    });

    it("responderle a una disponible también la deja como dueña", async () => {
      const { id } = await disponible({ clientId: "c1" });
      expect(await A.responder(CAMI, id, "Hola!", "tok-du1", deps)).toMatchObject({ ok: true });
      expect(duenas()).toEqual({ vieja: null, nueva: 5 });
    });

    it("el dueño del espacio toma el chat pero no queda como dueña de la consulta", async () => {
      const { id } = await disponible({ clientId: "c1" });
      expect(await A.tomar(DUENO, id, deps)).toMatchObject({ ok: true });
      expect(duenas()).toEqual({ vieja: null, nueva: null });
    });

    it("soltar deja la consulta sin dueña y sus presupuestos sin vendedora", async () => {
      const { id } = await disponible({ clientId: "c1" });
      await A.tomar(CAMI, id, deps);
      expect(await A.soltar(CAMI, id, deps)).toMatchObject({ ok: true });
      expect(duenas()).toEqual({ vieja: null, nueva: null });
      expect(presupuestos()[0]).toMatchObject({ vendedorUserId: null });
    });

    describe("la consulta ya tiene otra dueña", () => {
      const conDuena = async () => {
        B.agregar("user", { id: 2, name: "Ana" });
        B.datos.fotofficeConsulta.find((c) => c.leadId === "nueva")!.vendedoraUserId = 2;
        return disponible({ clientId: "c1" });
      };
      const sinCambios = (antes: unknown) => {
        expect(chats()[0]).toEqual(antes);
        expect(presupuestos()[0]).toMatchObject({ vendedorUserId: null, ownerUserId: 9 });
        expect(duenas()).toEqual({ vieja: null, nueva: 2 });
        expect(mensajes()).toHaveLength(0);
      };
      const rechazo = { ok: false, error: "Esta consulta ya la tiene Ana." };

      it("tomar se rechaza y no cambia nada", async () => {
        const { id } = await conDuena();
        const antes = { ...chats()[0] };
        expect(await A.tomar(CAMI, id, deps)).toEqual(rechazo);
        sinCambios(antes);
      });

      it("tampoco se la queda respondiendo: no sale el mensaje", async () => {
        const { id } = await conDuena();
        const antes = { ...chats()[0] };
        const enviar = vi.fn();
        expect(await A.responder(CAMI, id, "Hola", "tok-x1", { ...deps, enviar })).toEqual(rechazo);
        expect(enviar).not.toHaveBeenCalled();
        sinCambios(antes);
      });

      it("el dueño del espacio le puede escribir, sin tomarla", async () => {
        const { id } = await conDuena();
        expect(await A.responder(DUENO, id, "Te ayudo", "tok-x2", deps)).toMatchObject({ ok: true });
        // Queda a su cargo (el bot no le contesta encima) y sale de Disponibles, sin venta.
        expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 1, motivoPase: null });
        expect(chats()[0].vendedorUserId ?? null).toBeNull();
        expect(chats()[0].tomadoEn ?? null).toBeNull();
        expect(atiendeElBot(aEstado(chats()[0] as never), AHORA)).toBe(false);
        expect(presupuestos()[0]).toMatchObject({ vendedorUserId: null, ownerUserId: 9 });
        expect(duenas()).toEqual({ vieja: null, nueva: 2 });
      });

      it("la dueña sí puede tomar su chat", async () => {
        const { id } = await conDuena();
        B.datos.fotofficeConsulta.find((c) => c.leadId === "nueva")!.vendedoraUserId = 5;
        expect(await A.tomar(CAMI, id, deps)).toMatchObject({ ok: true });
        expect(chats()[0]).toMatchObject({ asignadoUserId: 5 });
      });
    });

    it("soltar no le saca la consulta a otra dueña", async () => {
      const { id } = await disponible({ clientId: "c1" });
      await A.tomar(CAMI, id, deps);
      B.datos.fotofficeConsulta.find((c) => c.leadId === "nueva")!.vendedoraUserId = 2;
      expect(await A.soltar(CAMI, id, deps)).toMatchObject({ ok: true });
      expect(duenas()).toEqual({ vieja: null, nueva: 2 });
    });
  });
});
