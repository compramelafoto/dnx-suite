import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

/**
 * La recepción de verdad abre sus propias transacciones sobre tablas que la base en memoria no
 * tiene: acá se la reemplaza por una que hace lo mismo con el stock (una ENTRADA por línea).
 */
const R = vi.hoisted(() => ({
  recepciones: new Map<string, { proveedorId: string | null; comprobante: string | null; lineas: { productId: string; cantidad: number }[]; estado: string }>(),
  fallarConfirmar: false,
  /** Confirma (mueve stock) y después lanza, como si se cortara la conexión al volver. */
  lanzarDespuesDeConfirmar: false,
  crearLanza: false,
  /** Falla sólo la recepción de este proveedor. */
  fallarProveedor: null as string | null,
  n: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { sql: (strings: readonly string[], ...values: unknown[]) => ({ strings, values }) } }));
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));
vi.mock("../../stock/recepcion-servidor", () => ({
  crearBorrador: async () => {
    if (R.crearLanza) throw new Error("se cortó la base");
    const id = `rec-${++R.n}`;
    R.recepciones.set(id, { proveedorId: null, comprobante: null, lineas: [], estado: "BORRADOR" });
    return { id, numero: R.n };
  },
  guardarEncabezado: async (_ws: string, id: string, d: { proveedorId: string | null; comprobante: string | null }) => {
    Object.assign(R.recepciones.get(id)!, { proveedorId: d.proveedorId, comprobante: d.comprobante });
    return { ok: true };
  },
  guardarLinea: async (_ws: string, id: string, l: { productId: string; cantidad: number }) => {
    R.recepciones.get(id)!.lineas.push({ productId: l.productId, cantidad: l.cantidad });
    return { ok: true };
  },
  confirmar: async (ws: string, id: string) => {
    if (R.fallarConfirmar || (R.fallarProveedor && R.recepciones.get(id)!.proveedorId === R.fallarProveedor)) return { ok: false, error: "Hay productos que ya no existen o están dados de baja: revisá las líneas." };
    const r = R.recepciones.get(id)!;
    for (const l of r.lineas) {
      B.agregar("stockMovement", { workspaceId: ws, productId: l.productId, qty: l.cantidad, reason: "ENTRADA", sourceModule: "stock-recepcion", sourceRef: id, createdAt: new Date() });
      const p = B.datos.product.find((x) => x.id === l.productId)!;
      p.stockQty = (p.stockQty as number) + l.cantidad;
    }
    r.estado = "CONFIRMADA";
    if (R.lanzarDespuesDeConfirmar) throw new Error("se cortó al volver");
    return { ok: true, movimientos: r.lineas.length };
  },
  leerRecepcion: async (_ws: string, id: string) => {
    const r = R.recepciones.get(id);
    return r ? { id, estado: r.estado } : null;
  },
  descartar: async (_ws: string, id: string) => {
    R.recepciones.get(id)!.estado = "DESCARTADA";
    return { ok: true };
  },
}));

const S = await import("./conteo-servidor");
const { escribirCanal, CLAVE_CANAL_AGENTES } = await import("../canal-reglas");

const WS = "ws-1";
const SABI = 20;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const ar = (s: string) => new Date(`${s}-03:00`);
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const LUNES = ar("2027-01-04T09:00:00");
const SEMANA = dia("2027-01-04");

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
const mensajes = (chat: string) => api.llamadas.filter((l) => l.metodo === "sendMessage" && l.cuerpo.chat_id === chat);

function producto(id: string, name: string, stockQty: number, extra: Record<string, unknown> = {}) {
  B.agregar("product", { id, workspaceId: WS, name, stockQty, isActive: true, tracksStock: true, kind: "INSUMO", ...extra });
}

function movimiento(productId: string, qty: number, reason: string, cuando: Date, extra: Record<string, unknown> = {}) {
  B.agregar("stockMovement", { workspaceId: WS, productId, qty, reason, sourceModule: null, sourceRef: null, createdAt: cuando, ...extra });
}

