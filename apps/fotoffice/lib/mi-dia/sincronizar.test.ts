import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { sincronizarTareas } = await import("./sincronizar");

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
      origenKey: "clave:p1:pre-evento:confirmar-horarios", templateId: "cF-horarios", rol: "POSTVENTA", stageId: "sF",
      journeyId: "jF", subjectType: "PROYECTO", subjectId: "prF", title: "Confirmar horarios", dueAt: fin("2027-03-13"),
      assigneeUserId: POSTVENTA, required: true, createdByUserId: null,
    });
    expect(porClave("tpl:cF-reunion:jF")).toMatchObject({ dueAt: fin("2027-02-18"), required: false, stageId: "sF" });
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
