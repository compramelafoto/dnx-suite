import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));

const { atenderBotonPunto, atenderRespuestaPunto, pedirCoordinacion } = await import("./coordinacion");
type Deps = NonNullable<Parameters<typeof pedirCoordinacion>[3]>;
type Fila = Awaited<ReturnType<NonNullable<NonNullable<Deps["db"]>["porId"]>>> & object;

const GRUPO = "-100123";
// Lunes 7/12/2026 a las 10 h de Buenos Aires.
const AHORA = new Date("2026-12-07T13:00:00.000Z");
const JUEVES_17 = new Date("2026-12-10T20:00:00.000Z");
const DOMINGO_10 = new Date("2026-12-13T13:00:00.000Z");
const LUNES_8 = new Date("2026-12-14T11:00:00.000Z");
const HORA = 3_600_000;

const PUNTO = {
  id: "p1", workspaceId: "w1", nombre: "Lavalle 525", direccion: "Lavalle 525", localidad: "Rosario",
  horaDesde: 8, horaHasta: 19, dias: [1, 2, 3, 4, 5, 6], medios: ["VHS", "DVD", "CD"],
  responsableUserId: null, circuitId: null, telegramChatId: GRUPO, telegramChatNombre: "Lavalle", activo: true,
};
const CONEXION = { id: "con1", workspaceId: "w1", chatId: "555" } as Parameters<typeof atenderBotonPunto>[0];
const DATOS = { puntoId: "p1", tipo: "ENTREGA" as const, inicio: JUEVES_17, nombreCliente: "María Gómez", detalle: "3 VHS y 1 DVD" };

function armar() {
  const filas: Fila[] = [];
  const sistema: { chatId: string; texto: string }[] = [];
  // Respuestas del bot que salieron, con su hora; el reloj avanza con cada mensaje guardado.
  const respuestasDelBot: Date[] = [];
  let reloj = AHORA.getTime();
  const chat = { ultimoEntranteEn: new Date(AHORA.getTime() - HORA) as Date | null };
  let n = 0;
  let mensaje = 100;
  const db: NonNullable<Deps["db"]> = {
    abiertasDelChat: async (w, c) => filas.filter((f) => f.workspaceId === w && f.waChatId === c && ["PENDIENTE", "OTRO_HORARIO"].includes(f.estado)).map((f) => ({ ...f })),
    crear: async (w, c, d) => {
      const f: Fila = { id: `ckcoordinacion${String(++n).padStart(3, "0")}`, workspaceId: w, waChatId: c, pedidoId: d.pedidoId ?? null, puntoId: d.puntoId, tipo: d.tipo, inicio: d.inicio, nombreCliente: d.nombreCliente, detalle: d.detalle, estado: "PENDIENTE", telegramMessageId: null, contestoNombre: null };
      filas.push(f);
      return { ...f };
    },
    porId: async (w, id) => {
      const f = filas.find((x) => x.id === id && x.workspaceId === w);
      return f ? { ...f } : null;
    },
    porMensaje: async (w, puntoId, messageId) => {
      const f = filas.find((x) => x.workspaceId === w && x.puntoId === puntoId && x.telegramMessageId === messageId && x.estado === "OTRO_HORARIO");
      return f ? { ...f } : null;
    },
    pasar: async (id, desde, datos) => {
      const f = filas.find((x) => x.id === id && x.estado === desde);
      if (!f) return false;
      Object.assign(f, datos);
      return true;
    },
    ponerMensaje: async (id, messageId) => {
      const f = filas.find((x) => x.id === id);
      if (f) f.telegramMessageId = messageId;
    },
    chat: async () => ({ ...chat }),
    anotar: async (_w, chatId, texto) => {
      sistema.push({ chatId, texto });
      return new Date(++reloj);
    },
    respondioDespues: async (_w, _c, desde) => respuestasDelBot.some((d) => d.getTime() > desde.getTime()),
  };
  const mandar = vi.fn(async (_t: string, _c: string, _h: string, _k: unknown, _r?: string) => String(++mensaje));
  const editar = vi.fn(async (_t: string, _c: string, _m: string, _h: string, _k: unknown) => undefined);
  const contestar = vi.fn(async (_t: string, _id: string, _texto: string) => undefined);
  const enviarAlCliente = vi.fn(async (_w: string, _c: string, _texto: string, _nota?: string) => "enviado" as const);
  // Por omisión el bot contesta de verdad: deja una respuesta posterior a la propuesta.
  const turnoDelBot = vi.fn(async (_c: string) => {
    respuestasDelBot.push(new Date(++reloj));
    return "respondio" as "respondio" | "derivo" | "nada";
  });
  const deps: Deps = {
    db, api: { mandar, editar, contestar }, punto: async () => PUNTO, puntoDelChat: async (_w, c) => (c === GRUPO ? PUNTO : null),
    token: async () => "tok", ahora: () => AHORA, enviarAlCliente, turnoDelBot,
  };
  return { filas, sistema, chat, mandar, editar, contestar, enviarAlCliente, turnoDelBot, deps };
}

