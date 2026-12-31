import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: {} }));

const { cargarMiDia } = await import("./datos");

const WS = "ws-1";
const ar = (s: string) => new Date(`${s}-03:00`);
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const fin = (s: string) => new Date(`${s}T23:59:59.999-03:00`);

const AHORA = ar("2026-12-22T12:00:00");
const DANIEL = 2;
const CAMI = 20;
const EVE = 30;

const cami = { workspaceId: WS, userId: CAMI, esAdmin: false };

function sembrarBase(ajustes: Record<string, unknown> = {}) {
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: DANIEL, ...ajustes });
  B.agregar("fotofficeRolEquipo", { id: "re1", workspaceId: WS, rol: "POSTVENTA", userId: CAMI });
  B.agregar("user", { id: CAMI, name: "Camila Pérez", email: "cami@ejemplo.com" });
}

function tarea(id: string, extra: Record<string, unknown> = {}) {
  B.agregar("fotofficeTask", {
    id, workspaceId: WS, subjectType: "EQUIPO", subjectId: "x", title: id, assigneeUserId: CAMI, dueAt: fin("2026-12-22"),
    noAplicaAt: null, ...extra,
  });
}

function proyecto(id: string, extra: Record<string, unknown> = {}) {
  B.agregar("fotofficeProyecto", { id, workspaceId: WS, name: `XV de ${id}`, number: id, pedidoId: null, pedidoItemIndex: 0, circuitId: id, suspendedAt: null, ...extra });
}

function pedido(id: string, extra: Record<string, unknown> = {}) {
  B.agregar("client", { id: `cl-${id}`, workspaceId: WS, firstName: "Martina", lastName: null, businessName: null });
  B.agregar("fotofficePedido", {
    id, workspaceId: WS, number: `N-${id}`, clientId: `cl-${id}`, totalArs: "750000.00", puntoRecepcionId: null, vendedorUserId: null,
    createdAt: ar("2026-12-10T10:00:00"), ...extra,
  });
}

function cuota(id: string, pedidoId: string, position: number, vence: string, importe = "250000.00") {
  B.agregar("fotofficePedidoCuota", { id, workspaceId: WS, pedidoId, position, dueDate: dia(vence), amountArs: importe });
}

function cobrado(cuotaId: string, pedidoId: string, importe: string, anulado = false) {
  B.agregar("fotofficeCobro", { id: `co-${cuotaId}`, workspaceId: WS, pedidoId, receiptNumber: cuotaId, receiptTokenHash: cuotaId, voidedAt: anulado ? AHORA : null });
  B.agregar("fotofficeCobroImputacion", { id: `im-${cuotaId}`, workspaceId: WS, cobroId: `co-${cuotaId}`, cuotaId, amountArs: importe });
}

const ids = (items: { id: string }[]) => items.map((i) => i.id);

beforeEach(() => B.vaciar());

