import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ conPermiso: new Set<number>() }));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async (userId: number) => H.conPermiso.has(userId) }));

const { agenteSigueLaConsulta, seguimientoEncendido } = await import("./encendido");

const WS = "ws-1";
const DUENA = 995;
const RESP = 997;
const DUENO = 1;
const AHORA = new Date("2027-01-10T13:00:00Z");
const haceDias = (n: number) => new Date(AHORA.getTime() - n * 86_400_000);

function consulta(leadId: string, vendedoraUserId: number | null, creada: Date) {
  B.agregar("fotofficeConsulta", { id: `c-${leadId}`, workspaceId: WS, leadId, clientId: `cl-${leadId}`, vendedoraUserId, createdAt: creada });
}

beforeEach(() => {
  B.vaciar();
  H.conPermiso = new Set([DUENA, RESP]);
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00Z"), respaldoUserId: DUENO, agentesEncendido: true });
  B.agregar("fotofficeAgenteResponsable", { id: "r-seg", workspaceId: WS, agente: "SEGUIMIENTO", userId: RESP, plazoHoras: null });
  for (const [userId, role] of [[DUENA, "WORKSPACE_MEMBER"], [RESP, "WORKSPACE_MEMBER"], [DUENO, "WORKSPACE_OWNER"]] as const) {
    B.agregar("workspaceMembership", { id: `m${userId}`, workspaceId: WS, userId, role });
  }
});

describe("seguimientoEncendido", () => {
  it("con agentes vigentes y responsable de SEGUIMIENTO del equipo: encendido", async () => {
    expect(await seguimientoEncendido(WS)).toBe(true);
  });

  it("con agentes vigentes pero sin responsable de SEGUIMIENTO (aunque haya de otros agentes): apagado", async () => {
    B.datos.fotofficeAgenteResponsable.length = 0;
    B.agregar("fotofficeAgenteResponsable", { id: "r-cob", workspaceId: WS, agente: "COBRANZAS", userId: RESP, plazoHoras: null });
    expect(await seguimientoEncendido(WS)).toBe(false);
  });

  it("con responsable pero los agentes apagados: apagado", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.agentesEncendido = false;
    expect(await seguimientoEncendido(WS)).toBe(false);
  });
});

describe("agenteSigueLaConsulta (mismo criterio que el agente)", () => {
  it("consulta de 10 días con dueña que puede serlo: la sigue", async () => {
    consulta("l1", DUENA, haceDias(10));
    expect(await agenteSigueLaConsulta(WS, "l1", AHORA)).toBe(true);
  });

  it("consulta de 120 días con dueña: no la sigue (el correo automático sale)", async () => {
    consulta("l1", DUENA, haceDias(120));
    expect(await agenteSigueLaConsulta(WS, "l1", AHORA)).toBe(false);
  });

  it("con una dueña que ya no puede serlo: no la sigue", async () => {
    consulta("l3", DUENA, haceDias(10));
    H.conPermiso.delete(DUENA);
    expect(await agenteSigueLaConsulta(WS, "l3", AHORA)).toBe(false);
  });

  it("sin dueña o a nombre del dueño del espacio, con 2 días o más y sin venta tomada: la sigue (seguimiento sin dueña)", async () => {
    consulta("l1", null, haceDias(10));
    consulta("l2", DUENO, haceDias(2));
    consulta("l3", null, haceDias(1));
    consulta("l4", null, haceDias(10));
    B.agregar("fotofficeWaChat", { workspaceId: WS, waId: "1", clientId: "cl-l4", estado: "HUMANO", asignadoUserId: DUENA, vendedorUserId: DUENA, tomadoEn: AHORA });
    expect(await agenteSigueLaConsulta(WS, "l1", AHORA)).toBe(true);
    expect(await agenteSigueLaConsulta(WS, "l2", AHORA)).toBe(true);
    expect(await agenteSigueLaConsulta(WS, "l3", AHORA)).toBe(false);
    expect(await agenteSigueLaConsulta(WS, "l4", AHORA)).toBe(false);
  });

  it("con el agente apagado (sin responsable de SEGUIMIENTO): no la sigue", async () => {
    B.datos.fotofficeAgenteResponsable.length = 0;
    consulta("l1", DUENA, haceDias(10));
    expect(await agenteSigueLaConsulta(WS, "l1", AHORA)).toBe(false);
  });
});
