import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async () => true }));

const { aplicarReparto, planDeReparto } = await import("./reparto-inicial");

const DUENO = 1;
const AHORA = new Date("2026-12-31T12:00:00.000Z");
const haceDias = (n: number) => new Date(AHORA.getTime() - n * 86_400_000);
const fila = (tabla: keyof typeof B.datos, id: string) => B.datos[tabla].find((f) => f.id === id)!;

function consulta(leadId: string, p: { clientId?: string; status?: string; vendedoraUserId?: number | null; createdAt?: Date; workspaceId?: string } = {}) {
  const workspaceId = p.workspaceId ?? "w1";
  const clientId = p.clientId ?? `cli-${leadId}`;
  B.agregar("client", { id: clientId, workspaceId, firstName: "Ana", lastName: leadId, businessName: null });
  B.agregar("serviceSalesLead", { id: leadId, workspaceId, status: p.status ?? "QUOTED", name: "Lead" });
  B.agregar("fotofficeConsulta", {
    id: `consulta-${leadId}`, workspaceId, leadId, clientId,
    vendedoraUserId: p.vendedoraUserId ?? null, createdAt: p.createdAt ?? haceDias(30),
  });
}

function chat(id: string, clientId: string, p: Record<string, unknown> = {}) {
  B.agregar("fotofficeWaChat", { id, workspaceId: "w1", waId: id, clientId, ultimoMensajeEn: haceDias(1), ...p });
}

const duenaPlaneada = async (leadId: string) => (await planDeReparto("w1", AHORA)).find((f) => f.leadId === leadId);

beforeEach(() => {
  B.vaciar();
  B.agregar("workspaceMembership", { workspaceId: "w1", userId: DUENO, role: "WORKSPACE_OWNER" });
  for (const userId of [995, 997]) B.agregar("workspaceMembership", { workspaceId: "w1", userId, role: "STAFF" });
});

describe("planDeReparto", () => {
  it("chat tomado en la Bandeja: la vendedora del chat", async () => {
    consulta("a");
    chat("ch", "cli-a", { vendedorUserId: 995, tomadoEn: haceDias(2), asignadoUserId: 997 });
    expect(await duenaPlaneada("a")).toEqual({ leadId: "a", cliente: "Ana a", duena: 995, motivo: "CHAT_TOMADO" });
  });

  it("chat resuelto por alguien del equipo: esa persona", async () => {
    consulta("a");
    chat("ch", "cli-a", { estado: "RESUELTO", resueltoPorUserId: 997 });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: 997, motivo: "CHAT_ATENDIDO" });
  });

  it("chat asignado a alguien del equipo: esa persona antes que quien resolvió", async () => {
    consulta("a");
    chat("ch", "cli-a", { asignadoUserId: 995, resueltoPorUserId: 997 });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: 995, motivo: "CHAT_ATENDIDO" });
  });

  it("si quien lo tiene asignado no puede ser dueña, vale quien lo resolvió", async () => {
    consulta("a");
    chat("ch", "cli-a", { asignadoUserId: DUENO, resueltoPorUserId: 997 });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: 997, motivo: "CHAT_ATENDIDO" });
  });

  it("toma de alguien que no puede ser dueña: sigue la regla de atendido", async () => {
    consulta("a");
    chat("ch", "cli-a", { vendedorUserId: 123, tomadoEn: haceDias(2), asignadoUserId: 997 });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: 997, motivo: "CHAT_ATENDIDO" });
  });

  it("vendedora sin toma no cuenta como tomado", async () => {
    consulta("a");
    chat("ch", "cli-a", { vendedorUserId: 995 });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: null, motivo: "DISPONIBLES" });
  });

  it("chat del dueño del espacio o sin chat: a Disponibles", async () => {
    consulta("a");
    chat("ch", "cli-a", { asignadoUserId: DUENO, resueltoPorUserId: DUENO, vendedorUserId: DUENO, tomadoEn: haceDias(2) });
    consulta("b");
    expect(await duenaPlaneada("a")).toMatchObject({ duena: null, motivo: "DISPONIBLES" });
    expect(await duenaPlaneada("b")).toMatchObject({ duena: null, motivo: "DISPONIBLES" });
  });

  it("vale el chat de WhatsApp con el último mensaje más reciente; Instagram no cuenta", async () => {
    consulta("a");
    chat("viejo", "cli-a", { resueltoPorUserId: 995, ultimoMensajeEn: haceDias(20) });
    chat("nuevo", "cli-a", { resueltoPorUserId: 997, ultimoMensajeEn: haceDias(2) });
    chat("ig", "cli-a", { canal: "INSTAGRAM", resueltoPorUserId: 995, ultimoMensajeEn: haceDias(1) });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: 997 });
  });

  it("no aparecen: 91 días, cerradas, con dueña ni de otro espacio", async () => {
    consulta("vieja", { createdAt: haceDias(91) });
    consulta("cerrada", { status: "WON" });
    consulta("con-duena", { vendedoraUserId: 995 });
    consulta("ajena", { workspaceId: "w2" });
    consulta("del-dueno", { vendedoraUserId: DUENO });
    consulta("justa", { createdAt: haceDias(90) });
    expect((await planDeReparto("w1", AHORA)).map((f) => f.leadId).sort()).toEqual(["del-dueno", "justa"]);
  });

  it("toma activa de otra persona en Instagram: la consulta va a esa persona", async () => {
    consulta("a");
    chat("wa", "cli-a", { resueltoPorUserId: 995 });
    chat("ig", "cli-a", { canal: "INSTAGRAM", tomadoEn: haceDias(1), asignadoUserId: 997, vendedorUserId: 997, ultimoMensajeEn: haceDias(3) });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: 997, motivo: "CHAT_TOMADO" });
  });

  it("toma activa de alguien que no puede ser dueña: queda en Disponibles, nunca a otra persona", async () => {
    consulta("a");
    chat("wa", "cli-a", { resueltoPorUserId: 995 });
    chat("ig", "cli-a", { canal: "INSTAGRAM", tomadoEn: haceDias(1), asignadoUserId: DUENO, vendedorUserId: DUENO });
    expect(await duenaPlaneada("a")).toMatchObject({ duena: null, motivo: "DISPONIBLES" });
  });

  it("no escribe nada", async () => {
    consulta("a");
    chat("ch", "cli-a", { resueltoPorUserId: 997 });
    const antes = JSON.stringify(B.datos);
    await planDeReparto("w1", AHORA);
    expect(JSON.stringify(B.datos)).toBe(antes);
  });
});

