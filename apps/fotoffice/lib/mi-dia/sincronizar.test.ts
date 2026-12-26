import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { sincronizarTareas } = await import("./sincronizar");
const { mover } = await import("../circuitos/recorridos");

const WS = "ws-1";
/** Un instante en hora argentina. */
const ar = (s: string) => new Date(`${s}-03:00`);
/** Una columna `@db.Date`: medianoche UTC de ese día. */
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Fin del día (hora argentina) de la fecha dada. */
const fin = (s: string) => new Date(`${s}T23:59:59.999-03:00`);

const AHORA = ar("2026-12-23T12:00:00");
const POSTVENTA = 20;
const RESPALDO = 1;

function sembrarBase(ajustes: Record<string, unknown> = {}) {
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-22"), respaldoUserId: RESPALDO, ...ajustes });
  B.agregar("fotofficeRolEquipo", { id: "re1", workspaceId: WS, rol: "POSTVENTA", userId: POSTVENTA });
}

/** XV del 20/03/2027 con foto y video del mismo pedido. */
function sembrarXv() {
  sembrarBase();
  for (const [c, s] of [["cF", "sF"], ["cV", "sV"]]) {
    B.agregar("fotofficeCircuit", { id: c, workspaceId: WS, name: c, kind: "TRABAJO" });
    B.agregar("fotofficeStage", { id: s, circuitId: c, name: "Previa", order: 0 });
    B.agregar("fotofficeStageTaskTemplate", {
      id: `${c}-horarios`, stageId: s, title: "Confirmar horarios", days: -7, required: true, order: 1, ancla: "EVENTO",
      rol: "POSTVENTA", claveCompartida: "pre-evento:confirmar-horarios",
    });
  }
  B.agregar("fotofficeStageTaskTemplate", { id: "cF-reunion", stageId: "sF", title: "Reunión previa", days: -30, order: 2, ancla: "EVENTO", rol: "POSTVENTA" });
  B.agregar("fotofficeStageTaskTemplate", { id: "cF-etapa", stageId: "sF", title: "De etapa", days: 1, order: 0 });
  B.agregar("fotofficePedido", { id: "p1", workspaceId: WS, number: "1", clientId: "cl1", items: [], totals: {}, totalArs: "0", vendedorUserId: 30 });
  B.agregar("fotofficeProyecto", { id: "prF", workspaceId: WS, number: "F", name: "Foto", clientId: "cl1", circuitId: "cF", pedidoId: "p1", eventDate: dia("2027-03-20") });
  B.agregar("fotofficeProyecto", { id: "prV", workspaceId: WS, number: "V", name: "Video", clientId: "cl1", circuitId: "cV", pedidoId: "p1", eventDate: dia("2027-03-20") });
  const j = { workspaceId: WS, kind: "TRABAJO", subjectType: "PROYECTO", ownerUserId: 5 };
  B.agregar("fotofficeJourney", { ...j, id: "jF", circuitId: "cF", subjectId: "prF", stageId: "sF", createdAt: ar("2026-12-22T10:00:00") });
  B.agregar("fotofficeJourney", { ...j, id: "jV", circuitId: "cV", subjectId: "prV", stageId: "sV", createdAt: ar("2026-12-22T10:05:00") });
}

const tareas = () => B.datos.fotofficeTask;
const porClave = (k: string) => tareas().find((t) => t.origenKey === k);

beforeEach(() => {
  B.vaciar();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
});
afterEach(() => vi.useRealTimers());