const boton = (data: string, extra: Record<string, unknown> = {}) =>
  ({ tipo: "BOTON", callbackId: "cb1", chatId: GRUPO, deId: "777", messageId: "101", data, nombre: "Eve", ...extra }) as Parameters<typeof atenderBotonPunto>[1];

let t: ReturnType<typeof armar>;
beforeEach(() => {
  t = armar();
});

describe("pedirCoordinacion", () => {
  it("guarda la coordinación y manda la tarjeta al grupo con los tres botones", async () => {
    expect(await pedirCoordinacion("w1", "chat1", DATOS, t.deps)).toEqual({ ok: true });
    expect(t.filas).toHaveLength(1);
    expect(t.filas[0]).toMatchObject({ estado: "PENDIENTE", telegramMessageId: "101", waChatId: "chat1" });
    const [, chatId, html, teclado] = t.mandar.mock.calls[0];
    expect(chatId).toBe(GRUPO);
    expect(html).toBe("📼 Entrega en Lavalle 525\nMaría Gómez · 3 VHS y 1 DVD\nQuiere ir el jueves 10/12 a las 17 h");
    expect(JSON.stringify(teclado)).toContain(`pr:si:${t.filas[0].id}`);
  });

  it("un domingo: FUERA_DE_HORARIO con el lunes a las 8 y no manda nada a Telegram (RF 1)", async () => {
    expect(await pedirCoordinacion("w1", "chat1", { ...DATOS, inicio: DOMINGO_10 }, t.deps)).toEqual({ ok: false, motivo: "FUERA_DE_HORARIO", sugerido: LUNES_8 });
    expect(t.mandar).not.toHaveBeenCalled();
    expect(t.filas).toHaveLength(0);
  });

  it("un horario que ya pasó también está fuera de horario", async () => {
    const r = await pedirCoordinacion("w1", "chat1", { ...DATOS, inicio: new Date(AHORA.getTime() - HORA) }, t.deps);
    expect(r).toMatchObject({ ok: false, motivo: "FUERA_DE_HORARIO" });
  });

  it("la segunda del mismo chat cancela la primera y edita su mensaje (RF 4)", async () => {
    await pedirCoordinacion("w1", "chat1", DATOS, t.deps);
    await pedirCoordinacion("w1", "chat1", { ...DATOS, inicio: new Date(JUEVES_17.getTime() + HORA) }, t.deps);
    expect(t.filas.map((f) => f.estado)).toEqual(["CANCELADA", "PENDIENTE"]);
    const [, chatId, messageId, html, teclado] = t.editar.mock.calls[0];
    expect([chatId, messageId, teclado]).toEqual([GRUPO, "101", null]);
    expect(html).toContain("Reemplazada");
  });

  it("sin grupo vinculado o sin bot: SIN_GRUPO, sin guardar nada", async () => {
    expect(await pedirCoordinacion("w1", "chat1", DATOS, { ...t.deps, punto: async () => ({ ...PUNTO, telegramChatId: null }) })).toEqual({ ok: false, motivo: "SIN_GRUPO" });
    expect(await pedirCoordinacion("w1", "chat1", DATOS, { ...t.deps, token: async () => null })).toEqual({ ok: false, motivo: "SIN_GRUPO" });
    expect(t.filas).toHaveLength(0);
  });

  it("si Telegram no la recibe: ERROR y la coordinación no queda pendiente", async () => {
    t.mandar.mockResolvedValueOnce(null as unknown as string);
    expect(await pedirCoordinacion("w1", "chat1", DATOS, t.deps)).toEqual({ ok: false, motivo: "ERROR" });
    expect(t.filas[0].estado).toBe("CANCELADA");
  });
});