/** Un conteo de esta semana ya armado, con sus renglones. */
function conteo(renglones: { id: string; productId: string; sistema: number }[], extra: Record<string, unknown> = {}) {
  B.agregar("fotofficeConteoStock", { id: "c1", workspaceId: WS, semana: SEMANA, ...extra });
  renglones.forEach((r, orden) => B.agregar("fotofficeConteoStockRenglon", { ...r, conteoId: "c1", orden }));
}

/** Una compra marcada «Pedido» y sin recibir. */
function compraPedida(id: string, productId: string, cantidad: number, proveedorId = "prov1") {
  if (!B.datos.fotofficePropuestaCompra.some((p) => p.id === "pc1")) {
    B.agregar("fotofficePropuestaCompra", { id: "pc1", workspaceId: WS, semana: dia("2026-12-28"), estado: "APROBADA", urgente: false, resumen: "", venceEn: LUNES });
  }
  B.agregar("fotofficePropuestaCompraRenglon", { id, propuestaId: "pc1", productId, cantidad, proveedorId, estado: "PEDIDO", pedidoEn: ar("2026-12-29T10:00:00") });
}

const ajustes = () => B.datos.stockMovement.filter((m) => m.reason === "AJUSTE");
const stock = (id: string) => B.datos.product.find((p) => p.id === id)!.stockQty;

beforeEach(() => {
  B.vaciar();
  api = botApi();
  R.recepciones.clear();
  R.fallarConfirmar = false;
  R.fallarProveedor = null;
  R.lanzarDespuesDeConfirmar = false;
  R.crearLanza = false;
  R.n = 0;
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fotoffice.test");
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
  B.agregar("workspaceMembership", { id: "m20", workspaceId: WS, userId: SABI });
  B.agregar("user", { id: SABI, name: "Sabina Gómez", email: "sabi@ejemplo.com" });
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "901" });
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
  producto("kodak", "Kit Kodak 305 6R", 450);
  producto("sobres", "Sobres 19x24", 340);
  B.agregar("fotofficeInsumo", { workspaceId: WS, productId: "kodak", unidad: "copias", unidadCompra: "Kit 305 6R", unidadesPorCompra: 640 });
  B.agregar("fotofficeInsumo", { workspaceId: WS, productId: "sobres", unidad: "sobres", unidadCompra: "Paquete de 100", unidadesPorCompra: 100 });
  // El conteo de la semana pasada, hecho el lunes 28/12.
  B.agregar("fotofficeConteoStock", { id: "c0", workspaceId: WS, semana: dia("2026-12-28"), estado: "HECHO", hechoEn: ar("2026-12-28T11:00:00") });
});

