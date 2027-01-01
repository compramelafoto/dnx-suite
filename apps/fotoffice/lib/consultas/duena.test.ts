import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ nivel: vi.fn(async (_userId: number) => true) }));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: (userId: number) => H.nivel(userId) }));

const { devolverPresupuestosSinPedido } = await import("../bandeja/ventas/presupuestos-del-cliente");
const { MENSAJES_DUENA, consultaAbiertaDelCliente, duenaDe, ponerDuenaEn, puedeSerDuena } = await import("./duena");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const DB = B.prisma as any;

const DUENO = 1;
const poner = (leadId: string, userId: number | null) => DB.$transaction((tx: never) => ponerDuenaEn(tx, "w1", leadId, userId));
const fila = (tabla: keyof typeof B.datos, id: string) => B.datos[tabla].find((f) => f.id === id)!;

function consulta(leadId: string, p: { clientId?: string; status?: string; vendedoraUserId?: number | null; createdAt?: Date; workspaceId?: string } = {}) {
  const workspaceId = p.workspaceId ?? "w1";
  B.agregar("serviceSalesLead", { id: leadId, workspaceId, status: p.status ?? "QUOTED" });
  B.agregar("fotofficeConsulta", {
    id: `consulta-${leadId}`, workspaceId, leadId, clientId: p.clientId ?? "c1",
    vendedoraUserId: p.vendedoraUserId ?? null, createdAt: p.createdAt ?? new Date("2026-12-01T12:00:00.000Z"),
  });
}

function presupuesto(id: string, consultaLeadId: string, p: Record<string, unknown> = {}) {
  B.agregar("fotofficePresupuesto", { id, workspaceId: "w1", consultaLeadId, clientId: "c1", status: "VISTO", vendedorUserId: null, ownerUserId: 50, ...p });
}

beforeEach(() => {
  B.vaciar();
  H.nivel.mockReset();
  H.nivel.mockResolvedValue(true);
  B.agregar("workspaceMembership", { workspaceId: "w1", userId: DUENO, role: "WORKSPACE_OWNER" });
  for (const userId of [995, 997]) B.agregar("workspaceMembership", { workspaceId: "w1", userId, role: "STAFF" });
});

describe("MENSAJES_DUENA", () => {
  it("tiene los textos del encargo", () => {
    expect(MENSAJES_DUENA.noPuede).toBe("Esa persona no puede vender consultas.");
    expect(MENSAJES_DUENA.yaTiene).toBe("Esta consulta ya la tiene <nombre>.");
    expect(MENSAJES_DUENA.noExiste).toBe("No encontré esa consulta.");
    expect(MENSAJES_DUENA.cerrada).toBe("La consulta ya está cerrada.");
  });
});

describe("puedeSerDuena", () => {
  it("alguien del equipo con permiso de Consultas puede", async () => {
    expect(await puedeSerDuena("w1", 995)).toBe(true);
  });

  it("el dueño del espacio no puede", async () => {
    expect(await puedeSerDuena("w1", DUENO)).toBe(false);
  });

  it("sin permiso de Consultas o fuera del equipo no puede", async () => {
    H.nivel.mockResolvedValue(false);
    expect(await puedeSerDuena("w1", 995)).toBe(false);
    H.nivel.mockResolvedValue(true);
    expect(await puedeSerDuena("w1", 123)).toBe(false);
  });
});

describe("duenaDe", () => {
  it("devuelve la dueña de la consulta", async () => {
    consulta("a", { vendedoraUserId: 995 });
    expect(await duenaDe(DB, "w1", "a")).toBe(995);
  });

  it("null si no tiene, si no existe o si es de otro espacio", async () => {
    consulta("a");
    consulta("z", { workspaceId: "w2", vendedoraUserId: 995 });
    expect(await duenaDe(DB, "w1", "a")).toBeNull();
    expect(await duenaDe(DB, "w1", "nada")).toBeNull();
    expect(await duenaDe(DB, "w1", "z")).toBeNull();
  });

  it("una consulta a nombre del dueño del espacio cuenta como sin dueña", async () => {
    consulta("a", { vendedoraUserId: DUENO });
    expect(await duenaDe(DB, "w1", "a")).toBeNull();
  });
});