describe("sincronizarTareas: tareas ancladas al evento", () => {
  it("la clave compartida crea una sola tarea para foto y video del mismo pedido", async () => {
    sembrarXv();
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 2, movidas: 0 });
    const compartidas = tareas().filter((t) => String(t.origenKey).startsWith("clave:"));
    expect(compartidas).toHaveLength(1);
    expect(compartidas[0]).toMatchObject({
      origenKey: "clave:p1:pre-evento:confirmar-horarios", templateId: "cF-horarios", rol: "POSTVENTA", stageId: null,
      journeyId: "jF", subjectType: "PROYECTO", subjectId: "prF", title: "Confirmar horarios", dueAt: fin("2027-03-13"),
      assigneeUserId: POSTVENTA, required: true, createdByUserId: null,
    });
    expect(porClave("tpl:cF-reunion:jF")).toMatchObject({ dueAt: fin("2027-02-18"), required: false, stageId: null });
    // La tarea de etapa no la crea la sincronización.
    expect(tareas().some((t) => t.title === "De etapa")).toBe(false);
  });

  it("correrla dos veces no duplica: la segunda no crea nada", async () => {
    sembrarXv();
    await sincronizarTareas(WS, AHORA);
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect(tareas()).toHaveLength(2);
  });

  it("si el evento se mueve, reubica la abierta y no toca la hecha", async () => {
    sembrarXv();
    await sincronizarTareas(WS, AHORA);
    const hecha = porClave("tpl:cF-reunion:jF")!;
    hecha.doneAt = AHORA;
    for (const p of B.datos.fotofficeProyecto) p.eventDate = dia("2027-03-27");
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 1 });
    expect(porClave("clave:p1:pre-evento:confirmar-horarios")?.dueAt).toEqual(fin("2027-03-20"));
    expect(porClave("tpl:cF-reunion:jF")?.dueAt).toEqual(fin("2027-02-18"));
  });

  it("no reubica las marcadas «No aplica»", async () => {
    sembrarXv();
    await sincronizarTareas(WS, AHORA);
    porClave("clave:p1:pre-evento:confirmar-horarios")!.noAplicaAt = AHORA;
    for (const p of B.datos.fotofficeProyecto) p.eventDate = dia("2027-03-27");
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 1 });
    expect(porClave("clave:p1:pre-evento:confirmar-horarios")?.dueAt).toEqual(fin("2027-03-13"));
    expect(porClave("tpl:cF-reunion:jF")?.dueAt).toEqual(fin("2027-02-25"));
  });

  it("a un recorrido anterior al encendido no se le crean tareas ya vencidas", async () => {
    sembrarBase();
    B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Bodas", kind: "TRABAJO" });
    B.agregar("fotofficeStage", { id: "s1", circuitId: "c1", name: "Previa", order: 0 });
    B.agregar("fotofficeStageTaskTemplate", { id: "t60", stageId: "s1", title: "E−60", days: -60, order: 0, ancla: "EVENTO" });
    B.agregar("fotofficeProyecto", { id: "pr1", workspaceId: WS, number: "1", name: "Boda", clientId: "cl1", circuitId: "c1", eventDate: dia("2027-02-10") });
    B.agregar("fotofficeJourney", {
      id: "j1", workspaceId: WS, circuitId: "c1", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "pr1", stageId: "s1",
      createdAt: ar("2026-11-01T10:00:00"),
    });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect(tareas()).toHaveLength(0);
  });

  it("saltea los proyectos suspendidos y los que están para revisar", async () => {
    sembrarXv();
    B.datos.fotofficeProyecto.find((p) => p.id === "prF")!.suspendedAt = AHORA;
    B.datos.fotofficeProyecto.find((p) => p.id === "prV")!.revisarDesde = AHORA;
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
  });

  it("aniversario: también de un recorrido cerrado hace años, con la clave del año", async () => {
    sembrarBase();
    B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Bodas", kind: "TRABAJO" });
    B.agregar("fotofficeStage", { id: "s1", circuitId: "c1", name: "Entrega", order: 0 });
    B.agregar("fotofficeStageTaskTemplate", { id: "tA", stageId: "s1", title: "Saludar", order: 0, ancla: "ANUAL", rol: "POSTVENTA" });
    B.agregar("fotofficeProyecto", { id: "pr1", workspaceId: WS, number: "1", name: "Boda", clientId: "cl1", circuitId: "c1", eventDate: dia("2020-12-27") });
    B.agregar("fotofficeProyecto", { id: "pr2", workspaceId: WS, number: "2", name: "Otra", clientId: "cl1", circuitId: "c1", eventDate: dia("2020-06-10") });
    const cerrado = { workspaceId: WS, circuitId: "c1", kind: "TRABAJO", subjectType: "PROYECTO", outcome: "TERMINADO", createdAt: ar("2020-11-01T10:00:00"), closedAt: ar("2021-01-15T10:00:00") };
    B.agregar("fotofficeJourney", { ...cerrado, id: "j1", subjectId: "pr1" });
    B.agregar("fotofficeJourney", { ...cerrado, id: "j2", subjectId: "pr2" });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas()[0]).toMatchObject({ origenKey: "tpl:tA:j1:2026", dueAt: fin("2026-12-27"), assigneeUserId: POSTVENTA, journeyId: "j1" });
  });

  it("con los agentes encendidos, el aniversario de un XV o una boda de eventos lo cubre el agente de Saludos; el resto sigue a mano", async () => {
    sembrarBase({ agentesEncendido: true });
    B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Eventos sociales", kind: "TRABAJO" });
    B.agregar("fotofficeCircuit", { id: "c2", workspaceId: WS, name: "Mostrador", kind: "TRABAJO" });
    for (const [s, c] of [["s1", "c1"], ["s2", "c2"]]) {
      B.agregar("fotofficeStage", { id: s, circuitId: c, name: "Entrega", order: 0 });
      B.agregar("fotofficeStageTaskTemplate", { id: `tA-${c}`, stageId: s, title: "Saludar", order: 0, ancla: "ANUAL", rol: "POSTVENTA" });
    }
    const proyecto = (id: string, name: string, circuitId: string) =>
      B.agregar("fotofficeProyecto", { id, workspaceId: WS, number: id, name, clientId: id, circuitId, eventDate: dia("2020-12-27") });
    proyecto("pXv", "XV de Orne · Proof 2018", "c1");
    proyecto("pOtro", "Ffiesta sorpresa cumple de 78 años de una abuela", "c1");
    // Un XV fuera de un circuito de eventos: el agente no lo saluda, así que la tarea sigue.
    proyecto("pMostrador", "XV de Mía", "c2");
    const cerrado = { workspaceId: WS, kind: "TRABAJO", subjectType: "PROYECTO", outcome: "TERMINADO", createdAt: ar("2020-11-01T10:00:00"), closedAt: ar("2021-01-15T10:00:00") };
    B.agregar("fotofficeJourney", { ...cerrado, id: "jXv", circuitId: "c1", subjectId: "pXv" });
    B.agregar("fotofficeJourney", { ...cerrado, id: "jOtro", circuitId: "c1", subjectId: "pOtro" });
    B.agregar("fotofficeJourney", { ...cerrado, id: "jMostrador", circuitId: "c2", subjectId: "pMostrador" });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 2, movidas: 0 });
    expect(tareas().map((t) => t.journeyId).sort()).toEqual(["jMostrador", "jOtro"]);
  });

  it("con los agentes apagados, el XV recibe su tarea anual como siempre", async () => {
    sembrarBase({ agentesEncendido: false });
    B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Eventos sociales", kind: "TRABAJO" });
    B.agregar("fotofficeStage", { id: "s1", circuitId: "c1", name: "Entrega", order: 0 });
    B.agregar("fotofficeStageTaskTemplate", { id: "tA", stageId: "s1", title: "Saludar", order: 0, ancla: "ANUAL", rol: "POSTVENTA" });
    B.agregar("fotofficeProyecto", { id: "pXv", workspaceId: WS, number: "1", name: "XV de Orne", clientId: "cl1", circuitId: "c1", eventDate: dia("2020-12-27") });
    B.agregar("fotofficeJourney", { workspaceId: WS, kind: "TRABAJO", subjectType: "PROYECTO", outcome: "TERMINADO", createdAt: ar("2020-11-01T10:00:00"), closedAt: ar("2021-01-15T10:00:00"), id: "jXv", circuitId: "c1", subjectId: "pXv" });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
  });

  it("con el interruptor apagado no hace nada", async () => {
    sembrarXv();
    B.datos.fotofficeMiDiaAjustes[0].encendido = false;
    B.agregar("fotofficeTareaFija", { id: "f1", workspaceId: WS, title: "Fija", diaSemana: 2, horaMin: 0, desde: dia("2026-01-01") });
    const antes = JSON.stringify(B.datos);
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect(JSON.stringify(B.datos)).toBe(antes);
    expect(B.transacciones).toHaveLength(0);
  });

  it("sin ajustes o sin fecha de encendido tampoco", async () => {
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    sembrarXv();
    B.datos.fotofficeMiDiaAjustes[0].encendidoDesde = null;
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect(tareas()).toHaveLength(0);
  });

  it("un recorrido que falla no frena a los demás", async () => {
    sembrarXv();
    const original = B.tablas.fotofficeTask.createMany;
    let llamadas = 0;
    B.tablas.fotofficeTask.createMany = async (a) => {
      if (++llamadas === 1) throw Object.assign(new Error("falla"), { code: "P1001" });
      return original(a);
    };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
      expect(error).toHaveBeenCalledWith("[mi-dia] no se pudo sincronizar un recorrido", { codigo: "P1001" });
    } finally {
      B.tablas.fotofficeTask.createMany = original;
      error.mockRestore();
    }
    expect(tareas().map((t) => t.origenKey)).toEqual(["clave:p1:pre-evento:confirmar-horarios"]);
  });
});