describe("crearConteoSemanal", () => {
  it("el lunes 4/1/2027 a las 9:00 arma el conteo con lo que dice el sistema, la tarea de Sabi y el aviso por Telegram", async () => {
    const r = await S.crearConteoSemanal(WS, LUNES, deps());
    expect(r).toEqual({ creado: true, conteoId: expect.any(String) });
    const c = B.datos.fotofficeConteoStock.find((x) => x.id === r.conteoId)!;
    expect(c).toMatchObject({ workspaceId: WS, semana: SEMANA, estado: "PENDIENTE" });
    const renglones = B.datos.fotofficeConteoStockRenglon.filter((x) => x.conteoId === r.conteoId);
    expect(renglones.map((x) => [x.productId, x.sistema, x.orden])).toEqual([["kodak", 450, 0], ["sobres", 340, 1]]);
    expect(B.datos.fotofficeTask).toEqual([
      expect.objectContaining({
        workspaceId: WS, title: "Contar stock (unos 2 minutos)", assigneeUserId: SABI, origenKey: "conteo-stock:2027-01-04",
        subjectType: "CONTEO_STOCK", subjectId: r.conteoId, dueAt: new Date(ar("2027-01-05T00:00:00").getTime() - 1),
      }),
    ]);
    const [aviso] = mensajes("901");
    expect(aviso!.cuerpo.text).toContain("Hoy toca contar stock: 2 productos");
    expect(aviso!.cuerpo.reply_markup).toEqual({ inline_keyboard: [[{ text: "Contar ahora", url: `https://fotoffice.test/mi-dia/conteo/${r.conteoId}` }]] });
  });

  it("repetido no crea otro, ni otra tarea, ni otro aviso", async () => {
    const r1 = await S.crearConteoSemanal(WS, LUNES, deps());
    const r2 = await S.crearConteoSemanal(WS, ar("2027-01-04T09:15:00"), deps());
    expect(r2).toEqual({ creado: false, conteoId: r1.conteoId });
    expect(B.datos.fotofficeConteoStock.filter((x) => x.workspaceId === WS && x.id !== "c0")).toHaveLength(1);
    expect(B.datos.fotofficeTask).toHaveLength(1);
    expect(mensajes("901")).toHaveLength(1);
  });

  it("al armar el de esta semana, cierra lo de las anteriores: el pendiente queda VENCIDO y sus tareas dejan de pedirse", async () => {
    B.agregar("fotofficeConteoStock", { id: "c-1", workspaceId: WS, semana: dia("2026-12-21"), estado: "PENDIENTE" });
    B.agregar("fotofficeConteoStock", { id: "c-2", workspaceId: WS, semana: dia("2026-12-14"), estado: "VENCIDO" });
    B.agregar("fotofficeConteoStock", { id: "c-otro", workspaceId: "ws-otro", semana: dia("2026-12-21"), estado: "PENDIENTE" });
    const tarea = (id: string, subjectId: string, workspaceId = WS) =>
      B.agregar("fotofficeTask", { id, workspaceId, subjectType: "CONTEO_STOCK", subjectId, title: "Contar stock (unos 2 minutos)", assigneeUserId: SABI });
    tarea("t-1", "c-1");
    tarea("t-2", "c-2");
    tarea("t-0", "c0");
    tarea("t-otro", "c-otro", "ws-otro");
    const r = await S.crearConteoSemanal(WS, LUNES, deps());
    expect(r.creado).toBe(true);
    const conteo = (id: string) => B.datos.fotofficeConteoStock.find((x) => x.id === id)!;
    expect(conteo("c-1").estado).toBe("VENCIDO");
    expect(conteo("c-2").estado).toBe("VENCIDO");
    expect(conteo("c0").estado).toBe("HECHO");
    expect(conteo("c-otro").estado).toBe("PENDIENTE");
    const t = (id: string) => B.datos.fotofficeTask.find((x) => x.id === id)!;
    expect(t("t-1")).toMatchObject({ doneAt: null, noAplicaAt: LUNES });
    expect(t("t-2")).toMatchObject({ doneAt: null, noAplicaAt: LUNES });
    // La de un conteo hecho que no se tildó queda hecha.
    expect(t("t-0")).toMatchObject({ doneAt: LUNES, noAplicaAt: null });
    expect(t("t-otro")).toMatchObject({ doneAt: null, noAplicaAt: null });
    // La de esta semana queda abierta.
    expect(B.datos.fotofficeTask.find((x) => x.subjectId === r.conteoId)).toMatchObject({ doneAt: null, noAplicaAt: null });
  });

  it("el domingo y el lunes antes de las 8:00 no crea", async () => {
    expect(await S.crearConteoSemanal(WS, ar("2027-01-03T09:00:00"), deps())).toEqual({ creado: false });
    expect(await S.crearConteoSemanal(WS, ar("2027-01-04T07:59:00"), deps())).toEqual({ creado: false });
    expect(B.datos.fotofficeConteoStock).toHaveLength(1);
  });

  it("sin responsable de Stock no crea", async () => {
    B.datos.fotofficeAgenteResponsable = [];
    expect(await S.crearConteoSemanal(WS, LUNES, deps())).toEqual({ creado: false });
  });

  it("suma lo anotado que falta (lo agotado primero) y lo más vendido; nunca lo que no se movió en 60 días sin un faltante", async () => {
    producto("pendrive", "Pendrive 64 GB", 3, { kind: "PRODUCTO" });
    producto("vgo", "Portarretrato VGO modelo 12", 2, { kind: "PRODUCTO" });
    producto("bolsa", "Bolsa 20x30", 50);
    producto("album", "Álbum 20x30", 4, { kind: "PRODUCTO" });
    movimiento("pendrive", -5, "VENTA", ar("2026-12-20T10:00:00"));
    movimiento("album", -1, "VENTA", ar("2026-12-21T10:00:00"));
    // «Queda poco» del álbum, más nuevo; «Se terminó» de la bolsa: va primero.
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "album", motivo: "POCO", origen: "MI_DIA", creadoEn: ar("2027-01-02T10:00:00") });
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "bolsa", motivo: "AGOTADO", origen: "MI_DIA", creadoEn: ar("2026-12-30T10:00:00") });
    // Anotado antes del conteo anterior: no cuenta.
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "vgo", motivo: "AGOTADO", origen: "MI_DIA", creadoEn: ar("2026-12-27T10:00:00") });

    const ids = (await S.productosParaContar(WS, LUNES)).map((p) => p.id);
    expect(ids).toEqual(["kodak", "sobres", "bolsa", "album", "pendrive"]);
  });
});

