import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("@/lib/circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const enviar = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: enviar }));

const { moverAFase } = await import("./avance");

const CTX = { workspaceId: "ws-1", userId: 7, userLabel: "Ana", role: "STAFF" };

beforeEach(() => {
  B.vaciar();
  enviar.mockReset();
  B.agregar("workspaceMembership", { id: "m7", userId: 7, workspaceId: "ws-1", role: "STAFF" });
  B.agregar("workspaceMembership", { id: "m20", userId: 20, workspaceId: "ws-1", role: "STAFF" });
  B.agregar("user", { id: 20, name: "Sabi", email: "sabi@example.com" });
  B.agregar("fotofficeCircuit", { id: "ct", workspaceId: "ws-1", name: "Copias", kind: "TRABAJO", isDefault: true });
  B.agregar("fotofficeStage", { id: "e1", circuitId: "ct", name: "Recibido", order: 0, days: 0, color: "gris" });
  B.agregar("fotofficeStage", { id: "e2", circuitId: "ct", name: "Listo", order: 1, days: 0, color: "amarillo", responsableUserId: 20 });
  B.agregar("fotofficeStage", { id: "e3", circuitId: "ct", name: "Entregado", order: 2, days: 0, color: "verde" });
  B.agregar("fotofficeProyecto", { id: "p1", workspaceId: "ws-1", number: "1", name: "Copias", circuitId: "ct", baseDate: new Date("2026-12-01"), ownerUserId: 7 });
  B.agregar("fotofficeJourney", { id: "j1", workspaceId: "ws-1", circuitId: "ct", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "p1", stageId: "e1", ownerUserId: 7, enteredStageAt: new Date() });
});

describe("moverAFase", () => {
  it("avanza y devuelve quién lo tenía antes, sin mandar correos (los manda la acción, después)", async () => {
    const r = await moverAFase(CTX, "p1", "LISTO", "Llegó.");
    expect(r).toMatchObject({ ok: true, movido: true, etapa: "Listo", journeyId: "j1", antes: 7 });
    expect(B.datos.fotofficeJourney[0]!.ownerUserId).toBe(20);
    expect(enviar).not.toHaveBeenCalled();
  });
});