describe("consultaAbiertaDelCliente", () => {
  it("la abierta más reciente del cliente; las cerradas y las ajenas no cuentan", async () => {
    consulta("vieja", { status: "NEW", createdAt: new Date("2026-11-01T00:00:00Z") });
    consulta("nueva", { status: "INTERESTED", createdAt: new Date("2026-12-10T00:00:00Z") });
    consulta("ganada", { status: "WON", createdAt: new Date("2026-12-20T00:00:00Z") });
    consulta("ajena", { clientId: "c2", createdAt: new Date("2026-12-25T00:00:00Z") });
    expect(await consultaAbiertaDelCliente(DB, "w1", "c1")).toBe("nueva");
  });

  it("null si no hay ninguna abierta", async () => {
    consulta("perdida", { status: "LOST" });
    expect(await consultaAbiertaDelCliente(DB, "w1", "c1")).toBeNull();
  });
});

describe("ponerDuenaEn", () => {
  beforeEach(() => {
    consulta("a");
    consulta("b");
  });

  it("escribe la dueña y sólo cambia la vendedora de los presupuestos de esa consulta", async () => {
    presupuesto("pa", "a");
    presupuesto("pb", "b");
    expect(await poner("a", 995)).toEqual({ presupuestos: 1 });
    expect(fila("fotofficeConsulta", "consulta-a").vendedoraUserId).toBe(995);
    expect(fila("fotofficeConsulta", "consulta-b").vendedoraUserId).toBeNull();
    expect(fila("fotofficePresupuesto", "pa").vendedorUserId).toBe(995);
    expect(fila("fotofficePresupuesto", "pa").ownerUserId).toBe(50);
    expect(fila("fotofficePresupuesto", "pb").vendedorUserId).toBeNull();
  });

  it("pisa a la vendedora anterior, pero no toca aceptados, rechazados ni los que tienen pedido", async () => {
    presupuesto("otra", "a", { vendedorUserId: 997, status: "ENVIADO" });
    presupuesto("aceptado", "a", { vendedorUserId: 997, status: "ACEPTADO" });
    presupuesto("rechazado", "a", { vendedorUserId: 997, status: "RECHAZADO" });
    presupuesto("con-pedido", "a", { vendedorUserId: 997 });
    B.agregar("fotofficePedido", { id: "ped-1", workspaceId: "w1", presupuestoId: "con-pedido", vendedorUserId: 997 });
    expect(await poner("a", 995)).toEqual({ presupuestos: 1 });
    expect(fila("fotofficePresupuesto", "otra").vendedorUserId).toBe(995);
    for (const id of ["aceptado", "rechazado", "con-pedido"]) expect(fila("fotofficePresupuesto", id).vendedorUserId).toBe(997);
    expect(fila("fotofficePedido", "ped-1").vendedorUserId).toBe(997);
  });

  it("con null deja la consulta y sus presupuestos sin vendedora", async () => {
    presupuesto("pa", "a", { vendedorUserId: 997 });
    expect(await poner("a", null)).toEqual({ presupuestos: 1 });
    expect(fila("fotofficePresupuesto", "pa").vendedorUserId).toBeNull();
  });

  it("el chat del cliente sólo gana la vendedora: sigue en BOT y sin asignado", async () => {
    const pausa = new Date("2027-01-01T00:00:00Z");
    B.agregar("fotofficeWaChat", { id: "chat", workspaceId: "w1", waId: "5493", clientId: "c1", estado: "BOT", botPausadoHasta: pausa, ultimoMensajeEn: new Date() });
    B.agregar("fotofficeWaChat", { id: "de-otro", workspaceId: "w1", waId: "5494", clientId: "c2", ultimoMensajeEn: new Date() });
    await poner("a", 995);
    expect(fila("fotofficeWaChat", "chat")).toMatchObject({ estado: "BOT", asignadoUserId: null, botPausadoHasta: pausa, vendedorUserId: 995 });
    expect(fila("fotofficeWaChat", "de-otro").vendedorUserId ?? null).toBeNull();
  });

  it("un chat con toma activa no se toca", async () => {
    B.agregar("fotofficeWaChat", { id: "tomado", workspaceId: "w1", waId: "5493", clientId: "c1", estado: "HUMANO", asignadoUserId: 997, vendedorUserId: 997, tomadoEn: new Date(), ultimoMensajeEn: new Date() });
    await poner("a", 995);
    expect(fila("fotofficeWaChat", "tomado")).toMatchObject({ estado: "HUMANO", asignadoUserId: 997, vendedorUserId: 997 });
  });

  it("sólo los chats de WhatsApp ganan la vendedora", async () => {
    B.agregar("fotofficeWaChat", { id: "ig", workspaceId: "w1", canal: "INSTAGRAM", waId: "ig1", clientId: "c1", ultimoMensajeEn: new Date() });
    await poner("a", 995);
    expect(fila("fotofficeWaChat", "ig").vendedorUserId ?? null).toBeNull();
  });

  it("al sacar la dueña, los chats no se tocan", async () => {
    B.agregar("fotofficeWaChat", { id: "chat", workspaceId: "w1", waId: "5493", clientId: "c1", vendedorUserId: 997, ultimoMensajeEn: new Date() });
    await poner("a", null);
    expect(fila("fotofficeWaChat", "chat").vendedorUserId).toBe(997);
  });

  it("si la dueña suelta el chat, los presupuestos de su consulta la conservan como vendedora", async () => {
    presupuesto("pa", "a");
    presupuesto("pb", "b", { vendedorUserId: 995 });
    await poner("a", 995);
    expect(await DB.$transaction((tx: never) => devolverPresupuestosSinPedido(tx, "w1", "c1", 995))).toBe(1);
    expect(fila("fotofficePresupuesto", "pa").vendedorUserId).toBe(995);
    expect(fila("fotofficePresupuesto", "pb").vendedorUserId).toBeNull();
  });

  function seguimiento(id: string, consultaLeadId: string, estado = "PENDIENTE") {
    B.agregar("fotofficeSeguimiento", { id, workspaceId: "w1", consultaLeadId, presupuestoId: "pa", versionId: `v-${id}`, duenaUserId: 997, paso: 1, dia: new Date(), estado });
  }

  it("las propuestas pendientes de la consulta pasan a la dueña nueva", async () => {
    fila("fotofficeConsulta", "consulta-a").vendedoraUserId = 997;
    seguimiento("s1", "a");
    seguimiento("s2", "b");
    seguimiento("s3", "a", "ENVIADA");
    await poner("a", 995);
    expect(fila("fotofficeSeguimiento", "s1")).toMatchObject({ duenaUserId: 995, estado: "PENDIENTE" });
    expect(fila("fotofficeSeguimiento", "s2").duenaUserId).toBe(997);
    expect(fila("fotofficeSeguimiento", "s3").duenaUserId).toBe(997);
  });

  it("una consulta sin dueña que alguien toma: sus propuestas «sin dueña» ya no hacen falta (no pasan a la nueva)", async () => {
    seguimiento("s1", "a");
    seguimiento("s2", "a", "ENVIADA");
    await poner("a", 995);
    expect(fila("fotofficeSeguimiento", "s1")).toMatchObject({ estado: "YA_NO_HACE_FALTA", duenaUserId: 997 });
    expect(fila("fotofficeSeguimiento", "s1").resueltaEn).toBeInstanceOf(Date);
    expect(fila("fotofficeSeguimiento", "s2")).toMatchObject({ estado: "ENVIADA", duenaUserId: 997 });
  });

  it("lo mismo si estaba a nombre del dueño del espacio, o si quien llama ya escribió la dueña y avisa que antes no tenía", async () => {
    fila("fotofficeConsulta", "consulta-a").vendedoraUserId = DUENO;
    seguimiento("s1", "a");
    await poner("a", 995);
    expect(fila("fotofficeSeguimiento", "s1").estado).toBe("YA_NO_HACE_FALTA");
    fila("fotofficeConsulta", "consulta-b").vendedoraUserId = 995;
    seguimiento("s2", "b");
    await DB.$transaction((tx: never) => ponerDuenaEn(tx, "w1", "b", 995, { antes: null }));
    expect(fila("fotofficeSeguimiento", "s2").estado).toBe("YA_NO_HACE_FALTA");
  });

  it("si la consulta queda sin dueña, las pendientes vencen", async () => {
    seguimiento("s1", "a");
    await poner("a", null);
    expect(fila("fotofficeSeguimiento", "s1")).toMatchObject({ estado: "VENCIDA", duenaUserId: 997 });
    expect(fila("fotofficeSeguimiento", "s1").resueltaEn).toBeInstanceOf(Date);
  });

  it("una consulta de otro espacio no se toca", async () => {
    consulta("z", { workspaceId: "w2" });
    B.agregar("fotofficePresupuesto", { id: "pz", workspaceId: "w2", consultaLeadId: "z", clientId: "c1", status: "VISTO", vendedorUserId: null });
    expect(await poner("z", 995)).toEqual({ presupuestos: 0 });
    expect(fila("fotofficeConsulta", "consulta-z").vendedoraUserId).toBeNull();
    expect(fila("fotofficePresupuesto", "pz").vendedorUserId).toBeNull();
  });
});