describe("productosParaContar: ajustes deshechos", () => {
  it("un ajuste que Daniel deshizo no cuenta como lo más movido ni como diferencia anterior", async () => {
    producto("bolsa", "Bolsa 20x30", 50);
    producto("album", "Álbum 20x30", 4, { kind: "PRODUCTO" });
    // En el conteo anterior la bolsa dio -40 y el álbum -2; el de la bolsa se deshizo.
    B.agregar("fotofficeConteoStockRenglon", { id: "r-bolsa", conteoId: "c0", productId: "bolsa", sistema: 90, contado: 50, orden: 0, deshecho: true, movimientoId: "m1" });
    B.agregar("fotofficeConteoStockRenglon", { id: "r-album", conteoId: "c0", productId: "album", sistema: 6, contado: 4, orden: 1 });
    movimiento("bolsa", -40, "AJUSTE", ar("2026-12-28T11:00:00"), { id: "m1", sourceModule: "conteo-stock", sourceRef: "r-bolsa" });
    movimiento("bolsa", 40, "AJUSTE", ar("2026-12-28T12:00:00"), { sourceModule: "conteo-stock-deshacer", sourceRef: "r-bolsa" });
    movimiento("album", -2, "AJUSTE", ar("2026-12-28T11:00:00"), { sourceModule: "conteo-stock", sourceRef: "r-album" });
    const ids = (await S.productosParaContar(WS, LUNES)).map((p) => p.id);
    expect(ids).toEqual(["kodak", "sobres", "album"]);
  });
});

describe("pendientesDeRecibir", () => {
  it("trae sólo las compras pedidas del espacio, con el producto y el proveedor", async () => {
    B.agregar("fotofficeProveedor", { id: "prov1", workspaceId: WS, name: "Kodak Rosario" });
    compraPedida("k1", "kodak", 640);
    B.agregar("fotofficePropuestaCompraRenglon", { id: "s1", propuestaId: "pc1", productId: "sobres", cantidad: 100, estado: "PROPUESTO" });
    B.agregar("fotofficePropuestaCompra", { id: "otra", workspaceId: "ws-2", semana: dia("2026-12-28"), resumen: "", venceEn: LUNES });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "ajena", propuestaId: "otra", productId: "kodak", cantidad: 640, estado: "PEDIDO" });
    expect(await S.pendientesDeRecibir(WS)).toEqual([
      expect.objectContaining({ id: "k1", productId: "kodak", nombre: "Kit Kodak 305 6R", cantidad: 640, proveedorNombre: "Kodak Rosario" }),
    ]);
  });
});

