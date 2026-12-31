import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ nivel: vi.fn(async (_userId: number) => true) }));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: (userId: number) => H.nivel(userId) }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));

const { consultasDisponibles, contarDisponibles, tomarConsulta, soltarConsulta } = await import("./disponibles");

const AHORA = new Date("2026-12-31T15:00:00.000Z");
const haceDias = (d: number) => new Date(AHORA.getTime() - d * 86_400_000);
const DUENO = 1;
const CAMI = { workspaceId: "w1", userId: 995 };
const SABI = { workspaceId: "w1", userId: 997 };
const ADMIN = { workspaceId: "w1", userId: 50 };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const DB = B.prisma as any;
const fila = (tabla: keyof typeof B.datos, id: string) => B.datos[tabla].find((f) => f.id === id)!;
const duenaDe = (leadId: string) => fila("fotofficeConsulta", `consulta-${leadId}`).vendedoraUserId;

function consulta(leadId: string, p: { status?: string; vendedoraUserId?: number | null; createdAt?: Date; clientId?: string; workspaceId?: string; eventDate?: Date | null } = {}) {
  const workspaceId = p.workspaceId ?? "w1";
  B.agregar("serviceSalesLead", { id: leadId, workspaceId, name: "Lu Paz", status: p.status ?? "QUOTED", eventDate: p.eventDate ?? null });
  B.agregar("fotofficeConsulta", {
    id: `consulta-${leadId}`, workspaceId, leadId, clientId: p.clientId ?? "c1", categoryId: "cat-1",
    vendedoraUserId: p.vendedoraUserId ?? null, createdAt: p.createdAt ?? haceDias(10),
  });
}

function presupuesto(id: string, consultaLeadId: string, p: Record<string, unknown> = {}) {
  B.agregar("fotofficePresupuesto", { id, workspaceId: "w1", consultaLeadId, clientId: "c1", status: "VISTO", vendedorUserId: null, ownerUserId: 50, ...p });
}

beforeEach(() => {
  B.vaciar();
  H.nivel.mockReset();
  H.nivel.mockResolvedValue(true);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  B.agregar("workspaceMembership", { workspaceId: "w1", userId: DUENO, role: "WORKSPACE_OWNER" });
  B.agregar("workspaceMembership", { workspaceId: "w1", userId: ADMIN.userId, role: "WORKSPACE_ADMIN" });
  for (const userId of [995, 997]) B.agregar("workspaceMembership", { workspaceId: "w1", userId, role: "STAFF" });
  for (const [id, name] of [[995, "Cami"], [997, "Sabi"]] as const) B.agregar("user", { id, name });
  B.agregar("client", { id: "c1", workspaceId: "w1", firstName: "Lu", lastName: "Paz" });
  B.agregar("fotofficeConsultaCategoria", { id: "cat-1", workspaceId: "w1", name: "Boda" });
});

describe("consultasDisponibles", () => {
  it("incluye las sin dueña (o a nombre del dueño) de hasta 90 días; excluye las viejas, cerradas, con dueña y de otro espacio", async () => {
    consulta("libre", { createdAt: haceDias(10), eventDate: new Date("2027-03-20T00:00:00.000Z") });
    consulta("del-dueno", { vendedoraUserId: DUENO, createdAt: haceDias(20) });
    consulta("vieja", { createdAt: haceDias(91) });
    consulta("ganada", { status: "WON" });
    consulta("tomada", { vendedoraUserId: 995 });
    consulta("ajena", { workspaceId: "w2" });
    const r = await consultasDisponibles("w1", AHORA);
    expect(r.map((c) => c.leadId)).toEqual(["libre", "del-dueno"]);
    expect(r[0]).toMatchObject({
      cliente: "Lu Paz", categoria: "Boda", fechaEvento: "2027-03-20T00:00:00.000Z", creadaEn: haceDias(10).toISOString(),
      presupuesto: null, tieneChat: false,
    });
    expect(await contarDisponibles("w1", AHORA)).toBe(2);
  });

  it("trae el presupuesto más reciente (con «vencido»), el número y si tiene chat", async () => {
    consulta("a");
    presupuesto("p-viejo", "a", { status: "BORRADOR", createdAt: haceDias(9) });
    presupuesto("p-nuevo", "a", { status: "ENVIADO", validUntil: new Date("2026-12-20T00:00:00.000Z"), createdAt: haceDias(8) });
    B.agregar("fotofficeRecordNumber", { workspaceId: "w1", entityType: "CONSULTA", entityId: "a", display: "2026-0007" });
    B.agregar("fotofficeWaChat", { workspaceId: "w1", waId: "549341", clientId: "c1" });
    const [c] = await consultasDisponibles("w1", AHORA);
    expect(c).toMatchObject({ numero: "2026-0007", presupuesto: { estado: "ENVIADO", vencido: true }, tieneChat: true });
  });
});

