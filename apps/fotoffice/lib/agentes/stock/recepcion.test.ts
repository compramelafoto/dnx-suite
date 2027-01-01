import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { renglonesParaRecordar, seguirPedidos } = await import("./recepcion");
const R = await import("./resolver");
const { TEXTOS_COMPRA } = await import("./mensaje");
const { escribirCanal, CLAVE_CANAL_AGENTES } = await import("../canal-reglas");

const WS = "ws-1";
const SABI = 20;
const CAMI = 21;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const ar = (s: string) => new Date(`${s}-03:00`);
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const SABI_QUIEN = { userId: SABI, esAdmin: false };
const CAMI_QUIEN = { userId: CAMI, esAdmin: false };
const DANIEL_QUIEN = { userId: 2, esAdmin: true };

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 70 + llamadas.length } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}
let api = botApi();
const deps = () => ({ telegram: { fetch: api.f } });
const mensajesA = (chat: string) => api.llamadas.filter((l) => l.metodo === "sendMessage" && l.cuerpo.chat_id === chat);

const base = { productId: "p1", recordadoEn: null, avisoDanielEn: null, demoraDias: 3, productoActivo: true };
const PEDIDO_4_1 = ar("2027-01-04T11:00:00");

describe("renglonesParaRecordar (pura)", () => {
  it("un pedido del 4/1 con demora 3: el 9/1 RECORDAR y el 14/1 AVISAR_DANIEL", () => {
    const r = { ...base, renglonId: "r1", pedidoEn: PEDIDO_4_1 };
    expect(renglonesParaRecordar([r], [], ar("2027-01-08T20:00:00"))).toEqual([]);
    expect(renglonesParaRecordar([r], [], ar("2027-01-09T08:30:00"))).toEqual([{ renglonId: "r1", tipo: "RECORDAR" }]);
    const recordado = { ...r, recordadoEn: ar("2027-01-09T08:30:00") };
    expect(renglonesParaRecordar([recordado], [], ar("2027-01-13T20:00:00"))).toEqual([]);
    expect(renglonesParaRecordar([recordado], [], ar("2027-01-14T09:00:00"))).toEqual([{ renglonId: "r1", tipo: "AVISAR_DANIEL" }]);
    // Ya avisado: no se repite.
    expect(renglonesParaRecordar([{ ...recordado, avisoDanielEn: ar("2027-01-14T09:00:00") }], [], ar("2027-01-20T09:00:00"))).toEqual([]);
  });

  it("con una ENTRADA el 7/1, CERRAR (queda RECIBIDO)", () => {
    const r = { ...base, renglonId: "r1", pedidoEn: PEDIDO_4_1 };
    const entrada = ar("2027-01-07T15:00:00");
    expect(renglonesParaRecordar([r], [{ productId: "p1", fecha: entrada }], ar("2027-01-09T09:00:00"))).toEqual([
      { renglonId: "r1", tipo: "CERRAR", queda: "RECIBIDO", recibidoEn: entrada },
    ]);
  });

  it("una ENTRADA anterior al pedido o de otro producto no cierra", () => {
    const r = { ...base, renglonId: "r1", pedidoEn: PEDIDO_4_1 };
    const recepciones = [
      { productId: "p1", fecha: ar("2027-01-03T10:00:00") },
      { productId: "p2", fecha: ar("2027-01-06T10:00:00") },
    ];
    expect(renglonesParaRecordar([r], recepciones, ar("2027-01-09T09:00:00"))).toEqual([{ renglonId: "r1", tipo: "RECORDAR" }]);
  });

  it("con el producto dado de baja (o borrado), CERRAR sin errores (queda SACADO)", () => {
    const r = { ...base, renglonId: "r1", pedidoEn: PEDIDO_4_1, productoActivo: false };
    expect(renglonesParaRecordar([r], [], ar("2027-01-05T09:00:00"))).toEqual([{ renglonId: "r1", tipo: "CERRAR", queda: "SACADO" }]);
    // Aunque no tenga fecha de pedido.
    expect(renglonesParaRecordar([{ ...r, pedidoEn: null }], [], ar("2027-01-05T09:00:00"))).toEqual([{ renglonId: "r1", tipo: "CERRAR", queda: "SACADO" }]);
  });

  it("justo a los demora + 2 días (calendario argentino) ya es RECORDAR, aunque sea temprano", () => {
    // Pedido el 4/1 a las 23:30 de Argentina (ya 5/1 en UTC): cuenta desde el 4/1.
    const r = { ...base, renglonId: "r1", pedidoEn: ar("2027-01-04T23:30:00") };
    expect(renglonesParaRecordar([r], [], ar("2027-01-09T00:10:00"))).toEqual([{ renglonId: "r1", tipo: "RECORDAR" }]);
    expect(renglonesParaRecordar([r], [], ar("2027-01-08T23:59:00"))).toEqual([]);
  });

  it("sin demora cargada se esperan 3 días (+2)", () => {
    const r = { ...base, renglonId: "r1", pedidoEn: PEDIDO_4_1, demoraDias: null };
    expect(renglonesParaRecordar([r], [], ar("2027-01-08T12:00:00"))).toEqual([]);
    expect(renglonesParaRecordar([r], [], ar("2027-01-09T12:00:00"))).toEqual([{ renglonId: "r1", tipo: "RECORDAR" }]);
    expect(renglonesParaRecordar([{ ...r, demoraDias: 10 }], [], ar("2027-01-15T12:00:00"))).toEqual([]);
    expect(renglonesParaRecordar([{ ...r, demoraDias: 10 }], [], ar("2027-01-16T12:00:00"))).toEqual([{ renglonId: "r1", tipo: "RECORDAR" }]);
  });

  it("una sola acción por renglón: CERRAR gana aunque también tocaría avisar", () => {
    const r = { ...base, renglonId: "r1", pedidoEn: PEDIDO_4_1, recordadoEn: ar("2027-01-09T09:00:00") };
    const acciones = renglonesParaRecordar([r], [{ productId: "p1", fecha: ar("2027-01-13T09:00:00") }], ar("2027-01-14T09:00:00"));
    expect(acciones).toHaveLength(1);
    expect(acciones[0]!.tipo).toBe("CERRAR");
  });
});

