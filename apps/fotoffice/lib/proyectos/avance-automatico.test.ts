import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("@/lib/circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const enviar = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: enviar }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn() }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: vi.fn() }));
vi.mock("@/lib/listado/acceso", () => ({ etiquetaDeUsuario: vi.fn() }));
vi.mock("@/lib/circuitos/semillas/asegurar", () => ({ asegurarCircuitos: vi.fn() }));

const A = await import("./avance-automatico");

const AHORA = new Date("2026-12-04T15:00:00.000Z");
const DEPS = { enviar, appOrigin: "https://fotoffice.test", moduloEncendido: async () => true };

function proyecto(id: string, circuitId: string, stageId: string, extra: Record<string, unknown> = {}) {
  B.agregar("fotofficeProyecto", {
    id, workspaceId: "ws-1", number: id, name: `Trabajo ${id}`, clientId: "cl-1", circuitId,
    baseDate: new Date("2026-11-01"), ownerUserId: 7, pedidoId: "ped-1", suspendedAt: null, revisarDesde: null, ...extra,
  });
  B.agregar("fotofficeJourney", {
    id: `j-${id}`, workspaceId: "ws-1", circuitId, kind: "TRABAJO", subjectType: "PROYECTO", subjectId: id,
    stageId, ownerUserId: 7, closedAt: null, enteredStageAt: new Date("2026-11-01"), createdAt: new Date("2026-11-01"),
  });
}

const etapaDe = (id: string) => B.datos.fotofficeJourney.find((j) => j.subjectId === id)!.stageId;

beforeEach(() => {
  B.vaciar();
  enviar.mockReset();
  enviar.mockResolvedValue({ status: "SENT" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  B.agregar("workspaceMembership", { id: "m7", userId: 7, workspaceId: "ws-1", role: "STAFF" });
  B.agregar("workspaceMembership", { id: "m20", userId: 20, workspaceId: "ws-1", role: "STAFF" });
  B.agregar("user", { id: 7, name: "Dani", email: "dani@example.com" });
  B.agregar("user", { id: 20, name: "Giuli", email: "giuli@example.com" });
  B.agregar("client", { id: "cl-1", workspaceId: "ws-1", firstName: "Lupe", lastName: "Gómez" });
  // Cobertura: Tomar fotos → Backup → Edición → Publicar galería → Compartir
  B.agregar("fotofficeCircuit", { id: "cob", workspaceId: "ws-1", name: "Cobertura", kind: "TRABAJO", grupo: "EVENTOS" });
  for (const [i, n] of ["Tomar fotos", "Backup", "Edición", "Publicar galería", "Compartir"].entries()) {
    B.agregar("fotofficeStage", { id: `cob${i}`, circuitId: "cob", name: n, order: i, days: 0, color: "gris" });
  }
  // Fotolibro: Esperar selección → Diseño (de Giuli) → Esperar aprobación → Imprimir
  B.agregar("fotofficeCircuit", { id: "lib", workspaceId: "ws-1", name: "Fotolibro", kind: "TRABAJO", grupo: "EVENTOS" });
  for (const [i, n] of ["Esperar selección", "Diseño", "Esperar aprobación", "Imprimir"].entries()) {
    B.agregar("fotofficeStage", { id: `lib${i}`, circuitId: "lib", name: n, order: i, days: 0, color: "gris", responsableUserId: i === 1 ? 20 : null });
  }
  B.agregar("fotofficeStageRule", { stageId: "cob1", event: "EVENTO_REALIZADO" });
  B.agregar("fotofficeStageRule", { stageId: "cob4", event: "GALERIA_PUBLICADA" });
  B.agregar("fotofficeStageRule", { stageId: "lib1", event: "SELECCION_ENVIADA" });
  B.agregar("fotofficeStageRule", { stageId: "lib2", event: "GALERIA_PUBLICADA" });
  B.agregar("fotofficeStageRule", { stageId: "lib3", event: "ALBUM_APROBADO" });
  proyecto("cobertura", "cob", "cob0", { eventDate: new Date("2026-11-30") });
  proyecto("fotolibro", "lib", "lib0");
  B.agregar("fotofficeGaleria", { id: "g-cob", workspaceId: "ws-1", proyectoId: "cobertura", number: "1", name: "Fotos", status: "PUBLICADA" });
});
afterEach(() => vi.useRealTimers());

describe("avanzarPorGaleria", () => {
  it("publicar la galería mueve su trabajo a la etapa con la regla, y no mueve al fotolibro del mismo pedido", async () => {
    const r = await A.avanzarPorGaleria("ws-1", "g-cob", "GALERIA_PUBLICADA", "g-cob", DEPS);
    expect(r.movidos).toEqual(["cobertura"]);
    expect(etapaDe("cobertura")).toBe("cob4");
    expect(etapaDe("fotolibro")).toBe("lib0");
  });

  it("la selección del cliente también mueve el fotolibro del pedido, y a la diseñadora le llega «Te toca»", async () => {
    const r = await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-1", DEPS);
    expect(r.movidos).toEqual(["fotolibro"]);
    expect(etapaDe("fotolibro")).toBe("lib1");
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0]![0]).toMatchObject({ to: "giuli@example.com" });
  });

  it("el mismo hecho dos veces no mueve dos veces", async () => {
    await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-1", DEPS);
    B.datos.fotofficeJourney.find((j) => j.subjectId === "fotolibro")!.stageId = "lib0";
    const r = await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-1", DEPS);
    expect(r.movidos).toEqual([]);
  });

  it("un trabajo suspendido no se mueve solo", async () => {
    B.datos.fotofficeProyecto.find((p) => p.id === "fotolibro")!.suspendedAt = new Date("2026-12-01");
    B.datos.fotofficeProyecto.find((p) => p.id === "cobertura")!.suspendedAt = new Date("2026-12-01");
    expect((await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-1", DEPS)).movidos).toEqual([]);
    expect((await A.avanzarPorGaleria("ws-1", "g-cob", "GALERIA_PUBLICADA", "g-cob", DEPS)).movidos).toEqual([]);
  });

  it("un trabajo «para revisar» con actividad en su galería vuelve al tablero y avanza", async () => {
    B.datos.fotofficeProyecto.find((p) => p.id === "cobertura")!.revisarDesde = new Date("2026-12-01");
    B.datos.fotofficeProyecto.find((p) => p.id === "fotolibro")!.revisarDesde = new Date("2026-12-01");
    const r = await A.avanzarPorGaleria("ws-1", "g-cob", "GALERIA_PUBLICADA", "g-cob", DEPS);
    expect(r.movidos).toEqual(["cobertura"]);
    expect(etapaDe("cobertura")).toBe("cob4");
    expect(B.datos.fotofficeProyecto.find((p) => p.id === "cobertura")!.revisarDesde).toBeNull();
    // Publicar no toca al fotolibro: sigue «para revisar».
    expect(B.datos.fotofficeProyecto.find((p) => p.id === "fotolibro")!.revisarDesde).not.toBeNull();
    expect(B.datos.fotofficeJourneyStep.some((s) => s.note === A.NOTA_DESPERTAR)).toBe(true);
    // La selección del cliente despierta y mueve también al fotolibro del pedido.
    expect((await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-1", DEPS)).movidos).toEqual(["fotolibro"]);
    expect(B.datos.fotofficeProyecto.find((p) => p.id === "fotolibro")!.revisarDesde).toBeNull();
  });

  it("con dos fotolibros en el pedido, la selección de la fiesta mueve sólo el de la fiesta", async () => {
    B.datos.fotofficeProyecto.find((p) => p.id === "fotolibro")!.name = "Fotolibro de Evento Fiesta de 15";
    proyecto("libro-sesion", "lib", "lib0", { name: "Fotolibro sesión 15 Años" });
    B.datos.fotofficeGaleria.find((g) => g.id === "g-cob")!.name = "Fiesta XV Alma";
    const r = await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-9", DEPS);
    expect(r.movidos).toEqual(["fotolibro"]);
    expect(etapaDe("libro-sesion")).toBe("lib0");
  });

  it("si no se sabe cuál de los dos fotolibros es, no mueve ninguno", async () => {
    proyecto("libro-2", "lib", "lib0", { name: "Otro fotolibro" });
    B.datos.fotofficeGaleria.find((g) => g.id === "g-cob")!.name = "Alma";
    B.datos.fotofficeProyecto.find((p) => p.id === "cobertura")!.name = "Fotos";
    expect((await A.avanzarPorGaleria("ws-1", "g-cob", "SELECCION_ENVIADA", "gc-9", DEPS)).movidos).toEqual([]);
  });

  it("una galería de otro estudio no mueve nada", async () => {
    expect((await A.avanzarPorGaleria("ws-2", "g-cob", "GALERIA_PUBLICADA", "g-cob", DEPS)).movidos).toEqual([]);
    expect(etapaDe("cobertura")).toBe("cob0");
  });
});

describe("avanzarEventosRealizados", () => {
  it("mueve los trabajos cuyo evento ya pasó, sin mandar un correo por cada uno", async () => {
    proyecto("futuro", "cob", "cob0", { eventDate: new Date("2026-12-20") });
    proyecto("sin-fecha", "cob", "cob0", { eventDate: null });
    proyecto("viejo", "cob", "cob0", { eventDate: new Date("2020-01-01"), revisarDesde: new Date("2026-12-01") });
    const r = await A.avanzarEventosRealizados(AHORA);
    expect(r.movidos).toBe(1);
    expect(etapaDe("cobertura")).toBe("cob1");
    expect(etapaDe("futuro")).toBe("cob0");
    expect(etapaDe("sin-fecha")).toBe("cob0");
    expect(etapaDe("viejo")).toBe("cob0");
    expect(enviar).not.toHaveBeenCalled();
  });

  it("un trabajo que ya recibió el aviso y lo volvieron atrás a mano no se cuenta ni se mueve otra vez", async () => {
    expect((await A.avanzarEventosRealizados(AHORA)).movidos).toBe(1);
    B.datos.fotofficeJourney.find((j) => j.subjectId === "cobertura")!.stageId = "cob0";
    expect(await A.avanzarEventosRealizados(AHORA)).toEqual({ revisados: 0, movidos: 0 });
    expect(etapaDe("cobertura")).toBe("cob0");
  });

  it("no toca los que ya pasaron esa etapa", async () => {
    B.datos.fotofficeJourney.find((j) => j.subjectId === "cobertura")!.stageId = "cob3";
    expect((await A.avanzarEventosRealizados(AHORA)).movidos).toBe(0);
    expect(etapaDe("cobertura")).toBe("cob3");
  });
});

describe("avanzarPorFlux", () => {
  it("DNX FLUX terminó el backup: mueve el trabajo del estudio del dispositivo", async () => {
    B.agregar("fotofficeStageRule", { stageId: "cob2", event: "BACKUP_TERMINADO" });
    const r = await A.avanzarPorFlux("ws-1", "cobertura", "BACKUP_TERMINADO", DEPS);
    expect(r).toEqual({ ok: true, movido: true });
    expect(etapaDe("cobertura")).toBe("cob2");
  });

  it("rechaza un hecho que DNX FLUX no puede mandar y un trabajo de otro estudio", async () => {
    expect(await A.avanzarPorFlux("ws-1", "cobertura", "GALERIA_PUBLICADA", DEPS)).toMatchObject({ ok: false });
    expect(await A.avanzarPorFlux("ws-2", "cobertura", "BACKUP_TERMINADO", DEPS)).toMatchObject({ ok: false });
  });
});