describe("cargarMiDia: tareas", () => {
  it("apagado no junta nada", async () => {
    sembrarBase({ encendido: false });
    tarea("t1");
    const r = await cargarMiDia(cami, AHORA);
    expect(r.encendido).toBe(false);
    expect(r.grupos).toEqual({ atrasadas: [], hoy: [], semana: [] });
    expect(r.ventasMes).toBeNull();
  });

  it("junta las abiertas de la persona hasta hoy + 7, con recorrido cerrado o sin recorrido", async () => {
    sembrarBase();
    B.agregar("fotofficeJourney", { id: "j-cerrado", workspaceId: WS, kind: "TRABAJO", outcome: "TERMINADO", closedAt: ar("2026-12-01T10:00:00") });
    tarea("atrasada", { dueAt: fin("2026-12-01") });
    tarea("cerrada", { journeyId: "j-cerrado" });
    tarea("semana", { dueAt: fin("2026-12-29") });
    tarea("lejos", { dueAt: fin("2026-12-30") });
    tarea("sin-fecha", { dueAt: null });
    tarea("hecha", { doneAt: ar("2026-12-10T10:00:00") });
    tarea("no-aplica", { noAplicaAt: ar("2026-12-22T09:00:00") });
    tarea("ajena", { assigneeUserId: EVE });
    tarea("de-otro-espacio", { workspaceId: "otro" });
    const r = await cargarMiDia(cami, AHORA);
    expect(r.encendido).toBe(true);
    expect(r.nombre).toBe("Camila");
    expect(ids(r.grupos.atrasadas)).toEqual(["atrasada"]);
    expect(ids(r.grupos.hoy)).toEqual(["cerrada"]);
    expect(ids(r.grupos.semana)).toEqual(["semana"]);
  });

  it("deja afuera las de recorridos cerrados sin éxito (cancelados o perdidos)", async () => {
    sembrarBase();
    const cerrado = { workspaceId: WS, closedAt: ar("2026-12-01T10:00:00") };
    B.agregar("fotofficeJourney", { ...cerrado, id: "j-terminado", kind: "TRABAJO", outcome: "TERMINADO" });
    B.agregar("fotofficeJourney", { ...cerrado, id: "j-cancelado", kind: "TRABAJO", outcome: "CANCELADO" });
    B.agregar("fotofficeJourney", { ...cerrado, id: "j-ganada", kind: "VENTA", outcome: "GANADA" });
    B.agregar("fotofficeJourney", { ...cerrado, id: "j-perdida", kind: "VENTA", outcome: "PERDIDA" });
    B.agregar("fotofficeJourney", { id: "j-abierto", workspaceId: WS, kind: "TRABAJO", closedAt: null });
    for (const j of ["j-terminado", "j-cancelado", "j-ganada", "j-perdida", "j-abierto"]) tarea(j, { journeyId: j, dueAt: fin("2026-12-10") });
    tarea("suelta", { dueAt: fin("2026-12-10") });
    const r = await cargarMiDia(cami, AHORA);
    expect(ids(r.grupos.atrasadas).sort()).toEqual(["j-abierto", "j-ganada", "j-terminado", "suelta"]);
  });

  it("deja afuera las de proyectos suspendidos y muestra el nombre y el enlace del proyecto", async () => {
    sembrarBase();
    proyecto("p1");
    proyecto("p2", { suspendedAt: AHORA });
    tarea("viva", { subjectType: "PROYECTO", subjectId: "p1", required: true });
    tarea("suspendida", { subjectType: "PROYECTO", subjectId: "p2" });
    const r = await cargarMiDia(cami, AHORA);
    expect(r.grupos.hoy.map(({ ficha: _ficha, ...i }) => i)).toEqual([
      { tipo: "TAREA", id: "viva", titulo: "viva", detalle: "XV de p1", vence: "2026-12-22", enlace: "/proyectos/p1", obligatoria: true, puedeNoAplica: false },
    ]);
  });

  it("usa el apodo de la ficha para saludar", async () => {
    sembrarBase();
    B.agregar("fotofficeEquipoFicha", { id: "f1", workspaceId: WS, userId: CAMI, apodo: "Cami" });
    expect((await cargarMiDia(cami, AHORA)).nombre).toBe("Cami");
  });

  it("cuenta lo hecho hoy (día argentino) sobre lo hecho más lo que vence hoy", async () => {
    sembrarBase();
    tarea("hecha-hoy", { dueAt: fin("2026-12-18"), doneAt: ar("2026-12-22T00:10:00") });
    tarea("hecha-ayer", { doneAt: ar("2026-12-21T23:50:00") });
    tarea("pendiente-hoy");
    tarea("atrasada", { dueAt: fin("2026-12-21") });
    const r = await cargarMiDia(cami, AHORA);
    expect(r.hechasHoy).toBe(1);
    expect(r.totalHoy).toBe(2);
  });
});