function producto(id: string, name: string, extra: Record<string, unknown> = {}) {
  B.agregar("product", { id, workspaceId: WS, name, stockQty: 0, costArs: null, isActive: true, tracksStock: true, preferredProveedorId: null, kind: "INSUMO", ...extra });
}
function propuesta(estado = "APROBADA", id = "pc1", workspaceId = WS) {
  B.agregar("fotofficePropuestaCompra", {
    id, workspaceId, semana: dia("2027-01-04"), estado, urgente: false, resumen: "Faltan sobres.", notaDaniel: null, sinConteo: false,
    venceEn: ar("2027-01-06T10:00:00"), creadaEn: ar("2027-01-04T10:00:00"), resueltaEn: null, resueltaPor: null,
  });
}
function renglon(id: string, productId: string, extra: Record<string, unknown> = {}) {
  B.agregar("fotofficePropuestaCompraRenglon", { id, propuestaId: "pc1", productId, cantidad: 10, porque: "Se terminó.", ...extra });
}
const renglonDe = (id: string) => B.datos.fotofficePropuestaCompraRenglon.find((r) => r.id === id)!;

beforeEach(() => {
  B.vaciar();
  api = botApi();
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
  for (const u of [SABI, CAMI]) {
    B.agregar("workspaceMembership", { id: `m${u}`, workspaceId: WS, userId: u });
    B.agregar("user", { id: u, name: `Persona ${u}`, email: `u${u}@ejemplo.com` });
  }
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
  producto("sobres", "Sobres 19x24");
  producto("ribbon", "Ribbon <mate>");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("marcarPedido y marcarNoSePide", () => {
  const AHORA = ar("2027-01-04T11:00:00");

  it("Sabi marca «Pedido» un renglón de la compra aprobada: PEDIDO con la fecha; el segundo toque lo dice", async () => {
    propuesta("APROBADA");
    renglon("r1", "sobres");
    expect(await R.marcarPedido(WS, "r1", SABI_QUIEN, { ahora: () => AHORA })).toEqual({ ok: true, texto: TEXTOS_COMPRA.pedidoMarcado });
    expect(renglonDe("r1")).toMatchObject({ estado: "PEDIDO", pedidoEn: AHORA });
    expect(await R.marcarPedido(WS, "r1", SABI_QUIEN, { ahora: () => ar("2027-01-05T09:00:00") })).toEqual({ ok: false, texto: "Ya estaba marcado como pedido." });
    expect(renglonDe("r1").pedidoEn).toEqual(AHORA);
    // Bloqueó la propuesta (FOR UPDATE) con su espacio.
    expect(B.sql.some((s) => s.texto.includes("FOR UPDATE") && s.valores.includes("pc1") && s.valores.includes(WS))).toBe(true);
  });

  it("«No se pide» lo saca; después ya no se puede marcar pedido", async () => {
    propuesta("APROBADA");
    renglon("r1", "sobres");
    expect(await R.marcarNoSePide(WS, "r1", SABI_QUIEN)).toEqual({ ok: true, texto: TEXTOS_COMPRA.noSePide });
    expect(renglonDe("r1").estado).toBe("SACADO");
    expect((await R.marcarPedido(WS, "r1", SABI_QUIEN)).texto).toBe(TEXTOS_COMPRA.yaNoSePedia);
    expect(renglonDe("r1").estado).toBe("SACADO");
  });

  it("sólo con la compra aprobada", async () => {
    for (const estado of ["PENDIENTE_SABI", "PENDIENTE_DANIEL", "DESCARTADA"]) {
      B.datos.fotofficePropuestaCompra.length = 0;
      B.datos.fotofficePropuestaCompraRenglon.length = 0;
      propuesta(estado);
      renglon("r1", "sobres");
      expect(await R.marcarPedido(WS, "r1", SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noAprobada });
      expect(renglonDe("r1").estado).toBe("PROPUESTO");
    }
  });

  it("puede Daniel (dueño o administrador); otra persona del equipo no", async () => {
    propuesta("APROBADA");
    renglon("r1", "sobres");
    renglon("r2", "ribbon");
    expect(await R.marcarPedido(WS, "r1", CAMI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noEsTuya });
    expect(renglonDe("r1").estado).toBe("PROPUESTO");
    expect((await R.marcarPedido(WS, "r2", DANIEL_QUIEN)).ok).toBe(true);
  });

  it("un renglón de otro espacio no existe", async () => {
    propuesta("APROBADA");
    renglon("r1", "sobres");
    expect(await R.marcarPedido("otro", "r1", DANIEL_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noExiste });
    expect(renglonDe("r1").estado).toBe("PROPUESTO");
  });

  it("si la descartaron mientras tanto (ya con el candado), no se marca", async () => {
    propuesta("APROBADA");
    renglon("r1", "sobres");
    B.ganchos.alEjecutarSql = () => {
      B.datos.fotofficePropuestaCompra[0]!.estado = "DESCARTADA";
    };
    expect(await R.marcarPedido(WS, "r1", SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noAprobada });
    expect(renglonDe("r1").estado).toBe("PROPUESTO");
  });
});

describe("seguirPedidos", () => {
  beforeEach(() => {
    propuesta("APROBADA");
    B.agregar("fotofficeInsumo", { id: "i1", workspaceId: WS, productId: "sobres", unidad: "sobres", demoraDias: 3 });
    renglon("r1", "sobres", { estado: "PEDIDO", pedidoEn: PEDIDO_4_1 });
  });

  it("el 9/1 le deja a Sabi «Preguntar si llegó» en «Mi día» una sola vez, y el 14/1 avisa a Daniel una sola vez", async () => {
    const el9 = ar("2027-01-09T10:00:00");
    expect(await seguirPedidos(WS, el9, deps())).toEqual({ recordados: 1, avisados: 0, cerrados: 0 });
    expect(B.datos.fotofficeTask).toHaveLength(1);
    expect(B.datos.fotofficeTask[0]).toMatchObject({
      workspaceId: WS,
      title: "Preguntar si llegó: Sobres 19x24 (pedido el 04/01)",
      assigneeUserId: SABI,
      origenKey: "stock-recordar:r1",
      doneAt: null,
    });
    expect(renglonDe("r1").recordadoEn).toEqual(el9);
    // Otra corrida el mismo día: nada nuevo.
    expect(await seguirPedidos(WS, ar("2027-01-09T10:15:00"), deps())).toEqual({ recordados: 0, avisados: 0, cerrados: 0 });
    expect(B.datos.fotofficeTask).toHaveLength(1);
    expect(api.llamadas).toHaveLength(0);

    expect(await seguirPedidos(WS, ar("2027-01-14T10:00:00"), deps())).toEqual({ recordados: 0, avisados: 1, cerrados: 0 });
    expect(mensajesA("555")).toHaveLength(1);
    expect(mensajesA("555")[0]!.cuerpo.text).toBe("Sobres 19x24 se pidió el 04/01 y todavía no llegó.");
    expect(renglonDe("r1").avisoDanielEn).toEqual(ar("2027-01-14T10:00:00"));
    await seguirPedidos(WS, ar("2027-01-15T10:00:00"), deps());
    expect(mensajesA("555")).toHaveLength(1);
  });

  it("con una ENTRADA posterior al pedido lo cierra RECIBIDO y la tarea abierta queda hecha", async () => {
    await seguirPedidos(WS, ar("2027-01-09T10:00:00"), deps());
    B.agregar("stockMovement", { id: "m1", workspaceId: WS, productId: "sobres", qty: 200, reason: "ENTRADA", createdAt: ar("2027-01-10T12:00:00") });
    expect(await seguirPedidos(WS, ar("2027-01-10T13:00:00"), deps())).toEqual({ recordados: 0, avisados: 0, cerrados: 1 });
    expect(renglonDe("r1")).toMatchObject({ estado: "RECIBIDO", recibidoEn: ar("2027-01-10T12:00:00") });
    expect(B.datos.fotofficeTask[0]!.doneAt).toEqual(ar("2027-01-10T13:00:00"));
  });

  it("lo que llegó por el conteo (ya RECIBIDO) también cierra su tarea", async () => {
    await seguirPedidos(WS, ar("2027-01-09T10:00:00"), deps());
    renglonDe("r1").estado = "RECIBIDO";
    await seguirPedidos(WS, ar("2027-01-10T10:00:00"), deps());
    expect(B.datos.fotofficeTask[0]!.doneAt).toEqual(ar("2027-01-10T10:00:00"));
  });

  it("con el producto dado de baja lo cierra SACADO sin errores ni avisos", async () => {
    B.datos.product.find((p) => p.id === "sobres")!.isActive = false;
    expect(await seguirPedidos(WS, ar("2027-01-20T10:00:00"), deps())).toEqual({ recordados: 0, avisados: 0, cerrados: 1 });
    expect(renglonDe("r1").estado).toBe("SACADO");
    expect(B.datos.fotofficeTask).toHaveLength(0);
    expect(api.llamadas).toHaveLength(0);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("fuera del horario de avisos no hace nada", async () => {
    expect(await seguirPedidos(WS, ar("2027-01-09T22:00:00"), deps())).toEqual({ recordados: 0, avisados: 0, cerrados: 0 });
    expect(renglonDe("r1").recordadoEn).toBeNull();
  });

  it("sin responsable de Stock no deja la tarea ni marca el recordatorio", async () => {
    B.datos.fotofficeAgenteResponsable.length = 0;
    expect((await seguirPedidos(WS, ar("2027-01-09T10:00:00"), deps())).recordados).toBe(0);
    expect(renglonDe("r1").recordadoEn).toBeNull();
    expect(B.datos.fotofficeTask).toHaveLength(0);
  });

  it("si Telegram falla, el aviso queda marcado y no rompe", async () => {
    renglonDe("r1").recordadoEn = ar("2027-01-09T10:00:00");
    api.f = (async () => new Response(JSON.stringify({ ok: false, error_code: 500 }), { status: 500 })) as typeof fetch;
    expect((await seguirPedidos(WS, ar("2027-01-14T10:00:00"), deps())).avisados).toBe(1);
    expect(renglonDe("r1").avisoDanielEn).toEqual(ar("2027-01-14T10:00:00"));
  });

  it("si crear la tarea falla, no queda marcado el recordatorio (se reintenta) y sigue con los demás", async () => {
    renglon("r2", "ribbon", { estado: "PEDIDO", pedidoEn: PEDIDO_4_1 });
    const crear = B.tablas.fotofficeTask.create;
    let primera = true;
    B.tablas.fotofficeTask.create = async (a: never) => {
      if (primera) {
        primera = false;
        throw new Error("base caída");
      }
      return crear(a);
    };
    const r = await seguirPedidos(WS, ar("2027-01-09T10:00:00"), deps());
    expect(r.recordados).toBe(1);
    const marcados = B.datos.fotofficePropuestaCompraRenglon.filter((x) => x.recordadoEn !== null);
    expect(marcados).toHaveLength(1);
    expect(B.datos.fotofficeTask).toHaveLength(1);
    expect(console.error).toHaveBeenCalled();
  });

  it("no toca lo pedido de otro espacio", async () => {
    B.agregar("fotofficePropuestaCompra", {
      id: "pc2", workspaceId: "otro", semana: dia("2027-01-04"), estado: "APROBADA", urgente: false, resumen: "", notaDaniel: null, sinConteo: false,
      venceEn: ar("2027-01-06T10:00:00"), creadaEn: ar("2027-01-04T10:00:00"), resueltaEn: null, resueltaPor: null,
    });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "rx", propuestaId: "pc2", productId: "sobres", cantidad: 1, porque: "", estado: "PEDIDO", pedidoEn: PEDIDO_4_1 });
    await seguirPedidos(WS, ar("2027-01-09T10:00:00"), deps());
    expect(renglonDe("rx").recordadoEn).toBeNull();
  });
});