describe("guardarConteo", () => {
  const kodakYSobres = () => conteo([{ id: "rk", productId: "kodak", sistema: 450 }, { id: "rs", productId: "sobres", sistema: 340 }]);

  it("Kodak: 1 rollo + 212 copias contra 450 del sistema es +82, diferencia grande, y le avisa a Daniel con el botón para deshacer", async () => {
    kodakYSobres();
    const r = await S.guardarConteo(WS, "c1", SABI, {
      llegaron: [],
      renglones: [{ renglonId: "rk", detalle: { rollos: 1, copias: 212 } }, { renglonId: "rs", detalle: { paquetes: 3, sueltos: 40 } }],
    }, { ...deps(), ahora: ar("2027-01-04T10:00:00") });
    expect(r).toEqual({ ok: true, diferenciasGrandes: 1 });
    expect(stock("kodak")).toBe(532);
    expect(ajustes()).toEqual([
      expect.objectContaining({ productId: "kodak", qty: 82, reason: "AJUSTE", sourceModule: "conteo-stock", sourceRef: "rk", note: "Conteo semanal", createdByUserId: SABI }),
    ]);
    const rk = B.datos.fotofficeConteoStockRenglon.find((x) => x.id === "rk")!;
    expect(rk).toMatchObject({ contado: 532, sistema: 450, diferenciaGrande: true, detalle: { rollos: 1, copias: 212 }, movimientoId: ajustes()[0]!.id });
    // Los sobres coinciden (3 × 100 + 40): sin ajuste.
    expect(B.datos.fotofficeConteoStockRenglon.find((x) => x.id === "rs")).toMatchObject({ contado: 340, movimientoId: null, diferenciaGrande: false });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")).toMatchObject({ estado: "HECHO", hechoPorUserId: SABI });

    const [aviso] = mensajes("555");
    expect(aviso!.cuerpo.text).toContain("Kit Kodak 305 6R: el sistema decía 450, Sabina contó 532. Sobran 82 copias desde el 28/12.");
    expect(aviso!.cuerpo.reply_markup).toEqual({ inline_keyboard: [[{ text: "Deshacer el ajuste", callback_data: "st:u:rk" }]] });
    expect(B.datos.fotofficeAgenteMensaje).toEqual([expect.objectContaining({ agente: "STOCK", refId: "ajuste:rk", chatId: "555" })]);
  });

  it("llamado dos veces escribe los ajustes una sola vez", async () => {
    kodakYSobres();
    const datos = { llegaron: [], renglones: [{ renglonId: "rk", detalle: { rollos: 0, copias: 212 } }] };
    expect(await S.guardarConteo(WS, "c1", SABI, datos, deps())).toEqual({ ok: true, diferenciasGrandes: 1 });
    expect(await S.guardarConteo(WS, "c1", SABI, datos, deps())).toEqual({ ok: false, error: "Este conteo ya se guardó." });
    expect(ajustes()).toHaveLength(1);
    expect(stock("kodak")).toBe(212);
    expect(mensajes("555")).toHaveLength(1);
  });

  it("dos guardados a la vez: el que pierde el cierre no ajusta", async () => {
    kodakYSobres();
    const datos = { llegaron: [], renglones: [{ renglonId: "rk", detalle: { rollos: 0, copias: 212 } }] };
    const [a, b] = await Promise.all([S.guardarConteo(WS, "c1", SABI, datos, deps()), S.guardarConteo(WS, "c1", SABI, datos, deps())]);
    expect([a, b].filter((x) => x.ok)).toHaveLength(1);
    expect(ajustes()).toHaveLength(1);
  });

  it("lo que llegó entra como ENTRADA antes de comparar y no se ve como diferencia", async () => {
    kodakYSobres();
    compraPedida("k1", "kodak", 640);
    // 450 + el kit de 640 = 1090 = 3 rollos + 130 copias.
    const r = await S.guardarConteo(WS, "c1", SABI, {
      llegaron: [{ renglonCompraId: "k1", cantidad: 640 }],
      renglones: [{ renglonId: "rk", detalle: { rollos: 3, copias: 130 } }],
    }, { ...deps(), ahora: ar("2027-01-04T10:00:00") });
    expect(r).toEqual({ ok: true, diferenciasGrandes: 0 });
    expect(B.datos.stockMovement.map((m) => [m.productId, m.qty, m.reason])).toEqual([["kodak", 640, "ENTRADA"]]);
    expect(stock("kodak")).toBe(1090);
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "k1")).toMatchObject({ estado: "RECIBIDO", recibidoEn: ar("2027-01-04T10:00:00") });
    expect([...R.recepciones.values()]).toEqual([
      expect.objectContaining({ proveedorId: "prov1", comprobante: "Conteo semanal lunes 4/1", estado: "CONFIRMADA", lineas: [{ productId: "kodak", cantidad: 640 }] }),
    ]);
    expect(mensajes("555")).toHaveLength(0);
  });

  it("si la recepción falla, el conteo vuelve a quedar pendiente y no se ajusta nada", async () => {
    kodakYSobres();
    compraPedida("k1", "kodak", 640);
    R.fallarConfirmar = true;
    const r = await S.guardarConteo(WS, "c1", SABI, {
      llegaron: [{ renglonCompraId: "k1", cantidad: 640 }],
      renglones: [{ renglonId: "rk", detalle: { rollos: 0, copias: 212 } }],
    }, deps());
    expect(r).toEqual({ ok: false, error: expect.stringContaining("No se pudo registrar lo que llegó") });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")).toMatchObject({ estado: "PENDIENTE", hechoPorUserId: null, hechoEn: null });
    expect(B.datos.stockMovement).toHaveLength(0);
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "k1")).toMatchObject({ estado: "PEDIDO" });
    expect([...R.recepciones.values()][0]!.estado).toBe("DESCARTADA");
  });

  it("si falla el segundo proveedor: dice qué se registró, eso queda recibido, lo otro vuelve a pedido y al reintentar no se repite", async () => {
    kodakYSobres();
    B.agregar("fotofficeProveedor", { id: "prov1", workspaceId: WS, name: "Kodak Rosario" });
    B.agregar("fotofficeProveedor", { id: "prov2", workspaceId: WS, name: "Papelera Sur" });
    compraPedida("k1", "kodak", 640, "prov1");
    compraPedida("s1", "sobres", 100, "prov2");
    R.fallarProveedor = "prov2";
    const datos = {
      llegaron: [{ renglonCompraId: "k1", cantidad: 640 }, { renglonCompraId: "s1", cantidad: 100 }],
      renglones: [{ renglonId: "rk", detalle: { rollos: 3, copias: 130 } }, { renglonId: "rs", detalle: { paquetes: 4, sueltos: 40 } }],
    };
    const r = await S.guardarConteo(WS, "c1", SABI, datos, deps());
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/^Se registró lo de Kodak Rosario; falló lo de Papelera Sur: /) });
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "k1")!.estado).toBe("RECIBIDO");
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "s1")).toMatchObject({ estado: "PEDIDO", recibidoEn: null });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.estado).toBe("PENDIENTE");
    expect(ajustes()).toHaveLength(0);

    R.fallarProveedor = null;
    expect(await S.guardarConteo(WS, "c1", SABI, datos, deps())).toEqual({ ok: true, diferenciasGrandes: 0 });
    expect(B.datos.stockMovement.map((m) => [m.productId, m.qty, m.reason])).toEqual([["kodak", 640, "ENTRADA"], ["sobres", 100, "ENTRADA"]]);
    expect(ajustes()).toHaveLength(0);
  });

  it("si falla la lectura de los proveedores, el conteo queda como estaba (se lee antes de cerrar)", async () => {
    conteo([{ id: "rk", productId: "kodak", sistema: 450 }], { estado: "VENCIDO" });
    compraPedida("k1", "kodak", 640);
    const original = B.tablas.fotofficeProveedor.findMany;
    B.tablas.fotofficeProveedor.findMany = async () => {
      throw new Error("se cortó la base");
    };
    try {
      await expect(
        S.guardarConteo(WS, "c1", SABI, { llegaron: [{ renglonCompraId: "k1", cantidad: 640 }], renglones: [{ renglonId: "rk", detalle: { copias: 212 } }] }, deps()),
      ).rejects.toThrow("se cortó la base");
    } finally {
      B.tablas.fotofficeProveedor.findMany = original;
    }
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")).toMatchObject({ estado: "VENCIDO", hechoPorUserId: null });
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "k1")!.estado).toBe("PEDIDO");
    expect(B.datos.stockMovement).toHaveLength(0);
  });

  it("cualquier falla después de cerrar reabre el conteo, y si reabrir falla se muestra el error original", async () => {
    kodakYSobres();
    compraPedida("k1", "kodak", 640);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    R.crearLanza = true;
    const datos = { llegaron: [{ renglonCompraId: "k1", cantidad: 640 }], renglones: [{ renglonId: "rk", detalle: { copias: 212 } }] };
    expect(await S.guardarConteo(WS, "c1", SABI, datos, deps())).toEqual({ ok: false, error: "No se pudo guardar el conteo. Probá de nuevo en un rato." });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.estado).toBe("PENDIENTE");
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "k1")!.estado).toBe("PEDIDO");

    // Ahora además falla el reabrir: el mensaje es el mismo y queda registrado.
    const original = B.tablas.fotofficeConteoStock.updateMany;
    B.tablas.fotofficeConteoStock.updateMany = async (a: { where?: Record<string, unknown>; data: Record<string, unknown> }) => {
      if (a.data.estado !== "HECHO") throw new Error("se cortó la base");
      return original(a);
    };
    try {
      expect(await S.guardarConteo(WS, "c1", SABI, datos, deps())).toEqual({ ok: false, error: "No se pudo guardar el conteo. Probá de nuevo en un rato." });
    } finally {
      B.tablas.fotofficeConteoStock.updateMany = original;
    }
    expect(log).toHaveBeenCalledWith("[stock] no se pudo volver a abrir el conteo", { conteoId: "c1" });
    log.mockRestore();
  });

  it("si la recepción se confirmó y después algo lanza, esas compras quedan recibidas y se dice que se registró", async () => {
    kodakYSobres();
    B.agregar("fotofficeProveedor", { id: "prov1", workspaceId: WS, name: "Kodak Rosario" });
    compraPedida("k1", "kodak", 640);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    R.lanzarDespuesDeConfirmar = true;
    const datos = { llegaron: [{ renglonCompraId: "k1", cantidad: 640 }], renglones: [{ renglonId: "rk", detalle: { rollos: 3, copias: 130 } }] };
    const r = await S.guardarConteo(WS, "c1", SABI, datos, deps());
    expect(r).toEqual({ ok: false, error: "Se registró lo de Kodak Rosario; falló lo demás. Probá de nuevo en un rato." });
    expect(B.datos.fotofficePropuestaCompraRenglon.find((x) => x.id === "k1")!.estado).toBe("RECIBIDO");
    expect([...R.recepciones.values()][0]!.estado).toBe("CONFIRMADA");
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.estado).toBe("PENDIENTE");

    // Al reintentar no se recibe de nuevo y no queda diferencia.
    R.lanzarDespuesDeConfirmar = false;
    expect(await S.guardarConteo(WS, "c1", SABI, datos, deps())).toEqual({ ok: true, diferenciasGrandes: 0 });
    expect(B.datos.stockMovement.filter((m) => m.reason === "ENTRADA")).toHaveLength(1);
    expect(ajustes()).toHaveLength(0);
    log.mockRestore();
  });

  it("rechaza una compra que no está pedida y un renglón de otro conteo, sin cerrar el conteo", async () => {
    kodakYSobres();
    B.agregar("fotofficePropuestaCompra", { id: "pc1", workspaceId: WS, semana: dia("2026-12-28"), resumen: "", venceEn: LUNES });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "p1", propuestaId: "pc1", productId: "kodak", cantidad: 640, estado: "PROPUESTO" });
    expect(await S.guardarConteo(WS, "c1", SABI, { llegaron: [{ renglonCompraId: "p1", cantidad: 640 }], renglones: [] }, deps())).toEqual({
      ok: false, error: "Hay una compra que no está pedida o no es de este espacio.",
    });
    expect(await S.guardarConteo(WS, "c1", SABI, { llegaron: [], renglones: [{ renglonId: "otro", detalle: {} }] }, deps())).toEqual({
      ok: false, error: "Hay un renglón que no es de este conteo.",
    });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.estado).toBe("PENDIENTE");
  });

  it("un conteo vencido (ya pasó a Daniel) se puede guardar igual", async () => {
    conteo([{ id: "rk", productId: "kodak", sistema: 450 }], { estado: "VENCIDO" });
    expect(await S.guardarConteo(WS, "c1", SABI, { llegaron: [], renglones: [{ renglonId: "rk", detalle: { rollos: 1, copias: 130 } }] }, deps())).toEqual({
      ok: true, diferenciasGrandes: 0,
    });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.estado).toBe("HECHO");
  });
});

