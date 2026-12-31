import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("@/lib/circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { avisarTrabajoRecibido, enviarResumenesDelDia } = await import("./avisos-equipo");

/** 04/12/2026 08:00 en Buenos Aires. */
const AHORA = new Date("2026-12-04T11:00:00.000Z");
const finDe = (ymd: string) => new Date(`${ymd}T23:59:59.999-03:00`);

let enviados: { to: string; subject: string; text: string }[] = [];
const deps = {
  enviar: async (m: { to: string; subject: string; text: string }) => {
    enviados.push(m);
    return { status: "SENT" };
  },
  appOrigin: "https://fotoffice.com",
  moduloEncendido: async () => true,
  ahora: () => AHORA,
};

function sembrar() {
  B.agregar("user", { id: 20, name: "Sabi", email: "sabi@example.com" });
  B.agregar("user", { id: 30, name: "Dani", email: "dani@example.com" });
  B.agregar("user", { id: 50, name: "Sin correo", email: null });
  B.agregar("workspaceMembership", { id: "m20", userId: 20, workspaceId: "ws-1", role: "STAFF" });
  B.agregar("workspaceMembership", { id: "m30", userId: 30, workspaceId: "ws-1", role: "WORKSPACE_OWNER" });
  B.agregar("workspaceMembership", { id: "m50", userId: 50, workspaceId: "ws-1", role: "STAFF" });
  B.agregar("client", { id: "c1", workspaceId: "ws-1", firstName: "Sofía", lastName: "Pérez", businessName: null });
  B.agregar("fotofficeCircuit", { id: "ct", workspaceId: "ws-1", name: "XV", kind: "TRABAJO" });
  B.agregar("fotofficeStage", { id: "e1", circuitId: "ct", name: "Edición", order: 0, days: 5 });
  B.agregar("fotofficeProyecto", { id: "p1", workspaceId: "ws-1", number: "2026-0101", name: "XV Sofía", clientId: "c1", circuitId: "ct", baseDate: new Date("2026-12-01") });
  B.agregar("fotofficeProyecto", { id: "p2", workspaceId: "ws-1", number: "2026-0102", name: "Suspendido", clientId: "c1", circuitId: "ct", baseDate: new Date("2026-12-01"), suspendedAt: new Date("2026-12-01") });
  B.agregar("fotofficeJourney", {
    id: "j1", workspaceId: "ws-1", circuitId: "ct", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "p1",
    stageId: "e1", ownerUserId: 20, stageDueAt: finDe("2026-12-10"), enteredStageAt: AHORA,
  });
}

beforeEach(() => {
  B.vaciar();
  sembrar();
  enviados = [];
});

describe("avisarTrabajoRecibido", () => {
  it("le avisa a quien lo recibió, con el trabajo, el cliente, la etapa y el enlace", async () => {
    expect(await avisarTrabajoRecibido({ workspaceId: "ws-1", journeyId: "j1", antes: 30, actorUserId: 30 }, deps)).toBe("ENVIADO");
    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.to).toBe("sabi@example.com");
    expect(enviados[0]!.subject).toBe("Te toca: XV Sofía (Edición)");
    expect(enviados[0]!.text).toContain("Dani te pasó un trabajo.");
    expect(enviados[0]!.text).toContain("Cliente: Sofía Pérez");
    expect(enviados[0]!.text).toContain("https://fotoffice.com/proyectos/p1");
  });
  it("no avisa si no cambió, si se lo pasó a sí misma, ni a quien no tiene correo", async () => {
    expect(await avisarTrabajoRecibido({ workspaceId: "ws-1", journeyId: "j1", antes: 20, actorUserId: 30 }, deps)).toBe("SIN_CAMBIO");
    expect(await avisarTrabajoRecibido({ workspaceId: "ws-1", journeyId: "j1", antes: 30, actorUserId: 20 }, deps)).toBe("MISMA_PERSONA");
    B.datos.fotofficeJourney[0]!.ownerUserId = 50;
    expect(await avisarTrabajoRecibido({ workspaceId: "ws-1", journeyId: "j1", antes: 30, actorUserId: 30 }, deps)).toBe("SIN_CORREO");
    expect(enviados).toHaveLength(0);
  });
  it("con Proyectos apagado o en otro workspace, nada", async () => {
    expect(await avisarTrabajoRecibido({ workspaceId: "ws-1", journeyId: "j1", antes: 30, actorUserId: 30 }, { ...deps, moduloEncendido: async () => false })).toBe("APAGADO");
    expect(await avisarTrabajoRecibido({ workspaceId: "ws-2", journeyId: "j1", antes: 30, actorUserId: 30 }, deps)).toBe("NO_ES_PROYECTO");
    expect(enviados).toHaveLength(0);
  });
});