describe("sincronizarTareas: otras anclas y recorridos cerrados", () => {
  /** Un circuito «Bodas» con las tareas modelo dadas y un proyecto con su recorrido. */
  function sembrarTrabajo(modelos: Record<string, unknown>[], proyecto: Record<string, unknown> = {}, recorrido: Record<string, unknown> = {}) {
    sembrarBase();
    B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Bodas", kind: "TRABAJO" });
    B.agregar("fotofficeStage", { id: "s1", circuitId: "c1", name: "Etapa", order: 0 });
    for (const [i, m] of modelos.entries()) B.agregar("fotofficeStageTaskTemplate", { stageId: "s1", title: String(m.id), order: i, ...m });
    B.agregar("fotofficeProyecto", { id: "pr1", workspaceId: WS, number: "1", name: "Boda", clientId: "cl1", circuitId: "c1", ...proyecto });
    B.agregar("fotofficeJourney", {
      id: "j1", workspaceId: WS, circuitId: "c1", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "pr1", stageId: "s1",
      createdAt: ar("2026-12-22T10:00:00"), ownerUserId: 5, ...recorrido,
    });
  }
  const vence = (titulo: string) => (tareas().find((t) => t.title === titulo)?.dueAt as Date | undefined)?.toISOString() ?? null;

  it("AL_CREAR cuenta desde que nace el trabajo; sin rol es del dueño del recorrido", async () => {
    sembrarTrabajo([{ id: "alCrear", ancla: "AL_CREAR", days: 3 }]);
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas()[0]).toMatchObject({ origenKey: "tpl:alCrear:j1", dueAt: fin("2026-12-25"), assigneeUserId: 5, rol: null });
  });

  it("AL_CREAR ya vencido de un trabajo anterior al encendido no se crea", async () => {
    sembrarTrabajo([{ id: "alCrear", ancla: "AL_CREAR", days: 2 }], {}, { createdAt: ar("2026-11-01T10:00:00") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
  });

  it("HECHO aparece recién cuando ocurre el hecho, contado desde su día argentino", async () => {
    sembrarTrabajo([{ id: "entrega", ancla: "HECHO", hecho: "SELECCION_ENVIADA", days: 3 }]);
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    // 22/12 23:30 en Argentina ya es 23/12 en UTC: cuenta el 22.
    B.agregar("fotofficeProcessedEvent", { journeyId: "j1", event: "SELECCION_ENVIADA", sourceRef: "a", createdAt: ar("2026-12-22T23:30:00") });
    B.agregar("fotofficeProcessedEvent", { journeyId: "j1", event: "SELECCION_ENVIADA", sourceRef: "b", createdAt: ar("2026-12-23T09:00:00") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(vence("entrega")).toBe(fin("2026-12-25").toISOString());
  });

  it("SI_NO_HECHO aparece en su fecha sólo si el hecho no ocurrió", async () => {
    const modelo = { id: "recordar", ancla: "SI_NO_HECHO", hecho: "SELECCION_ENVIADA", days: 12 };
    sembrarTrabajo([modelo], { eventDate: dia("2026-12-11") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(vence("recordar")).toBe(fin("2026-12-23").toISOString());

    B.vaciar();
    sembrarTrabajo([modelo], { eventDate: dia("2026-12-11") });
    B.agregar("fotofficeProcessedEvent", { journeyId: "j1", event: "SELECCION_ENVIADA", sourceRef: "a", createdAt: ar("2026-12-20T10:00:00") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });

    B.vaciar();
    sembrarTrabajo([modelo], { eventDate: dia("2026-12-12") }); // vence el 24: todavía no
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
  });

  it("CITA espera la cita del trabajo, cuenta desde la primera no anulada y la sigue si se mueve", async () => {
    // Sesión previa de un XV: el trabajo lleva la fecha de la fiesta, la sesión es otro día.
    sembrarTrabajo([{ id: "coordinar", ancla: "CITA", days: -7, rol: "POSTVENTA" }, { id: "confirmar", ancla: "CITA", days: -2 }], { eventDate: dia("2027-03-20") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });

    const cita = { workspaceId: WS, title: "Sesión", proyectoId: "pr1" };
    B.agregar("fotofficeCita", { ...cita, id: "ci0", status: "ANULADA", startAt: ar("2027-01-05T18:00:00"), endAt: ar("2027-01-05T20:00:00") });
    B.agregar("fotofficeCita", { ...cita, id: "ci2", startAt: ar("2027-02-01T18:00:00"), endAt: ar("2027-02-01T20:00:00") });
    B.agregar("fotofficeCita", { ...cita, id: "ci1", startAt: ar("2027-01-15T18:00:00"), endAt: ar("2027-01-15T20:00:00") });
    B.agregar("fotofficeCita", { ...cita, id: "ajena", proyectoId: "otro", startAt: ar("2027-01-02T18:00:00"), endAt: ar("2027-01-02T20:00:00") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 2, movidas: 0 });
    expect(vence("coordinar")).toBe(fin("2027-01-08").toISOString());
    expect(vence("confirmar")).toBe(fin("2027-01-13").toISOString());
    expect(tareas().find((t) => t.title === "coordinar")).toMatchObject({ assigneeUserId: POSTVENTA, stageId: null });

    // Se reprograma la sesión: las abiertas van con ella.
    const c1 = B.datos.fotofficeCita.find((c) => c.id === "ci1")!;
    c1.startAt = ar("2027-01-22T18:00:00");
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 2 });
    expect(vence("coordinar")).toBe(fin("2027-01-15").toISOString());
  });

  it("CITA de todo el día cuenta el día argentino de la cita", async () => {
    sembrarTrabajo([{ id: "confirmar", ancla: "CITA", days: -2 }]);
    B.agregar("fotofficeCita", { id: "ci1", workspaceId: WS, title: "Sesión", proyectoId: "pr1", allDay: true, startAt: new Date("2027-01-15T03:00:00.000Z"), endAt: new Date("2027-01-16T03:00:00.000Z") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(vence("confirmar")).toBe(fin("2027-01-13").toISOString());
  });

  const anualYEvento = [
    { id: "saludo", ancla: "ANUAL", rol: "POSTVENTA" },
    { id: "ofrecer", ancla: "EVENTO", days: 20 },
  ];

  it("un trabajo terminado hace más de 400 días sólo recibe las tareas ANUAL", async () => {
    // E+2200 cae en enero de 2027 (futura): a un recorrido reciente se le crearía; a este viejo, no.
    sembrarTrabajo([anualYEvento[0], { id: "lejana", ancla: "EVENTO", days: 2200 }], { eventDate: dia("2020-12-27") }, {
      createdAt: ar("2020-11-01T10:00:00"), stageId: null, outcome: "TERMINADO", closedAt: ar("2021-01-15T10:00:00"),
    });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas().map((t) => t.origenKey)).toEqual(["tpl:saludo:j1:2026"]);
  });

  it("un trabajo terminado hace poco sigue recibiendo sus tareas", async () => {
    sembrarTrabajo(anualYEvento, { eventDate: dia("2026-12-20") }, { stageId: null, outcome: "TERMINADO", closedAt: ar("2026-12-22T18:00:00") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas().map((t) => t.origenKey)).toEqual(["tpl:ofrecer:j1"]);
  });

  it("un trabajo cancelado no recibe nada, ni reciente ni viejo", async () => {
    const todas = [
      ...anualYEvento,
      { id: "alCrear", ancla: "AL_CREAR", days: 3 },
      { id: "recordar", ancla: "SI_NO_HECHO", hecho: "SELECCION_ENVIADA", days: 3 },
    ];
    // Control: abierto, este recorrido recibe las cuatro (el aniversario del 27/12 cae en la semana).
    sembrarTrabajo(todas, { eventDate: dia("2025-12-27") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 4, movidas: 0 });

    B.vaciar();
    sembrarTrabajo(todas, { eventDate: dia("2025-12-27") }, { stageId: null, outcome: "CANCELADO", closedAt: ar("2026-12-22T18:00:00") });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });

    B.vaciar();
    sembrarTrabajo(todas, { eventDate: dia("2020-12-27") }, {
      createdAt: ar("2020-11-01T10:00:00"), stageId: null, outcome: "CANCELADO", closedAt: ar("2021-01-15T10:00:00"),
    });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect(tareas()).toHaveLength(0);
  });
});

describe("sincronizarTareas: las ancladas son del recorrido, no de una etapa", () => {
  /** Un trabajo con tres etapas; la primera exige tareas completas. */
  function sembrarTrabajo(modelos: Record<string, unknown>[], proyecto: Record<string, unknown> = {}) {
    sembrarBase();
    B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Cobertura de foto", kind: "TRABAJO" });
    B.agregar("fotofficeStage", { id: "s1", circuitId: "c1", name: "Reserva", order: 0, requireTasks: true });
    B.agregar("fotofficeStage", { id: "s2", circuitId: "c1", name: "Previa", order: 1 });
    B.agregar("fotofficeStage", { id: "s3", circuitId: "c1", name: "Entrega", order: 2 });
    for (const [i, m] of modelos.entries()) B.agregar("fotofficeStageTaskTemplate", { stageId: "s1", title: String(m.id), order: i, ...m });
    B.agregar("fotofficeProyecto", {
      id: "pr1", workspaceId: WS, number: "1", name: "XV", clientId: "cl1", circuitId: "c1", eventDate: dia("2027-10-20"), ...proyecto,
    });
    B.agregar("fotofficeJourney", {
      id: "j1", workspaceId: WS, circuitId: "c1", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "pr1", stageId: "s1",
      enteredStageAt: ar("2026-12-22T10:00:00"), createdAt: ar("2026-12-22T10:00:00"), ownerUserId: 5,
    });
  }
  const ADMIN = { workspaceId: WS, userId: 8, userLabel: "Beto", role: "STAFF" };

  it("una obligatoria anclada al evento nace sin etapa y no frena el avance de la etapa", async () => {
    sembrarTrabajo([{ id: "horarios", title: "Confirmar horarios", ancla: "EVENTO", days: -7, required: true, rol: "POSTVENTA" }]);
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas()[0]).toMatchObject({ title: "Confirmar horarios", stageId: null, required: true, doneAt: null, templateId: "horarios" });
    expect(await mover(ADMIN, "j1", "s2")).toEqual({ ok: true });
    expect(B.datos.fotofficeJourney[0]!.stageId).toBe("s2");
  });

  it("control: una obligatoria de etapa pendiente sí frena", async () => {
    sembrarTrabajo([]);
    B.agregar("fotofficeTask", { id: "te", workspaceId: WS, journeyId: "j1", stageId: "s1", subjectType: "PROYECTO", subjectId: "pr1", title: "Seña", required: true });
    expect(await mover(ADMIN, "j1", "s2")).toMatchObject({ ok: false, pendientes: ["Seña"] });
  });

  it("si ya tiene una tarea de esa tarea modelo, en cualquier estado, no crea otra", async () => {
    sembrarTrabajo([{ id: "horarios", title: "Confirmar horarios", ancla: "EVENTO", days: -7 }]);
    // Misma tarea modelo con otra clave (por ejemplo, antes de cambiar la clave compartida), ya hecha.
    B.agregar("fotofficeTask", {
      id: "vieja", workspaceId: WS, journeyId: "j1", stageId: null, subjectType: "PROYECTO", subjectId: "pr1", title: "Confirmar horarios",
      templateId: "horarios", origenKey: "clave:otra", doneAt: AHORA,
    });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect(tareas()).toHaveLength(1);
  });

  it("si ya tiene la tarea de etapa con el mismo título (de antes de cambiar el ancla), no crea otra", async () => {
    sembrarTrabajo([{ id: "aviso", title: "Avisar que está listo", ancla: "EVENTO", days: 2 }]);
    B.agregar("fotofficeTask", {
      id: "de-etapa", workspaceId: WS, journeyId: "j1", stageId: "s1", subjectType: "PROYECTO", subjectId: "pr1", title: "Avisar que está listo",
    });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    // Otro recorrido sin esa tarea de etapa sí la recibe, y una de etapa con otro título no cuenta.
    B.datos.fotofficeTask[0]!.title = "Otra cosa";
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 1, movidas: 0 });
  });

  it("la de participante pasa al fotógrafo cuando se lo carga; las hechas y las «No aplica» no se tocan", async () => {
    sembrarTrabajo([
      { id: "copia", title: "Copia en dos discos", ancla: "AL_CREAR", days: 5, rol: "PARTICIPANTE", rolParticipanteId: "rol-foto" },
      { id: "hecha", title: "Ya hecha", ancla: "AL_CREAR", days: 5, rol: "PARTICIPANTE", rolParticipanteId: "rol-foto" },
      { id: "na", title: "No aplica", ancla: "AL_CREAR", days: 5, rol: "PARTICIPANTE", rolParticipanteId: "rol-foto" },
    ]);
    await sincronizarTareas(WS, AHORA);
    const de = (t: string) => tareas().find((x) => x.title === t)?.assigneeUserId;
    expect([de("Copia en dos discos"), de("Ya hecha"), de("No aplica")]).toEqual([RESPALDO, RESPALDO, RESPALDO]);
    tareas().find((x) => x.title === "Ya hecha")!.doneAt = AHORA;
    tareas().find((x) => x.title === "No aplica")!.noAplicaAt = AHORA;

    B.agregar("fotofficeProyectoParticipante", { id: "pp1", workspaceId: WS, proyectoId: "pr1", userId: 77, roleId: "rol-foto", createdAt: AHORA });
    expect(await sincronizarTareas(WS, AHORA)).toEqual({ creadas: 0, movidas: 0 });
    expect([de("Copia en dos discos"), de("Ya hecha"), de("No aplica")]).toEqual([77, RESPALDO, RESPALDO]);

    // Ya con dueña, no se mueve aunque cambie el fotógrafo (puede haberla pasado alguien a mano).
    B.datos.fotofficeProyectoParticipante[0]!.userId = 78;
    await sincronizarTareas(WS, AHORA);
    expect(de("Copia en dos discos")).toBe(77);
  });

  it("una reasignada a mano no se mueve; las que siguen en el respaldo, en el dueño o sin nadie, sí", async () => {
    const participante = { ancla: "AL_CREAR", days: 5, rol: "PARTICIPANTE", rolParticipanteId: "rol-foto" };
    sembrarTrabajo([
      { id: "a-mano", title: "A mano", ...participante },
      { id: "respaldo", title: "En el respaldo", ...participante },
      { id: "dueno", title: "En el dueño", ...participante },
      { id: "nadie", title: "Sin nadie", ...participante },
    ]);
    await sincronizarTareas(WS, AHORA);
    const tarea = (t: string) => tareas().find((x) => x.title === t)!;
    tarea("A mano").assigneeUserId = 44;
    tarea("En el dueño").assigneeUserId = 5;
    tarea("Sin nadie").assigneeUserId = null;
    B.agregar("fotofficeProyectoParticipante", { id: "pp1", workspaceId: WS, proyectoId: "pr1", userId: 77, roleId: "rol-foto", createdAt: AHORA });
    await sincronizarTareas(WS, AHORA);
    expect(["A mano", "En el respaldo", "En el dueño", "Sin nadie"].map((t) => tarea(t).assigneeUserId)).toEqual([44, 77, 77, 77]);
  });
});