describe("deshacerAjuste", () => {
  it("llamado dos veces mueve el stock una sola vez", async () => {
    conteo([{ id: "rk", productId: "kodak", sistema: 450 }]);
    await S.guardarConteo(WS, "c1", SABI, { llegaron: [], renglones: [{ renglonId: "rk", detalle: { rollos: 0, copias: 212 } }] }, deps());
    expect(stock("kodak")).toBe(212);

    expect(await S.deshacerAjuste(WS, "rk", null)).toEqual({ ok: true, texto: "Listo: deshice el ajuste de Kit Kodak 305 6R (+238)." });
    expect(await S.deshacerAjuste(WS, "rk", null)).toEqual({ ok: false, texto: "Ese ajuste ya se deshizo." });
    expect(stock("kodak")).toBe(450);
    expect(ajustes().map((m) => [m.qty, m.sourceModule])).toEqual([[-238, "conteo-stock"], [238, "conteo-stock-deshacer"]]);
    expect(B.datos.fotofficeConteoStockRenglon.find((x) => x.id === "rk")!.deshecho).toBe(true);
  });

  it("un renglón sin ajuste o de otro espacio no hace nada", async () => {
    conteo([{ id: "rk", productId: "kodak", sistema: 450 }]);
    expect(await S.deshacerAjuste(WS, "rk", null)).toEqual({ ok: false, texto: "No encontré ese ajuste." });
    expect(await S.deshacerAjuste("ws-2", "rk", null)).toEqual({ ok: false, texto: "No encontré ese ajuste." });
    expect(ajustes()).toHaveLength(0);
  });
});