describe("cargarMiDia: cuotas", () => {
  it("muestra a postventa las cuotas con saldo desde el encendido hasta hoy + 7", async () => {
    sembrarBase();
    pedido("a", { totalArs: "1250000.00" });
    cuota("c1", "a", 1, "2026-12-19"); // antes del encendido
    cuota("c2", "a", 2, "2026-12-20");
    cuota("c3", "a", 3, "2026-12-22");
    cuota("c4", "a", 4, "2026-12-29");
    cuota("c5", "a", 5, "2026-12-30"); // fuera de la semana
    cobrado("c3", "a", "50000.00");
    const r = await cargarMiDia(cami, AHORA);
    // c2 venció hace 2 días: sigue en «hoy» (recién al tercer día pasa a atrasadas).
    expect(ids(r.grupos.atrasadas)).toEqual([]);
    expect(ids(r.grupos.semana)).toEqual(["c4"]);
    expect(ids(r.grupos.hoy)).toEqual(["c2", "c3"]);
    expect(r.grupos.hoy.slice(1)).toEqual([
      {
        tipo: "CUOTA", id: "c3", titulo: "Cuota 3 de 5 de Martina, $200.000, vence hoy", detalle: "Pedido N-a", vence: "2026-12-22",
        enlace: "/pedidos/a", obligatoria: true, puedeNoAplica: false,
      },
    ]);
    // Las cuotas no entran en la cuenta de tareas del día.
    expect(r.totalHoy).toBe(0);
  });

  it("saltea las pagas y las de pedidos cancelados; un cobro anulado no paga", async () => {
    sembrarBase();
    pedido("paga", { totalArs: "250000.00" });
    cuota("cp", "paga", 1, "2026-12-22");
    cobrado("cp", "paga", "250000.00");
    pedido("cancelado", { status: "CANCELADO", totalArs: "250000.00" });
    cuota("cc", "cancelado", 1, "2026-12-22");
    pedido("anulado", { totalArs: "250000.00" });
    cuota("ca", "anulado", 1, "2026-12-22");
    cobrado("ca", "anulado", "250000.00", true);
    expect(ids((await cargarMiDia(cami, AHORA)).grupos.hoy)).toEqual(["ca"]);
  });

  it("la cuota de un pedido con punto de recepción es de quien atiende el punto", async () => {
    sembrarBase();
    B.agregar("fotofficePuntoRecepcion", { id: "lavalle", workspaceId: WS, responsableUserId: EVE });
    pedido("l", { puntoRecepcionId: "lavalle", totalArs: "250000.00" });
    cuota("cl", "l", 1, "2026-12-22");
    expect((await cargarMiDia(cami, AHORA)).grupos.hoy).toEqual([]);
    expect(ids((await cargarMiDia({ ...cami, userId: EVE }, AHORA)).grupos.hoy)).toEqual(["cl"]);
  });

  it("cuenta las cuotas viejas sólo para quien administra", async () => {
    sembrarBase();
    pedido("v", { totalArs: "750000.00" });
    cuota("v1", "v", 1, "2026-10-01");
    cuota("v2", "v", 2, "2026-12-19");
    cuota("v3", "v", 3, "2026-12-20"); // ya es de «Mi día»
    cobrado("v1", "v", "250000.00");
    pedido("x", { status: "CANCELADO", totalArs: "250000.00" });
    cuota("x1", "x", 1, "2026-10-01");
    expect((await cargarMiDia(cami, AHORA)).cuotasParaRevisar).toBeNull();
    expect((await cargarMiDia({ workspaceId: WS, userId: DANIEL, esAdmin: true }, AHORA)).cuotasParaRevisar).toEqual({ cantidad: 1, atrasadas: [] });
  });

  it("una cuota sin cobrar queda en «hoy» hasta 2 días después de vencer; al tercero pasa a atrasadas y a la vista de quien administra", async () => {
    sembrarBase({ encendidoDesde: dia("2026-12-01") });
    pedido("a", { totalArs: "1000000.00" });
    cuota("d3", "a", 1, "2026-12-19"); // 3 días
    cuota("d2", "a", 2, "2026-12-20"); // 2 días
    cuota("d1", "a", 3, "2026-12-21"); // ayer
    cuota("d0", "a", 4, "2026-12-22"); // hoy
    const r = await cargarMiDia(cami, AHORA);
    expect(r.grupos.atrasadas.map((i) => i.titulo)).toEqual(["Cuota 1 de 4 de Martina, $250.000, venció el 19/12"]);
    expect(r.grupos.hoy.map((i) => i.titulo)).toEqual([
      "Cuota 2 de 4 de Martina, $250.000, venció el 20/12",
      "Cuota 3 de 4 de Martina, $250.000, venció ayer",
      "Cuota 4 de 4 de Martina, $250.000, vence hoy",
    ]);

    // Daniel administra y no le toca cobrarlas: no las tiene en su día, pero ve la atrasada para revisar.
    const daniel = await cargarMiDia({ workspaceId: WS, userId: DANIEL, esAdmin: true }, AHORA);
    expect(daniel.grupos).toEqual({ atrasadas: [], hoy: [], semana: [] });
    expect(daniel.cuotasParaRevisar).toEqual({
      cantidad: 0,
      atrasadas: [
        {
          tipo: "CUOTA", id: "d3", titulo: "Cuota 1 de 4 de Martina, $250.000, venció el 19/12", detalle: "Pedido N-a", vence: "2026-12-19",
          enlace: "/pedidos/a", obligatoria: true, puedeNoAplica: false,
        },
      ],
    });
    // Cobrada, sale de la vista de Daniel.
    cobrado("d3", "a", "250000.00");
    expect((await cargarMiDia({ workspaceId: WS, userId: DANIEL, esAdmin: true }, AHORA)).cuotasParaRevisar).toEqual({ cantidad: 0, atrasadas: [] });
  });
});