describe("atenderBotonPunto", () => {
  async function conCoordinacion() {
    await pedirCoordinacion("w1", "chat1", DATOS, t.deps);
    return t.filas[0].id;
  }

  it("«Sí, puede»: CONFIRMADA con el nombre de Telegram, el cliente recibe la confirmación y la tarjeta queda confirmada", async () => {
    const id = await conCoordinacion();
    await atenderBotonPunto(CONEXION, boton(`pr:si:${id}`), t.deps);
    expect(t.filas[0]).toMatchObject({ estado: "CONFIRMADA", contestoNombre: "Eve", contestoEn: AHORA });
    expect(t.enviarAlCliente).toHaveBeenCalledWith("w1", "chat1", "¡Listo! Te esperamos el jueves 10/12 a las 17 h en Lavalle 525, Rosario.", "Confirmado por Eve desde el grupo de Lavalle 525");
    const [, chatId, messageId, html, teclado] = t.editar.mock.calls.at(-1)!;
    expect([chatId, messageId, teclado]).toEqual([GRUPO, "101", null]);
    expect(html).toContain("✅ Confirmado por Eve");
    expect(t.contestar).toHaveBeenCalled();
  });

  it("dos toques sobre la misma coordinación: sólo el primero cuenta; el segundo contesta «Ya lo contestó Eve» (RF 2)", async () => {
    const id = await conCoordinacion();
    await atenderBotonPunto(CONEXION, boton(`pr:si:${id}`), t.deps);
    await atenderBotonPunto(CONEXION, boton(`pr:no:${id}`, { nombre: "Daniel", callbackId: "cb2" }), t.deps);
    expect(t.filas[0]).toMatchObject({ estado: "CONFIRMADA", contestoNombre: "Eve" });
    expect(t.enviarAlCliente).toHaveBeenCalledTimes(1);
    expect(t.contestar).toHaveBeenLastCalledWith("tok", "cb2", "Ya lo contestó Eve");
  });

  it("«Ese día no»: RECHAZADA y el cliente recibe la pregunta por otro día", async () => {
    const id = await conCoordinacion();
    await atenderBotonPunto(CONEXION, boton(`pr:no:${id}`), t.deps);
    expect(t.filas[0].estado).toBe("RECHAZADA");
    expect(t.enviarAlCliente).toHaveBeenCalledWith("w1", "chat1", "Ese día no podemos, ¿qué otro día te queda bien?", "Rechazado por Eve desde el grupo de Lavalle 525");
  });

  it("«Otro horario»: OTRO_HORARIO y en el grupo «¿Qué horario le proponemos?»; la respuesta citándolo va al chat y dispara el bot", async () => {
    const id = await conCoordinacion();
    await atenderBotonPunto(CONEXION, boton(`pr:otro:${id}`), t.deps);
    expect(t.filas[0].estado).toBe("OTRO_HORARIO");
    expect(t.enviarAlCliente).not.toHaveBeenCalled();
    const [, chatId, html, , citar] = t.mandar.mock.calls.at(-1)!;
    expect([chatId, citar]).toEqual([GRUPO, "101"]);
    expect(html).toContain("¿Qué horario le proponemos?");
    const pregunta = t.filas[0].telegramMessageId!;

    const respuesta = { tipo: "RESPUESTA", chatId: GRUPO, chatPrivado: false, deId: "777", messageId: "300", respondeA: pregunta, texto: "el viernes a las 18" } as const;
    expect(await atenderRespuestaPunto(CONEXION, respuesta, t.deps)).toBe(true);
    expect(t.sistema).toEqual([{ chatId: "chat1", texto: "[el punto propone: el viernes a las 18]" }]);
    expect(t.turnoDelBot).toHaveBeenCalledWith("chat1");
    expect(t.mandar.mock.calls.at(-1)!.slice(1, 3)).toEqual([GRUPO, "✅ Se lo pasé al cliente."]);
  });

  it("si el turno no dejó una respuesta posterior a la propuesta, el grupo se entera aunque el bot diga «respondio»", async () => {
    const id = await conCoordinacion();
    await atenderBotonPunto(CONEXION, boton(`pr:otro:${id}`), t.deps);
    const respuesta = { tipo: "RESPUESTA", chatId: GRUPO, chatPrivado: false, deId: "777", messageId: "300", respondeA: t.filas[0].telegramMessageId!, texto: "viernes 18" } as const;
    // Contestó otra cosa (por ejemplo, un mensaje anterior del cliente) sin dejar nada después de la propuesta.
    t.turnoDelBot.mockResolvedValueOnce("respondio");
    await atenderRespuestaPunto(CONEXION, respuesta, t.deps);
    expect(t.mandar.mock.calls.at(-1)![2]).toBe("El bot no pudo pasarle la propuesta: hay que escribirle a mano desde la Bandeja.");
    t.turnoDelBot.mockResolvedValueOnce("nada");
    await atenderRespuestaPunto(CONEXION, respuesta, t.deps);
    expect(t.mandar.mock.calls.at(-1)![2]).toBe("El bot no pudo pasarle la propuesta: hay que escribirle a mano desde la Bandeja.");
  });

  it("una respuesta que no cita una pregunta de un punto devuelve false (sigue la Bandeja)", async () => {
    await conCoordinacion();
    expect(await atenderRespuestaPunto(CONEXION, { tipo: "RESPUESTA", chatId: "555", chatPrivado: true, deId: "555", messageId: "1", respondeA: "101", texto: "hola" }, t.deps)).toBe(false);
    expect(await atenderRespuestaPunto(CONEXION, { tipo: "RESPUESTA", chatId: GRUPO, chatPrivado: false, deId: "777", messageId: "1", respondeA: "999", texto: "hola" }, t.deps)).toBe(false);
    expect(t.sistema).toHaveLength(0);
  });

  it("si el cliente escribió hace más de 24 h no se le manda WhatsApp: el grupo recibe el aviso y el estado cambia igual (RF 3)", async () => {
    const id = await conCoordinacion();
    t.chat.ultimoEntranteEn = new Date(AHORA.getTime() - 25 * HORA);
    await atenderBotonPunto(CONEXION, boton(`pr:si:${id}`), t.deps);
    expect(t.enviarAlCliente).not.toHaveBeenCalled();
    expect(t.filas[0].estado).toBe("CONFIRMADA");
    expect(t.mandar.mock.calls.at(-1)![2]).toBe("Pasaron más de 24 h: hay que escribirle a mano desde la Bandeja.");
  });

  it("un botón «pr:» desde otro chat (por ejemplo el privado de Daniel) se ignora (RF 5)", async () => {
    const id = await conCoordinacion();
    await atenderBotonPunto(CONEXION, boton(`pr:si:${id}`, { chatId: "555", deId: "555" }), t.deps);
    expect(t.filas[0].estado).toBe("PENDIENTE");
    expect(t.enviarAlCliente).not.toHaveBeenCalled();
    expect(t.editar).not.toHaveBeenCalled();
  });

  it("nunca lanza ni deja chats, nombres o textos en el registro", async () => {
    const id = await conCoordinacion();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const roto = { ...t.deps, db: { ...t.deps.db!, pasar: async () => { throw Object.assign(new Error(`chat ${GRUPO} María`), { code: "P1001" }); } } };
    await expect(atenderBotonPunto(CONEXION, boton(`pr:si:${id}`), roto)).resolves.toBeUndefined();
    const registrado = JSON.stringify([...error.mock.calls, ...aviso.mock.calls]);
    expect(registrado).not.toContain(GRUPO);
    expect(registrado).not.toContain("María");
    expect(registrado).toContain("P1001");
    error.mockRestore();
    aviso.mockRestore();
  });
});
