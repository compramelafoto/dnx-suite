import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { agentesVigentes, cambiarRol, guardarAjustesMiDia, guardarTareaFija, leerAjustesMiDia, listarTareasFijas } = await import("./ajustes");

const WS = "ws-1";
const CTX = { workspaceId: WS };
/** Un instante en hora argentina. */
const ar = (s: string) => new Date(`${s}-03:00`);

function miembro(userId: number, workspaceId = WS) {
  B.agregar("workspaceMembership", { id: `m-${workspaceId}-${userId}`, workspaceId, userId, role: "STAFF" });
}

const tarea = (id: string) => B.datos.fotofficeTask.find((t) => t.id === id)!;

beforeEach(() => {
  B.vaciar();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ar("2026-12-22T23:30:00"));
  for (const u of [1, 997, 1123]) miembro(u);
  miembro(555, "ws-otro");
});
afterEach(() => vi.useRealTimers());

describe("guardarAjustesMiDia: el interruptor", () => {
  it("apagado por omisión y sin nada cargado", async () => {
    expect(await leerAjustesMiDia(WS)).toEqual({
      encendido: false,
      encendidoDesde: null,
      respaldoUserId: null,
      agentesEncendido: false,
      roles: { POSTVENTA: null, ESTUDIO: null },
    });
  });

  it("prender, apagar y volver a prender mantiene el encendidoDesde original (en hora argentina)", async () => {
    expect(await guardarAjustesMiDia(CTX, { encendido: true, respaldoUserId: 1 })).toEqual({ ok: true });
    // 23:30 del 22/12 en Argentina ya es 23/12 en UTC: cuenta el día argentino.
    expect(await leerAjustesMiDia(WS)).toMatchObject({ encendido: true, encendidoDesde: "2026-12-22", respaldoUserId: 1 });

    vi.setSystemTime(ar("2027-01-05T10:00:00"));
    await guardarAjustesMiDia(CTX, { encendido: false, respaldoUserId: 1 });
    expect(await leerAjustesMiDia(WS)).toMatchObject({ encendido: false, encendidoDesde: "2026-12-22" });

    vi.setSystemTime(ar("2027-02-10T10:00:00"));
    await guardarAjustesMiDia(CTX, { encendido: true, respaldoUserId: null });
    expect(await leerAjustesMiDia(WS)).toMatchObject({ encendido: true, encendidoDesde: "2026-12-22", respaldoUserId: null });
  });

  it("guardarlo apagado la primera vez no fija la fecha", async () => {
    await guardarAjustesMiDia(CTX, { encendido: false, respaldoUserId: 997 });
    expect(await leerAjustesMiDia(WS)).toMatchObject({ encendido: false, encendidoDesde: null, respaldoUserId: 997 });
  });

  it("guarda agentesEncendido sin tocar lo demás, y guardar lo demás no lo apaga", async () => {
    await guardarAjustesMiDia(CTX, { encendido: true, respaldoUserId: 1 });
    expect(await guardarAjustesMiDia(CTX, { agentesEncendido: true })).toEqual({ ok: true });
    expect(await leerAjustesMiDia(WS)).toMatchObject({ encendido: true, encendidoDesde: "2026-12-22", respaldoUserId: 1, agentesEncendido: true });
    await guardarAjustesMiDia(CTX, { encendido: false, respaldoUserId: null });
    expect(await leerAjustesMiDia(WS)).toMatchObject({ encendido: false, agentesEncendido: true });
  });

  it("rechaza un respaldo que no es del espacio", async () => {
    expect(await guardarAjustesMiDia(CTX, { encendido: true, respaldoUserId: 555 })).toEqual({ ok: false, error: "Esa persona no es del equipo." });
    expect(B.datos.fotofficeMiDiaAjustes).toHaveLength(0);
  });
});