describe("enviarResumenesDelDia", () => {
  it("un correo por persona con lo atrasado y lo de hoy; nada de suspendidos ni de quien no tiene nada", async () => {
    B.datos.fotofficeJourney[0]!.stageDueAt = finDe("2026-12-02");
    B.agregar("fotofficeJourney", {
      id: "j2", workspaceId: "ws-1", circuitId: "ct", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "p2",
      stageId: "e1", ownerUserId: 30, stageDueAt: finDe("2026-12-01"), enteredStageAt: AHORA,
    });
    B.agregar("fotofficeTask", { id: "t1", workspaceId: "ws-1", journeyId: "j1", subjectType: "PROYECTO", subjectId: "p1", title: "Elegir portada", assigneeUserId: 20, dueAt: finDe("2026-12-04"), doneAt: null });
    const r = await enviarResumenesDelDia(deps);
    expect(r).toEqual({ personas: 1, enviados: 1, fallidos: 0 });
    expect(enviados[0]!.to).toBe("sabi@example.com");
    expect(enviados[0]!.subject).toBe("Tu día en FOTOFFICE: 1 atrasado, 1 vence hoy");
    expect(enviados[0]!.text).toContain("• XV Sofía (Edición) · 2 días de atraso");
    expect(enviados[0]!.text).toContain("• Elegir portada · XV Sofía");
  });
  it("las tareas sin tildar de un trabajo ya cerrado no entran", async () => {
    B.agregar("fotofficeProyecto", { id: "p3", workspaceId: "ws-1", number: "2026-0103", name: "Entregado", clientId: "c1", circuitId: "ct", baseDate: new Date("2026-11-01") });
    B.agregar("fotofficeJourney", {
      id: "j3", workspaceId: "ws-1", circuitId: "ct", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "p3",
      stageId: "e1", ownerUserId: 30, stageDueAt: null, enteredStageAt: AHORA, closedAt: new Date("2026-11-20"), outcome: "TERMINADO",
    });
    B.agregar("fotofficeTask", { id: "t3", workspaceId: "ws-1", journeyId: "j3", subjectType: "PROYECTO", subjectId: "p3", title: "Vieja", assigneeUserId: 30, dueAt: finDe("2026-11-10"), doneAt: null });
    expect(await enviarResumenesDelDia(deps)).toEqual({ personas: 0, enviados: 0, fallidos: 0 });
  });

  it("los trabajos viejos traídos de Alboom que esperan revisión no entran", async () => {
    B.datos.fotofficeJourney[0]!.stageDueAt = finDe("2020-12-02");
    B.datos.fotofficeProyecto.find((p) => p.id === "p1")!.revisarDesde = new Date("2026-12-03");
    B.agregar("fotofficeTask", { id: "t9", workspaceId: "ws-1", journeyId: "j1", subjectType: "PROYECTO", subjectId: "p1", title: "Vieja", assigneeUserId: 20, dueAt: finDe("2020-12-01"), doneAt: null });
    expect(await enviarResumenesDelDia(deps)).toEqual({ personas: 0, enviados: 0, fallidos: 0 });
  });

  it("lo que vence más allá de mañana no manda correo", async () => {
    expect(await enviarResumenesDelDia(deps)).toEqual({ personas: 0, enviados: 0, fallidos: 0 });
    expect(enviados).toHaveLength(0);
  });
});