describe("aplicarReparto", () => {
  it("pone la dueña y la vendedora de los presupuestos abiertos; no toca Disponibles", async () => {
    consulta("a");
    chat("ch", "cli-a", { resueltoPorUserId: 997 });
    consulta("b");
    B.agregar("fotofficePresupuesto", { id: "pa", workspaceId: "w1", consultaLeadId: "a", clientId: "cli-a", status: "VISTO", vendedorUserId: null });
    B.agregar("fotofficePresupuesto", { id: "pa-ok", workspaceId: "w1", consultaLeadId: "a", clientId: "cli-a", status: "ACEPTADO", vendedorUserId: null });
    B.agregar("fotofficePresupuesto", { id: "pb", workspaceId: "w1", consultaLeadId: "b", clientId: "cli-b", status: "VISTO", vendedorUserId: null });

    expect(await aplicarReparto("w1", await planDeReparto("w1", AHORA))).toEqual({ asignadas: 1 });
    expect(fila("fotofficeConsulta", "consulta-a").vendedoraUserId).toBe(997);
    expect(fila("fotofficeConsulta", "consulta-b").vendedoraUserId).toBeNull();
    expect(fila("fotofficePresupuesto", "pa").vendedorUserId).toBe(997);
    expect(fila("fotofficePresupuesto", "pa-ok").vendedorUserId).toBeNull();
    expect(fila("fotofficePresupuesto", "pb").vendedorUserId).toBeNull();
  });

  it("al poner la dueña saca de Disponibles de la Bandeja el chat del cliente, como «Me la quedo»", async () => {
    consulta("a");
    B.agregar("user", { id: 997, name: "Sabi" });
    chat("ch", "cli-a", { resueltoPorUserId: 997, estado: "BOT", motivoPase: "EVENTO", asignadoUserId: null });
    expect(await aplicarReparto("w1", await planDeReparto("w1", AHORA))).toEqual({ asignadas: 1 });
    expect(fila("fotofficeWaChat", "ch")).toMatchObject({ vendedorUserId: 997, motivoPase: null, estado: "BOT" });
    expect(B.datos.fotofficeWaMensaje.filter((m) => m.direccion === "SISTEMA").map((m) => m.texto)).toEqual([
      "La consulta quedó a nombre de Sabi (reparto inicial)",
    ]);
  });

  it("si entre el plan y la escritura otra persona tomó el chat (cualquier canal), no se la asigna a otra", async () => {
    consulta("a");
    chat("wa", "cli-a", { resueltoPorUserId: 995 });
    const filas = await planDeReparto("w1", AHORA);
    expect(filas[0]).toMatchObject({ duena: 995 });
    chat("ig", "cli-a", { canal: "INSTAGRAM", tomadoEn: haceDias(0), asignadoUserId: 997, vendedorUserId: 997 });
    expect(await aplicarReparto("w1", filas)).toEqual({ asignadas: 0 });
    expect(fila("fotofficeConsulta", "consulta-a").vendedoraUserId).toBeNull();
  });

  it("saltea la que entre el plan y la escritura consiguió dueña o se cerró", async () => {
    consulta("a");
    consulta("b");
    const filas = [
      { leadId: "a", cliente: "Ana a", duena: 997, motivo: "CHAT_ATENDIDO" as const },
      { leadId: "b", cliente: "Ana b", duena: 997, motivo: "CHAT_ATENDIDO" as const },
      { leadId: "no-existe", cliente: "Nadie", duena: 997, motivo: "CHAT_ATENDIDO" as const },
    ];
    fila("fotofficeConsulta", "consulta-a").vendedoraUserId = 995;
    fila("serviceSalesLead", "b").status = "LOST";
    expect(await aplicarReparto("w1", filas)).toEqual({ asignadas: 0 });
    expect(fila("fotofficeConsulta", "consulta-a").vendedoraUserId).toBe(995);
    expect(fila("fotofficeConsulta", "consulta-b").vendedoraUserId).toBeNull();
  });
});