describe("cargarMiDia: ventas, disponibles y Telegram", () => {
  /** Un cobro del pedido en el instante dado (hora argentina). */
  function cobro(id: string, pedidoId: string, cuando: string, importe = "1000.00", anulado = false) {
    B.agregar("fotofficeCobro", {
      id, workspaceId: WS, pedidoId, receiptNumber: id, receiptTokenHash: id, paidAt: ar(cuando), amountArs: importe,
      voidedAt: anulado ? AHORA : null,
    });
  }

  it("cuenta las ventas como «Mis ventas»: por el mes argentino de la seña, aunque el pedido sea anterior", async () => {
    sembrarBase();
    B.agregar("fotofficeConsultaAjustes", { workspaceId: WS, comisionVentaEventoPct: 10 });
    pedido("del-mes-pasado", { vendedorUserId: CAMI, totalArs: "500000.00", createdAt: ar("2026-11-15T10:00:00") });
    cobro("a", "del-mes-pasado", "2026-12-01T00:00:00");
    pedido("nuevo", { vendedorUserId: CAMI, totalArs: "350005.00" });
    cobro("b", "nuevo", "2026-12-12T10:00:00");
    pedido("sin-sena", { vendedorUserId: CAMI });
    pedido("cobro-anulado", { vendedorUserId: CAMI });
    cobro("c", "cobro-anulado", "2026-12-12T10:00:00", "1000.00", true);
    pedido("senado-antes", { vendedorUserId: CAMI });
    cobro("d", "senado-antes", "2026-11-30T23:59:00");
    cobro("e", "senado-antes", "2026-12-05T10:00:00");
    pedido("cancelado", { vendedorUserId: CAMI, status: "CANCELADO" });
    cobro("f", "cancelado", "2026-12-12T10:00:00");
    pedido("ajeno", { vendedorUserId: EVE });
    cobro("g", "ajeno", "2026-12-12T10:00:00");
    expect((await cargarMiDia(cami, AHORA)).ventasMes).toEqual({ cantidad: 2, comisionArs: 85_000.5 });
  });

  it("un pedido sin seña no cuenta y sin ventas señadas no hay bloque", async () => {
    sembrarBase();
    pedido("sin-sena", { vendedorUserId: CAMI });
    expect((await cargarMiDia(cami, AHORA)).ventasMes).toBeNull();
  });

  it("dice cuántas consultas hay disponibles y si la persona conectó Telegram", async () => {
    sembrarBase();
    B.agregar("fotofficeTelegramPersona", { id: "tp1", workspaceId: WS, userId: CAMI, chatId: null });
    B.agregar("fotofficeTelegramPersona", { id: "tp2", workspaceId: WS, userId: EVE, chatId: "99" });
    B.agregar("fotofficeWaChat", { id: "w1", workspaceId: WS, waId: "1", asignadoUserId: null, motivoPase: "EVENTO", estado: "BOT" });
    B.agregar("fotofficeWaChat", { id: "w2", workspaceId: WS, waId: "2", asignadoUserId: EVE, motivoPase: "EVENTO", estado: "BOT" });
    const sin = await cargarMiDia(cami, AHORA);
    expect(sin.telegramConectado).toBe(false);
    expect(sin.disponibles).toBe(1);
    expect((await cargarMiDia({ ...cami, userId: EVE }, AHORA)).telegramConectado).toBe(true);
  });
});

describe("cargarMiDia: ficha de la tarea", () => {
  it("trae el cliente, el teléfono, la fecha del evento y el pedido del proyecto", async () => {
    sembrarBase();
    pedido("pe1", { eventDate: dia("2027-03-14") });
    B.agregar("client", { id: "cl-luz", workspaceId: WS, firstName: "Luz", lastName: "Gómez", businessName: null, phone: "341 555-1234", email: "luz@ejemplo.com" });
    proyecto("p1", { clientId: "cl-luz", pedidoId: "pe1", eventDate: null, entregaPrometida: dia("2027-04-01"), ownerUserId: CAMI, description: "Quiere tapa blanca" });
    tarea("t1", { subjectType: "PROYECTO", subjectId: "p1", required: false });
    const r = await cargarMiDia(cami, AHORA);
    const f = r.grupos.hoy[0]?.ficha;
    expect(f).toMatchObject({
      sujeto: "Proyecto", titulo: "XV de p1", cliente: "Luz Gómez", telefono: "341 555-1234", whatsapp: "5493415551234",
      email: "luz@ejemplo.com", evento: "2027-03-14", entrega: "2027-04-01", pedido: { numero: "N-pe1", href: "/pedidos/pe1" },
      responsable: "Camila Pérez", nota: "Quiere tapa blanca",
    });
  });

  it("la tarea «Contar stock» lleva a la pantalla del conteo", async () => {
    sembrarBase();
    tarea("conteo", { subjectType: "CONTEO_STOCK", subjectId: "c1", title: "Contar stock (unos 2 minutos)" });
    const r = await cargarMiDia(cami, AHORA);
    expect(r.grupos.hoy.find((i) => i.id === "conteo")).toMatchObject({ enlace: "/mi-dia/conteo/c1" });
  });

  it("una tarea sin proyecto ni consulta no tiene ficha", async () => {
    sembrarBase();
    tarea("t1", { required: false });
    const r = await cargarMiDia(cami, AHORA);
    expect(r.grupos.hoy[0]?.ficha).toBeNull();
  });
});