describe("sincronizarTareas: tareas fijas", () => {
  function sembrarFija() {
    sembrarBase();
    B.agregar("fotofficeTareaFija", {
      id: "f1", workspaceId: WS, title: "Pagarle los saldos a Eve", diaSemana: 4, horaMin: 900, desde: dia("2027-01-08"), rol: "POSTVENTA",
    });
  }

  it("viernes 15:00 desde el 08/01: una vez por semana, aunque la anterior siga abierta", async () => {
    sembrarFija();
    expect(await sincronizarTareas(WS, ar("2027-01-01T15:00:00"))).toEqual({ creadas: 0, movidas: 0 });
    expect(await sincronizarTareas(WS, ar("2027-01-08T14:59:00"))).toEqual({ creadas: 0, movidas: 0 });
    expect(await sincronizarTareas(WS, ar("2027-01-08T15:00:00"))).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas()[0]).toMatchObject({
      workspaceId: WS, subjectType: "EQUIPO", subjectId: "f1", journeyId: null, stageId: null, templateId: null,
      origenKey: "fija:f1:2027-01-08", title: "Pagarle los saldos a Eve", dueAt: fin("2027-01-08"), assigneeUserId: POSTVENTA,
      rol: "POSTVENTA", createdByUserId: null,
    });
    expect(await sincronizarTareas(WS, ar("2027-01-08T15:15:00"))).toEqual({ creadas: 0, movidas: 0 });
    expect(await sincronizarTareas(WS, ar("2027-01-15T15:00:00"))).toEqual({ creadas: 1, movidas: 0 });
    expect(tareas().map((t) => [t.origenKey, t.doneAt ?? null])).toEqual([
      ["fija:f1:2027-01-08", null],
      ["fija:f1:2027-01-15", null],
    ]);
  });

  it("en pausa no se crea; con un rol sin trabajo va al respaldo; PERSONA va a esa persona", async () => {
    sembrarBase();
    const base = { workspaceId: WS, title: "X", diaSemana: 4, horaMin: 900, desde: dia("2027-01-01") };
    B.agregar("fotofficeTareaFija", { ...base, id: "pausa", activa: false });
    B.agregar("fotofficeTareaFija", { ...base, id: "vend", rol: "VENDEDORA" });
    B.agregar("fotofficeTareaFija", { ...base, id: "sin", rol: null });
    B.agregar("fotofficeTareaFija", { ...base, id: "pers", rol: "PERSONA", rolUserId: 44 });
    expect(await sincronizarTareas(WS, ar("2027-01-08T16:00:00"))).toEqual({ creadas: 3, movidas: 0 });
    const de = (id: string) => tareas().find((t) => t.subjectId === id)?.assigneeUserId;
    expect([de("pausa"), de("vend"), de("sin"), de("pers")]).toEqual([undefined, RESPALDO, RESPALDO, 44]);
  });
});