describe("recordarConteos", () => {
  beforeEach(() => conteo([{ id: "rk", productId: "kodak", sistema: 450 }]));

  it("el martes antes de las 10:00 no hace nada; desde las 10:00 le recuerda a Sabi una sola vez", async () => {
    expect(await S.recordarConteos(WS, ar("2027-01-05T09:59:00"), deps())).toEqual({ recordados: 0, pasados: 0 });
    expect(await S.recordarConteos(WS, ar("2027-01-05T10:00:00"), deps())).toEqual({ recordados: 1, pasados: 0 });
    expect(await S.recordarConteos(WS, ar("2027-01-05T10:15:00"), deps())).toEqual({ recordados: 0, pasados: 0 });
    expect(mensajes("901").map((m) => m.cuerpo.text)).toEqual(["⏰ Te quedó pendiente contar stock (unos 2 minutos)."]);
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.recordadoEn).toEqual(ar("2027-01-05T10:00:00"));
  });

  it("el miércoles desde las 10:00 lo deja VENCIDO y se lo pasa a Daniel una sola vez", async () => {
    expect(await S.recordarConteos(WS, ar("2027-01-06T10:00:00"), deps())).toEqual({ recordados: 0, pasados: 1 });
    expect(await S.recordarConteos(WS, ar("2027-01-06T10:15:00"), deps())).toEqual({ recordados: 0, pasados: 0 });
    expect(B.datos.fotofficeConteoStock.find((x) => x.id === "c1")).toMatchObject({ estado: "VENCIDO", pasadoADanielEn: ar("2027-01-06T10:00:00") });
    const [aviso] = mensajes("555");
    expect(aviso!.cuerpo.text).toContain("Sabina no hizo el conteo de stock de esta semana");
    expect(B.datos.fotofficeAgenteMensaje).toEqual([expect.objectContaining({ agente: "STOCK", refId: "conteo:c1", tipo: "VENCIDA" })]);
  });

  it("un conteo ya hecho no se recuerda ni se vence", async () => {
    B.datos.fotofficeConteoStock.find((x) => x.id === "c1")!.estado = "HECHO";
    expect(await S.recordarConteos(WS, ar("2027-01-05T10:00:00"), deps())).toEqual({ recordados: 0, pasados: 0 });
    expect(await S.recordarConteos(WS, ar("2027-01-06T10:00:00"), deps())).toEqual({ recordados: 0, pasados: 0 });
    expect(api.llamadas).toHaveLength(0);
  });
});

describe("textoDiferencia", () => {
  it("con faltante dice cuánto falta desde el conteo anterior", () => {
    expect(S.textoDiferencia({ nombre: "Ribbon", unidad: "copias", sistema: 450, contado: 212 }, "Sabi", "28/12")).toBe(
      "Ribbon: el sistema decía 450, Sabi contó 212. Faltan 238 copias desde el 28/12. Puede ser algo impreso sin registrar.",
    );
  });
});
