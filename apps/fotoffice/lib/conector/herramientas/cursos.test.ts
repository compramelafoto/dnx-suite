import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Cursos y turnos contra los servicios de verdad y la base en memoria. Google, simulado. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), requireAuth: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn(), requireActiveWorkspace: vi.fn() }));
const G = vi.hoisted(() => ({ token: vi.fn(async (): Promise<{ ok: false; reason: string }> => ({ ok: false, reason: "NOT_CONNECTED" })) }));
vi.mock("@/lib/integrations/access-token", () => ({ getGoogleAccessToken: G.token }));
const NIVELES = { "courses-sales": "VIEW", agenda: "VIEW", clients: "VIEW" };

const { registrador } = await import("./comun");
const { registrarCursos } = await import("./cursos");

// 15:00 en Buenos Aires: hoy es 2026-12-28 (lunes).
const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof registrarCursos>[1]["persona"];
const persona = (p: Partial<Persona> = {}, levels: Record<string, string> = NIVELES): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels } as Persona["acceso"], cuentasPropias: [4], vigia: false, catalogo: true, informes: true, ...p };
};

async function conectar(quien: Persona): Promise<Client> {
  const ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  const server = new McpServer({ name: "prueba", version: "1" });
  // Con una de más, el listado existe aunque la persona no tenga ninguna de las nuestras.
  server.registerTool("otra", {}, async () => ({ content: [] }));
  registrarCursos(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
const nombres = async (quien: Persona) => (await (await conectar(quien)).listTools()).tools.map((t) => t.name).filter((n) => n !== "otra").sort();
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  return { texto: r.content.map((c) => c.text).join("\n").replace(/\u00a0/g, " "), mal: r.isError === true };
}

const OTRO = persona({ userId: 9, workspaceId: "w2" });
const D = (s: string) => new Date(s);

beforeEach(() => {
  B.vaciar();
  G.token.mockResolvedValue({ ok: false, reason: "NOT_CONNECTED" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const curso = (id: string, title: string, updatedAt: string, d = {}) =>
    B.agregar("course", { id, workspaceId: "w1", title, slug: id, status: "PUBLISHED", deliveryMode: "PRESENCIAL", priceArs: null, instructorName: "Belén", releaseAt: null, classroomLink: "https://aula.secreta", classroomCode: "CODIGO-SECRETO", createdAt: D(updatedAt), updatedAt: D(updatedAt), _count: { instances: 1 }, ...d });
  curso("luz", "Iluminación de estudio", "2026-12-02T00:00:00Z");
  curso("edi", "Edición grabada", "2026-12-01T00:00:00Z", { deliveryMode: "RECORDED", priceArs: "30000.00", status: "DRAFT", _count: { instances: 0 } });
  curso("otro", "Curso ajeno", "2026-12-03T00:00:00Z", { workspaceId: "w2" });
  B.agregar("courseInstance", { id: "ed1", courseId: "luz", title: "Edición enero", startDateTime: D("2027-01-10T21:00:00Z"), endDateTime: D("2027-01-10T23:00:00Z"), locationName: "Estudio", locationAddress: "San Luis 1", priceArs: "50000.00", capacity: 3, status: "ACTIVE" });
  const ins = (id: string, d: Record<string, unknown> = {}) =>
    B.agregar("courseEnrollment", { id, workspaceId: "w1", courseId: "luz", courseInstanceId: "ed1", name: `Alumna ${id}`, email: `${id}@x.com`, whatsapp: "341555", dni: "30999888", paymentStatus: "APPROVED", paymentMethod: "MERCADO_PAGO", paymentRef: "REF-MP", amountArs: "50000.00", createdAt: D("2026-12-20T15:00:00Z"), ...d });
  ins("ana");
  ins("bea");
  ins("cata", { paymentStatus: "PENDING", createdAt: D("2026-12-28T12:00:00Z") });
  ins("vieja", { paymentStatus: "PENDING", createdAt: D("2026-11-01T12:00:00Z") });
  ins("ajena", { workspaceId: "w2" });

  for (const workspaceId of ["w1", "w2"]) B.agregar("workspaceFeatureModule", { workspaceId, moduleKey: "agenda", enabled: true });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: "w1", publicSlug: "dnx" });
  B.agregar("workspace", { id: "w1", name: "DNX" });
  B.agregar("workspaceMembership", { workspaceId: "w1", userId: 4, role: "WORKSPACE_OWNER", createdAt: D("2026-01-01T00:00:00Z") });
  B.agregar("fotofficeTurnosAjustes", { workspaceId: "w1", pageTitle: null, pageIntro: null, cancelWindowHours: 48, bufferMinutes: 0, minAdvanceHours: 0, maxAdvanceDays: 10, notifyEmail: null });
  // Miércoles 30/12, de 10 a 12, de a una hora.
  B.agregar("fotofficeCitaTipo", { id: "book", workspaceId: "w1", name: "Sesión de book", color: "#fff", isActive: true, isBookable: true, order: 0, publicDescription: null, durationMinutes: 60, modality: "ESTUDIO", address: "San Luis 1", imageUrl: null, metaPixelId: null, franjas: [{ weekday: 3, startMinute: 600, endMinute: 720 }] });
  B.agregar("fotofficeCita", { id: "c1", workspaceId: "w1", title: "Reunión secreta", status: "CONFIRMADA", allDay: false, ownerUserId: 4, startAt: D("2026-12-30T13:00:00Z"), endAt: D("2026-12-30T14:00:00Z") });
});

describe("permisos", () => {
  it("los cursos piden Ver en Cursos; los turnos, Ver en Agenda", async () => {
    expect(await nombres(persona())).toEqual(["buscar_cursos", "inscriptos_del_curso", "turnos_libres"]);
    expect(await nombres(persona({ role: "STAFF" }, { agenda: "VIEW" }))).toEqual(["turnos_libres"]);
    expect(await nombres(persona({}, { "courses-sales": "NONE" }))).toEqual([]);
  });
});

describe("buscar_cursos", () => {
  it("muestra estado, ediciones, lugares e inscripciones, sin nada del aula", async () => {
    const { texto, mal } = await usar("buscar_cursos");
    expect(mal).toBe(false);
    expect(texto).toContain("2 cursos");
    expect(texto).toMatch(/Iluminación de estudio.*Publicado.*Presencial.*2 inscripciones/);
    // El lugar lo ocupa toda inscripción aprobada, también la que vendió otro estudio.
    expect(texto).toMatch(/Edición enero.*0 lugares libres de 3/);
    expect(texto).toMatch(/Edición grabada.*Borrador.*Grabado.*\$ ?30\.000/);
    expect(texto).not.toMatch(/aula\.secreta|CODIGO|ajeno<|Curso ajeno/);
  });
  it("filtra por texto y por estado, y otro estudio ve lo suyo", async () => {
    expect((await usar("buscar_cursos", { texto: "iluminacion" })).texto).not.toContain("Edición grabada");
    expect((await usar("buscar_cursos", { estado: "borrador" })).texto).not.toContain("Iluminación");
    const otro = (await usar("buscar_cursos", {}, OTRO)).texto;
    expect(otro).toContain("Curso ajeno");
    expect(otro).not.toContain("Iluminación");
  });
});

describe("inscriptos_del_curso", () => {
  it("lista a los inscriptos con su estado y contacto; nunca el DNI ni datos del pago", async () => {
    const { texto, mal } = await usar("inscriptos_del_curso", { curso_id: "luz" });
    expect(mal).toBe(false);
    expect(texto).toMatch(/<ajeno>Alumna ana<\/ajeno>.*Cobrado/);
    expect(texto).toMatch(/Alumna cata.*Pendiente/);
    expect(texto).toMatch(/2 aprobadas/);
    expect(texto).toContain("ana@x.com");
    expect(texto).not.toMatch(/30999888|REF-MP|aula\.secreta|CODIGO|Alumna ajena/);
    // Un pago abandonado hace más de dos días no es un inscripto pendiente.
    expect(texto).not.toContain("Alumna vieja");
  });
  it("sin Ver en Clientes no salen correo ni teléfono", async () => {
    const { texto } = await usar("inscriptos_del_curso", { curso_id: "luz" }, persona({}, { "courses-sales": "VIEW" }));
    expect(texto).toContain("Alumna ana");
    expect(texto).not.toMatch(/@x\.com|341555/);
  });
  it("quien no administra ve las cantidades, no los nombres", async () => {
    const { texto } = await usar("inscriptos_del_curso", { curso_id: "luz" }, persona({ role: "STAFF" }));
    expect(texto).toMatch(/2 aprobadas/);
    expect(texto).not.toMatch(/Alumna|@x\.com/);
  });
  it("un curso de otro estudio no existe", async () => {
    expect((await usar("inscriptos_del_curso", { curso_id: "otro" })).mal).toBe(true);
    expect((await usar("inscriptos_del_curso", { curso_id: "luz" }, OTRO)).mal).toBe(true);
  });
});

describe("turnos_libres", () => {
  it("ofrece los mismos horarios que la página pública y no cuenta qué hay ocupado", async () => {
    const { texto, mal } = await usar("turnos_libres");
    expect(mal).toBe(false);
    expect(texto).toContain("Sesión de book");
    expect(texto).toMatch(/30 de diciembre[^\n]*: 11:00\n/);
    expect(texto).not.toContain("Reunión secreta");
  });
  it("si Google no contesta, no ofrece nada a ciegas", async () => {
    G.token.mockResolvedValue({ ok: false, reason: "REVOKED" });
    const { texto, mal } = await usar("turnos_libres");
    expect(mal).toBe(true);
    expect(texto).toContain("Google");
    expect(texto).not.toContain("11:00");
  });
  it("con varios tipos pide elegir, y respeta las fechas pedidas", async () => {
    B.agregar("fotofficeCitaTipo", { ...B.datos.fotofficeCitaTipo[0], id: "carnet", name: "Foto carnet" });
    expect((await usar("turnos_libres")).texto).toMatch(/Foto carnet[\s\S]*Sesión de book|Sesión de book[\s\S]*Foto carnet/);
    expect((await usar("turnos_libres", { tipo: "book" })).texto).toContain("11:00");
    expect((await usar("turnos_libres", { tipo: "book", desde: "2026-12-31" })).texto).not.toContain("30 de diciembre");
  });
  it("otro estudio, sin página pública, no ve los de éste", async () => {
    const { texto } = await usar("turnos_libres", {}, OTRO);
    expect(texto).not.toContain("book");
  });
});
