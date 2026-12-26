import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
const { armarPendientes, armarTrabajo } = await import("./armar");

const WS = "ws-1";
const AHORA = new Date("2027-02-10T12:00:00-03:00");
const [SABI, CAMI] = [995, 997];

function galeria(id: string, proyectoId: string, fotos: { horizontales: number; verticales?: number }, cliente: Record<string, unknown> = {}, nombre = "Sesión") {
  B.agregar("fotofficeGaleria", { id, workspaceId: WS, proyectoId, number: id, name: nombre, status: "PUBLICADA" });
  B.agregar("fotofficeGaleriaCliente", { id: `${id}-c`, workspaceId: WS, galeriaId: id, name: "Ileana", tokenHash: id, status: "EN_REVISION", submittedAt: AHORA, ...cliente });
  const total = fotos.horizontales + (fotos.verticales ?? 0);
  for (let i = 0; i < total; i++) {
    const horizontal = i < fotos.horizontales;
    B.agregar("fotofficeGaleriaFoto", { id: `${id}-f${i}`, workspaceId: WS, galeriaId: id, fileName: `${i}.jpg`, originalKey: `${id}${i}`, status: "LISTA", mediaType: "FOTO", width: horizontal ? 3000 : 2000, height: horizontal ? 2000 : 3000, order: i });
    B.agregar("fotofficeGaleriaSeleccion", { id: `${id}-s${i}`, workspaceId: WS, galeriaClienteId: `${id}-c`, fotoId: `${id}-f${i}` });
  }
}
function sembrar(ajustes: Record<string, unknown> = {}) {
  B.agregar("fotofficeTarjetasAjustes", { workspaceId: WS, encendido: true, circuitId: "cT", aprobadores: [SABI, CAMI], proveedorId: "lab", ...ajustes });
  B.agregar("fotofficeCircuit", { id: "cT", workspaceId: WS, name: "Tarjetas tipo souvenir", kind: "TRABAJO" });
  B.agregar("fotofficeCircuit", { id: "cS", workspaceId: WS, name: "Sesión Fotográfica", kind: "TRABAJO" });
  B.agregar("fotofficeCircuit", { id: "cE", workspaceId: WS, name: "Cobertura", kind: "TRABAJO" });
  const p = { workspaceId: WS, clientId: "cl1", pedidoId: "p1" };
  B.agregar("fotofficeProyecto", { ...p, id: "prT", number: "3", name: "Tarjetas", circuitId: "cT" });
  B.agregar("fotofficeProyecto", { ...p, id: "prS", number: "2", name: "Sesión", circuitId: "cS" });
  B.agregar("fotofficeProyecto", { ...p, id: "prE", number: "1", name: "Fiesta", circuitId: "cE" });
}
const armados = () => B.datos.fotofficeTarjetasArmado;
const tareas = () => B.datos.fotofficeTask;

beforeEach(() => B.vaciar());