describe("cambiarRol", () => {
  beforeEach(() => {
    B.agregar("fotofficeRolEquipo", { id: "r1", workspaceId: WS, rol: "POSTVENTA", userId: 997 });
    const base = { workspaceId: WS, subjectType: "EQUIPO", subjectId: "x", title: "t", rol: "POSTVENTA", noAplicaAt: null };
    B.agregar("fotofficeTask", { ...base, id: "abierta", assigneeUserId: 997 });
    B.agregar("fotofficeTask", { ...base, id: "hecha", assigneeUserId: 997, doneAt: ar("2026-12-20T10:00:00") });
    B.agregar("fotofficeTask", { ...base, id: "no-aplica", assigneeUserId: 997, noAplicaAt: ar("2026-12-20T10:00:00") });
    B.agregar("fotofficeTask", { ...base, id: "de-estudio", assigneeUserId: 997, rol: "ESTUDIO" });
    B.agregar("fotofficeTask", { ...base, id: "sin-rol", assigneeUserId: 997, rol: null });
    B.agregar("fotofficeTask", { ...base, id: "reasignada", assigneeUserId: 1 });
    B.agregar("fotofficeTask", { ...base, id: "otro-espacio", workspaceId: "ws-otro", assigneeUserId: 997 });
  });

  it("cambiarRol(\"POSTVENTA\", 1123) mueve las tareas abiertas con rol POSTVENTA de 997 a 1123 y deja las hechas", async () => {
    expect(await cambiarRol(CTX, "POSTVENTA", 1123)).toEqual({ ok: true });
    expect((await leerAjustesMiDia(WS)).roles).toEqual({ POSTVENTA: 1123, ESTUDIO: null });
    expect(tarea("abierta").assigneeUserId).toBe(1123);
    expect(tarea("hecha").assigneeUserId).toBe(997);
    expect(tarea("no-aplica").assigneeUserId).toBe(997);
    expect(tarea("de-estudio").assigneeUserId).toBe(997);
    expect(tarea("sin-rol").assigneeUserId).toBe(997);
    expect(tarea("reasignada").assigneeUserId).toBe(1);
    expect(tarea("otro-espacio").assigneeUserId).toBe(997);
  });

  it("un rol que nadie tenía recibe las tareas abiertas de ese rol que cayeron en el respaldo o sin nadie", async () => {
    B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, respaldoUserId: 1 });
    const base = { workspaceId: WS, subjectType: "EQUIPO", subjectId: "x", title: "t", rol: "ESTUDIO", noAplicaAt: null };
    B.datos.fotofficeTask.length = 0;
    B.agregar("fotofficeTask", { ...base, id: "en-respaldo", assigneeUserId: 1 });
    B.agregar("fotofficeTask", { ...base, id: "sin-nadie", assigneeUserId: null });
    B.agregar("fotofficeTask", { ...base, id: "de-otra", assigneeUserId: 997 });
    expect(await cambiarRol(CTX, "ESTUDIO", 1123)).toEqual({ ok: true });
    expect(tarea("en-respaldo").assigneeUserId).toBe(1123);
    expect(tarea("sin-nadie").assigneeUserId).toBe(1123);
    expect(tarea("de-otra").assigneeUserId).toBe(997);
  });

  it("dejar el rol sin nadie no toca las tareas", async () => {
    expect(await cambiarRol(CTX, "POSTVENTA", null)).toEqual({ ok: true });
    expect((await leerAjustesMiDia(WS)).roles.POSTVENTA).toBeNull();
    expect(tarea("abierta").assigneeUserId).toBe(997);
  });

  it("rechaza un rol desconocido y una persona de otro espacio", async () => {
    expect(await cambiarRol(CTX, "VENDEDORA", 1123)).toEqual({ ok: false, error: "Ese rol no existe." });
    expect(await cambiarRol(CTX, "POSTVENTA", 555)).toEqual({ ok: false, error: "Esa persona no es del equipo." });
    expect(tarea("abierta").assigneeUserId).toBe(997);
  });
});

describe("guardarTareaFija y listarTareasFijas", () => {
  const valida = { title: "Pagarle a Eve", diaSemana: 4, horaMin: 900, desde: "2026-12-22", rol: "PERSONA", rolUserId: 1, activa: true };

  it("una tarea fija con horaMin = 1440 se rechaza con «La hora no es válida.»", async () => {
    expect(await guardarTareaFija(CTX, { ...valida, horaMin: 1440 })).toEqual({ ok: false, error: "La hora no es válida." });
    expect(B.datos.fotofficeTareaFija).toHaveLength(0);
  });

  it.each([
    [{ title: "  " }, "Escribí qué hay que hacer."],
    [{ title: "x".repeat(201) }, "El título puede tener hasta 200 caracteres."],
    [{ diaSemana: 7 }, "El día no es válido."],
    [{ horaMin: -1 }, "La hora no es válida."],
    [{ desde: "2026-02-30" }, "La fecha de inicio no es válida."],
    [{ rol: "VENDEDORA" }, "Elegí quién la hace: postventa, estudio o una persona."],
    [{ rol: "PERSONA", rolUserId: null }, "Elegí la persona que la hace."],
    [{ rol: "PERSONA", rolUserId: 555 }, "Esa persona no es del equipo."],
  ])("rechaza %o", async (cambio, error) => {
    expect(await guardarTareaFija(CTX, { ...valida, ...cambio })).toEqual({ ok: false, error });
  });

  it("da de alta, edita y pausa; con rol de equipo no guarda persona", async () => {
    expect(await guardarTareaFija(CTX, valida)).toEqual({ ok: true });
    const [creada] = await listarTareasFijas(WS);
    expect(creada).toMatchObject({ title: "Pagarle a Eve", diaSemana: 4, horaMin: 900, desde: "2026-12-22", rol: "PERSONA", rolUserId: 1, activa: true });

    await guardarTareaFija(CTX, { ...valida, id: creada.id, title: "Pagarle a Eve (viernes)", rol: "POSTVENTA", rolUserId: 1, activa: false });
    const lista = await listarTareasFijas(WS);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ id: creada.id, title: "Pagarle a Eve (viernes)", rol: "POSTVENTA", rolUserId: null, activa: false });
  });

  it("no edita una tarea fija de otro espacio", async () => {
    B.agregar("fotofficeTareaFija", { id: "ajena", workspaceId: "ws-otro", title: "Ajena", diaSemana: 0, horaMin: 600, desde: new Date("2026-12-01T00:00:00.000Z") });
    expect(await guardarTareaFija(CTX, { ...valida, id: "ajena" })).toEqual({ ok: false, error: "Esa tarea fija no existe." });
    expect(B.datos.fotofficeTareaFija.find((f) => f.id === "ajena")!.title).toBe("Ajena");
    expect(await listarTareasFijas(WS)).toEqual([]);
  });
});

describe("agentesVigentes", () => {
  it("sólo con el interruptor de agentes Y «Mi día» encendido (con su fecha)", () => {
    const base = { encendido: true, encendidoDesde: "2026-12-20", agentesEncendido: true };
    expect(agentesVigentes(base)).toBe(true);
    expect(agentesVigentes({ ...base, agentesEncendido: false })).toBe(false);
    expect(agentesVigentes({ ...base, encendido: false })).toBe(false);
    expect(agentesVigentes({ ...base, encendidoDesde: null })).toBe(false);
  });
});
