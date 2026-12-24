import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/communications/load-workspace-sender", () => ({ loadWorkspaceSender: async () => null }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: async () => ({ status: "SENT" }) }));

process.env.PRESUPUESTO_TOKEN_SECRET = "clave-de-prueba";
const { enviarEnlacesParaAgendar, HECHO_ENLACE, HECHO_RECORDATORIO } = await import("./enviar-enlaces");

const WS = "ws-1";
const ar = (s: string) => new Date(`${s}-03:00`);
const AHORA = ar("2026-12-26T10:00:00");

type Correo = { to: string; subject: string; text: string; idempotencyKey?: string };
function cartero(estado: "SENT" | "FAILED" = "SENT") {
  const enviados: Correo[] = [];
  const mandar = vi.fn(async (m: Correo) => {
    enviados.push(m);
    return { status: estado } as never;
  });
  return { enviados, mandar: mandar as never };
}

/** Sesión pre-XV (fiesta 20/03/2027) creada el 25/12, cliente con correo. */
function sembrar(over: { recorrido?: Record<string, unknown>; proyecto?: Record<string, unknown>; cliente?: Record<string, unknown> } = {}) {
  B.agregar("fotofficeWorkspaceBranding", { id: "b1", workspaceId: WS, publicSlug: "dnx-estudio", commercialName: "DNX Estudio", whatsapp: "3415550000", logoUrl: "https://cdn.test/logo.png" });
  B.agregar("fotofficeCircuit", { id: "c1", workspaceId: WS, name: "Sesión", kind: "TRABAJO" });
  B.agregar("fotofficeStage", { id: "s1", circuitId: "c1", name: "Preparar", order: 0 });
  B.agregar("fotofficeStageTaskTemplate", { id: "t1", stageId: "s1", title: "Recordar", days: 12, order: 0, ancla: "CITA" });
  B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Lucre", email: "lucre@x.com", ...over.cliente });
  B.agregar("fotofficeProyecto", { id: "pr1", workspaceId: WS, number: "1", name: "Sesión", clientId: "cl1", circuitId: "c1", eventDate: new Date("2027-03-20T00:00:00.000Z"), ...over.proyecto });
  B.agregar("fotofficeJourney", {
    id: "j1", workspaceId: WS, circuitId: "c1", kind: "TRABAJO", subjectType: "PROYECTO", subjectId: "pr1", stageId: "s1",
    createdAt: ar("2026-12-25T10:00:00"), closedAt: null, ...over.recorrido,
  });
}

beforeEach(() => B.vaciar());

describe("correo para agendar la sesión", () => {
  it("manda el enlace una vez, con el tope, y lo marca en el recorrido", async () => {
    sembrar();
    const c = cartero();
    expect(await enviarEnlacesParaAgendar(WS, AHORA, c.mandar)).toEqual({ enviados: 1, fallidos: 0 });
    expect(c.enviados[0]).toMatchObject({ to: "lucre@x.com", subject: "Agendá tu sesión de fotos · DNX Estudio", idempotencyKey: `agendar-sesion:j1:${HECHO_ENLACE}` });
    expect(c.enviados[0].text).toContain("¡Hola Lucre!");
    expect(c.enviados[0].text).toContain("hasta el domingo, 7 de marzo");
    expect(c.enviados[0].text).toMatch(/\/w\/dnx-estudio\/turnos\?trabajo=pr1\./);
    expect(c.enviados[0].text).toContain("WhatsApp 3415550000");
    expect((c.enviados[0] as Correo & { html: string }).html).toContain('<img src="https://cdn.test/logo.png" alt="DNX Estudio"');
    expect(B.datos.fotofficeProcessedEvent).toMatchObject([{ journeyId: "j1", event: HECHO_ENLACE }]);
    expect(await enviarEnlacesParaAgendar(WS, AHORA, c.mandar)).toEqual({ enviados: 0, fallidos: 0 });
  });

  it("a los 5 días sin agendar manda un recordatorio, una sola vez", async () => {
    sembrar();
    B.agregar("fotofficeProcessedEvent", { journeyId: "j1", event: HECHO_ENLACE, sourceRef: "correo", createdAt: ar("2026-12-21T09:00:00") });
    const c = cartero();
    expect(await enviarEnlacesParaAgendar(WS, ar("2026-12-26T08:00:00"), c.mandar)).toEqual({ enviados: 0, fallidos: 0 }); // 4 días y 23 h
    expect(await enviarEnlacesParaAgendar(WS, AHORA, c.mandar)).toEqual({ enviados: 1, fallidos: 0 });
    expect(c.enviados[0].subject).toBe("Te esperamos para agendar tu sesión · DNX Estudio");
    expect(await enviarEnlacesParaAgendar(WS, ar("2027-01-10T10:00:00"), c.mandar)).toEqual({ enviados: 0, fallidos: 0 });
    expect(B.datos.fotofficeProcessedEvent.map((h) => h.event).sort()).toEqual([HECHO_ENLACE, HECHO_RECORDATORIO]);
  });

  it("no le escribe si ya agendó, si no tiene correo, si el trabajo es viejo, está cerrado o suspendido, o ya pasó el tope", async () => {
    const casos: Parameters<typeof sembrar>[0][] = [
      { cliente: { email: null } },
      { recorrido: { createdAt: ar("2026-12-20T10:00:00") } },
      { recorrido: { closedAt: new Date() } },
      { proyecto: { suspendedAt: new Date() } },
      { proyecto: { eventDate: new Date("2027-01-05T00:00:00.000Z") } }, // tope 23/12, ya pasó
    ];
    for (const caso of casos) {
      B.vaciar();
      sembrar(caso);
      const c = cartero();
      expect(await enviarEnlacesParaAgendar(WS, AHORA, c.mandar)).toEqual({ enviados: 0, fallidos: 0 });
    }
    B.vaciar();
    sembrar();
    B.agregar("fotofficeCita", { id: "ci1", workspaceId: WS, title: "Sesión", status: "CONFIRMADA", proyectoId: "pr1", startAt: ar("2027-01-15T18:00:00"), endAt: ar("2027-01-15T20:00:00") });
    expect(await enviarEnlacesParaAgendar(WS, AHORA, cartero().mandar)).toEqual({ enviados: 0, fallidos: 0 });
  });

  it("si el correo no sale, borra la marca para reintentar", async () => {
    sembrar();
    expect(await enviarEnlacesParaAgendar(WS, AHORA, cartero("FAILED").mandar)).toEqual({ enviados: 0, fallidos: 1 });
    expect(B.datos.fotofficeProcessedEvent).toHaveLength(0);
    expect(await enviarEnlacesParaAgendar(WS, AHORA, cartero().mandar)).toEqual({ enviados: 1, fallidos: 0 });
  });

  it("un circuito sin tareas desde la cita no manda nada", async () => {
    sembrar();
    B.datos.fotofficeStageTaskTemplate[0].ancla = "EVENTO";
    expect(await enviarEnlacesParaAgendar(WS, AHORA, cartero().mandar)).toEqual({ enviados: 0, fallidos: 0 });
  });
});