describe("armarPendientes", () => {
  it("arma las 10 y crea una tarea obligatoria para cada persona que puede aprobar", async () => {
    sembrar(); galeria("g1", "prS", { horizontales: 30 });
    expect(await armarPendientes(WS, AHORA)).toEqual({ armados: 1, avisos: 0 });
    expect(armados()[0]).toMatchObject({ proyectoId: "prT", galeriaClienteId: "g1-c", estado: "PARA_APROBAR", cantidad: 60, nombre: null });
    expect(armados()[0]!.piezas).toHaveLength(10);
    expect(tareas().map((t) => t.assigneeUserId).sort()).toEqual([SABI, CAMI]);
    expect(tareas()[0]).toMatchObject({ title: "Aprobar las tarjetas souvenir", required: true, journeyId: null, subjectType: "PROYECTO", subjectId: "prT", origenKey: `tarjetas:${armados()[0]!.id}:${SABI}`, dueAt: new Date("2027-02-11T23:59:59.999-03:00") });
  });
  it("una segunda corrida no duplica", async () => {
    sembrar(); galeria("g1", "prS", { horizontales: 12 });
    await armarPendientes(WS, AHORA);
    expect(await armarPendientes(WS, AHORA)).toEqual({ armados: 0, avisos: 0 });
    expect([armados().length, tareas().length]).toEqual([1, 2]);
  });
  it("cierra la tarea de aprobar si el trabajo se mandó por otro lado o se cerró, y deja las demás", async () => {
    sembrar(); galeria("g1", "prS", { horizontales: 12 });
    await armarPendientes(WS, AHORA);
    await armarPendientes(WS, AHORA);
    expect(tareas().every((t) => t.noAplicaAt === null)).toBe(true);
    const p = B.datos.fotofficeProyecto.find((x) => x.id === "prT")!;
    p.proveedorEnviadoAt = AHORA;
    await armarPendientes(WS, AHORA);
    expect(tareas().every((t) => t.noAplicaAt instanceof Date)).toBe(true);
    for (const t of tareas()) t.noAplicaAt = null;
    p.proveedorEnviadoAt = null;
    B.agregar("fotofficeJourney", { id: "j", workspaceId: WS, circuitId: "cT", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "prT", closedAt: AHORA });
    await armarPendientes(WS, AHORA);
    expect(tareas().every((t) => t.noAplicaAt instanceof Date)).toBe(true);
  });
  it("apagado o sin ajustes no hace nada", async () => {
    sembrar({ encendido: false }); galeria("g1", "prS", { horizontales: 12 });
    expect(await armarPendientes(WS, AHORA)).toEqual({ armados: 0, avisos: 0 });
    expect(await armarPendientes("otro", AHORA)).toEqual({ armados: 0, avisos: 0 });
    expect(armados()).toHaveLength(0);
  });
  it("si hay dos galerías con selección usa la de la sesión", async () => {
    sembrar(); galeria("gE", "prE", { horizontales: 12 }); galeria("gS", "prS", { horizontales: 12 }, { submittedAt: new Date("2027-01-01T12:00:00Z") });
    await armarPendientes(WS, AHORA);
    expect(armados()[0]!.galeriaClienteId).toBe("gS-c");
  });
  it("con 9 fotos no arma y deja una sola nota", async () => {
    sembrar(); galeria("g1", "prS", { horizontales: 9 });
    expect(await armarPendientes(WS, AHORA)).toEqual({ armados: 0, avisos: 1 });
    expect(await armarPendientes(WS, AHORA)).toEqual({ armados: 0, avisos: 0 });
    expect(B.datos.fotofficeProyectoNota).toHaveLength(1);
    expect(String(B.datos.fotofficeProyectoNota[0]!.body)).toContain("al menos 10 fotos");
  });
  it("no toma una selección sin enviar o revocada", async () => {
    sembrar(); galeria("g1", "prS", { horizontales: 12 }, { status: "EN_PROGRESO" }); galeria("g2", "prS", { horizontales: 12 }, { revokedAt: AHORA });
    expect(await armarPendientes(WS, AHORA)).toEqual({ armados: 0, avisos: 0 });
  });
  it("no toca un trabajo ya enviado, suspendido, para revisar o cerrado", async () => {
    for (const cambio of [{ proveedorEnviadoAt: AHORA }, { suspendedAt: AHORA }, { revisarDesde: AHORA }]) {
      B.vaciar(); sembrar(); galeria("g1", "prS", { horizontales: 12 });
      Object.assign(B.datos.fotofficeProyecto.find((p) => p.id === "prT")!, cambio);
      expect((await armarPendientes(WS, AHORA)).armados).toBe(0);
    }
    B.vaciar(); sembrar(); galeria("g1", "prS", { horizontales: 12 });
    B.agregar("fotofficeJourney", { id: "j", workspaceId: WS, circuitId: "cT", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "prT", closedAt: AHORA });
    expect((await armarPendientes(WS, AHORA)).armados).toBe(0);
  });
  it("propone el nombre del cuestionario y, si no hay, el de la galería; nunca el del contacto", async () => {
    sembrar(); galeria("g1", "prS", { horizontales: 12 }, {}, "Sesión de Uma XV");
    await armarPendientes(WS, AHORA);
    expect(armados()[0]!.nombre).toBe("Uma");
    B.vaciar(); sembrar(); galeria("g1", "prS", { horizontales: 12 }, {}, "Sesión de Uma XV");
    B.agregar("fotofficeCuestionarioEnvio", { id: "q", workspaceId: WS, cuestionarioId: "x", clientId: "cl1", token: "t", estado: "RESPONDIDO", respondidoEn: AHORA, respuestas: [{ preguntaId: "nombre", etiqueta: "Nombre", seccion: "Datos de la quinceañera", valor: "Uma Luz" }] });
    await armarPendientes(WS, AHORA);
    expect(armados()[0]!.nombre).toBe("Uma Luz");
  });
});

describe("armarTrabajo (a mano)", () => {
  it("dice por qué no se puede", async () => {
    sembrar();
    expect(await armarTrabajo(WS, "prT", AHORA)).toEqual({ ok: false, error: "Todavía no hay una selección enviada por el cliente en este pedido." });
    expect(await armarTrabajo(WS, "prS", AHORA)).toMatchObject({ ok: false });
    expect(await armarTrabajo("otro", "prT", AHORA)).toMatchObject({ ok: false });
  });
});