describe("tomarConsulta", () => {
  it("la deja a nombre de quien la toma, con sus presupuestos", async () => {
    consulta("a");
    presupuesto("p1", "a");
    expect(await tomarConsulta(CAMI, "a")).toEqual({ ok: true });
    expect(duenaDe("a")).toBe(995);
    expect(fila("fotofficePresupuesto", "p1").vendedorUserId).toBe(995);
    expect(await tomarConsulta(CAMI, "a")).toEqual({ ok: true });
  });

  it("dos personas a la vez: una sola dueña y la otra recibe el aviso", async () => {
    consulta("a");
    // La base en memoria no admite dos transacciones abiertas: se hacen en fila, como con el candado.
    const original = DB.$transaction;
    let cola: Promise<unknown> = Promise.resolve();
    DB.$transaction = (fn: unknown, o: unknown) => {
      const turno = cola.then(() => original(fn, o));
      cola = turno.catch(() => undefined);
      return turno;
    };
    try {
      const r = await Promise.all([tomarConsulta(CAMI, "a"), tomarConsulta(SABI, "a")]);
      expect(r.filter((x) => x.ok)).toHaveLength(1);
      const ganadora = r[0].ok ? "Cami" : "Sabi";
      expect(r.find((x) => !x.ok)).toEqual({ ok: false, error: `Esta consulta ya la tiene ${ganadora}.` });
      expect(duenaDe("a")).toBe(r[0].ok ? 995 : 997);
    } finally {
      DB.$transaction = original;
    }
  });

  it("si otra la tomó justo antes de escribir, no la pisa", async () => {
    consulta("a");
    const original = B.tablas.fotofficeConsulta.updateMany;
    B.tablas.fotofficeConsulta.updateMany = async (a: never) => {
      B.tablas.fotofficeConsulta.updateMany = original;
      fila("fotofficeConsulta", "consulta-a").vendedoraUserId = 997;
      return original(a);
    };
    expect(await tomarConsulta(CAMI, "a")).toEqual({ ok: false, error: "Esta consulta ya la tiene Sabi." });
  });

  it("el chat en Disponibles sale de ahí: queda con la vendedora, sin plazo, con el mismo estado y con la nota", async () => {
    consulta("a");
    B.agregar("fotofficeWaChat", { id: "ch1", workspaceId: "w1", waId: "549341", clientId: "c1", estado: "BOT", motivoPase: "EVENTO", vendedorUserId: null, tomadoEn: null, liberarSiSinRespuestaEn: null, ultimoMensajeEn: AHORA });
    expect(await tomarConsulta(CAMI, "a")).toEqual({ ok: true });
    expect(fila("fotofficeWaChat", "ch1")).toMatchObject({ estado: "BOT", vendedorUserId: 995, motivoPase: null, liberarSiSinRespuestaEn: null, asignadoUserId: null, tomadoEn: null });
    expect(B.datos.fotofficeWaMensaje).toHaveLength(1);
    expect(B.datos.fotofficeWaMensaje[0]).toMatchObject({ chatId: "ch1", direccion: "SISTEMA", texto: "Cami tomó la consulta desde Consultas", autorUserId: 995 });
  });

  it("no toca un chat que ya atiende una persona", async () => {
    consulta("a");
    B.agregar("fotofficeWaChat", { id: "ch1", workspaceId: "w1", waId: "549341", clientId: "c1", estado: "HUMANO", motivoPase: "EVENTO", asignadoUserId: 997, vendedorUserId: 997, tomadoEn: AHORA });
    await tomarConsulta(CAMI, "a");
    expect(fila("fotofficeWaChat", "ch1")).toMatchObject({ asignadoUserId: 997, vendedorUserId: 997, motivoPase: "EVENTO" });
    expect(B.datos.fotofficeWaMensaje).toHaveLength(0);
  });

  it("el dueño del espacio no puede; una inexistente o cerrada tampoco se toma", async () => {
    consulta("a");
    consulta("g", { status: "LOST" });
    expect(await tomarConsulta({ workspaceId: "w1", userId: DUENO }, "a")).toEqual({ ok: false, error: "Esa persona no puede vender consultas." });
    expect(await tomarConsulta(CAMI, "nada")).toEqual({ ok: false, error: "No encontré esa consulta." });
    expect(await tomarConsulta(CAMI, "g")).toEqual({ ok: false, error: "La consulta ya está cerrada." });
    expect(duenaDe("a")).toBeNull();
  });
});

describe("soltarConsulta", () => {
  it.each([["la dueña", CAMI], ["el dueño del espacio", { workspaceId: "w1", userId: DUENO }], ["un administrador", ADMIN]])("la suelta %s", async (_n, ctx) => {
    consulta("a", { vendedoraUserId: 995 });
    presupuesto("p1", "a", { vendedorUserId: 995 });
    expect(await soltarConsulta(ctx, "a")).toEqual({ ok: true });
    expect(duenaDe("a")).toBeNull();
    expect(fila("fotofficePresupuesto", "p1").vendedorUserId).toBeNull();
  });

  it("otra persona del equipo no puede", async () => {
    consulta("a", { vendedoraUserId: 995 });
    expect(await soltarConsulta(SABI, "a")).toMatchObject({ ok: false });
    expect(duenaDe("a")).toBe(995);
  });

  it("una cerrada no se suelta", async () => {
    consulta("g", { status: "WON", vendedoraUserId: 995 });
    expect(await soltarConsulta(CAMI, "g")).toEqual({ ok: false, error: "La consulta ya está cerrada." });
    expect(duenaDe("g")).toBe(995);
  });
});
