import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Los dos caminos (evento del estudio y cobertura de una institución) con los servicios de verdad; sólo se simula el correo. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ correo: vi.fn(), accion: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (f: () => unknown) => void f() }));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn() }));
vi.mock("@/lib/access/acceso", () => ({ resolverAcceso: vi.fn() }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async () => true, hasModuleAction: H.accion }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: H.correo }));
vi.mock("@/lib/communications/load-workspace-sender", () => ({ loadWorkspaceSender: async () => null }));
vi.mock("@/lib/agenda/google/empuje", () => ({ alCambiarProyecto: vi.fn() }));

const { registrarCoberturas } = await import("./coberturas");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarCoberturas>[1];

const AHORA = new Date("2026-12-28T18:00:00.000Z");
const DIA = "2027-01-09";
const persona = (levels: Record<string, string> = { projects: "MANAGE", coverages: "MANAGE", agenda: "VIEW" }, role = "WORKSPACE_OWNER"): Ctx["persona"] =>
  ({ userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels } as Ctx["persona"]["acceso"], cuentasPropias: [4], vigia: false, catalogo: false, informes: false });
const SOLO_ESTUDIO = persona({ projects: "MANAGE" }, "STAFF");
const SOLO_INSTITUCION = persona({ coverages: "MANAGE" }, "STAFF");

async function conectar(quien: Ctx["persona"]) {
  const server = new McpServer({ name: "prueba", version: "1" });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  registrarCoberturas(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()) {
  relacionar();
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  return { texto: r.content.map((c) => c.text).join("\n"), mal: r.isError === true };
}
async function bien(nombre: string, args: Record<string, unknown> = {}, quien = persona()) {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(false);
  return r.texto;
}
const conSi = (args: Record<string, unknown>, resumen: string) => ({ ...args, confirmar: true, codigo: /codigo: "([^"]+)"/.exec(resumen)![1] });
const destinatarios = () => H.correo.mock.calls.map((c) => (c[0] as { to: string }).to);

/** La base en memoria no arma las listas relacionadas: se calculan al leerlas, como haría Prisma. */
function relacionar() {
  const D = B.datos;
  const poner = (f: object, campo: string, get: () => unknown) => Object.defineProperty(f, campo, { get, enumerable: true, configurable: true });
  for (const c of D.coverage) {
    poner(c, "roles", () => D.coverageRole.filter((r) => r.coverageId === c.id).map((r) => ({ id: r.id, name: r.name, vacancies: r.vacancies, startsAt: r.startsAt, endsAt: r.endsAt, assignments: D.coverageAssignment.filter((a) => a.roleId === r.id).map((a) => ({ status: a.status, memberId: a.memberId, member: D.member.find((m) => m.id === a.memberId) })) })));
    poner(c, "call", () => null);
  }
  for (const f of [...D.coverageRole, ...D.coverageAssignment]) {
    const c = D.coverage.find((x) => x.id === f.coverageId)!;
    poner(f, "coverage", () => ({ status: c.status, title: c.title, startsAt: c.startsAt, city: c.city }));
  }
  for (const m of D.member) poner(m, "coverageProfile", () => D.coverageCollaboratorProfile.find((p) => p.id === m.coverageProfileId) ?? null);
}

beforeEach(() => {
  B.vaciar();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  H.correo.mockReset().mockResolvedValue({ status: "SENT", providerId: "r1" });
  H.accion.mockReset().mockResolvedValue(true);
  for (const [id, name, role] of [[4, "Daniel", "WORKSPACE_OWNER"], [995, "Sabi", "STAFF"], [7, "Eve", "STAFF"]] as const) {
    B.agregar("user", { id, name, email: `${id}@x.com` });
    B.agregar("workspaceMembership", { workspaceId: "w1", userId: id, role, user: { id, name, email: `${id}@x.com` } });
  }
  for (const ws of ["w1", "w2"]) {
    B.agregar("client", { id: `cli-${ws}`, workspaceId: ws, firstName: "Laura", lastName: "Pérez", businessName: null });
    B.agregar("fotofficeCircuit", { id: `ev-${ws}`, workspaceId: ws, name: "Eventos", kind: "TRABAJO", grupo: "EVENTOS" });
    B.agregar("fotofficeCircuit", { id: `mo-${ws}`, workspaceId: ws, name: "Álbum", kind: "TRABAJO", grupo: "DISENO" });
    B.agregar("fotofficeProyecto", { id: `xv-${ws}`, workspaceId: ws, number: `P-${ws}`, name: "XV de Mora", clientId: `cli-${ws}`, client: { firstName: "Laura", lastName: "Pérez", businessName: null }, circuitId: `ev-${ws}`, eventDate: new Date(`${DIA}T00:00:00Z`), baseDate: AHORA, revisarDesde: null });
    B.agregar("fotofficeProyectoRol", { id: `fot-${ws}`, workspaceId: ws, name: "Fotógrafo" });
    // Las coberturas guardan la hora de reloj argentina, sin zona.
    B.agregar("coverage", { id: `cob-${ws}`, workspaceId: ws, title: "Maratón solidaria", startsAt: new Date(`${DIA}T21:30:00Z`), endsAt: new Date(`${DIA}T23:30:00Z`), city: "Rosario", addressLine: "Oroño 100", request: { publicCode: "SC-1", onSitePhone: null, contactPhone: null, eventDescription: null, client: { businessName: "Club Atlas", firstName: null, lastName: null } } });
    B.agregar("coverageRole", { id: `rol-${ws}`, coverageId: `cob-${ws}`, name: "Fotógrafo", vacancies: 1 });
    for (const [k, nombre] of [["ana", "Ana"], ["bea", "Bea"]] as const) {
      B.agregar("coverageCollaboratorProfile", { id: `pf-${k}-${ws}`, active: true });
      B.agregar("member", { id: `${k}-${ws}`, workspaceId: ws, memberNumber: "12", firstName: nombre, lastName: "Gómez", email: `${k}@x.com`, status: "ACTIVE", userId: null, coverageProfileId: `pf-${k}-${ws}` });
    }
  }
});

describe("sin mostrar de más ni dar por cubierto lo que no está", () => {
  it("quien ve Coberturas pero no coordina no recibe la lista de colaboradores", async () => {
    H.accion.mockResolvedValue(false);
    const t = await bien("quien_esta_libre", { fecha: DIA }, SOLO_INSTITUCION);
    expect(t).not.toMatch(/Ana|Bea/);
    expect(t).toContain("coordina");
    expect(await bien("quien_esta_libre", { fecha: DIA }, persona({ coverages: "VIEW" }, "STAFF"))).not.toMatch(/Ana|Bea/);
  });
  it("un evento con sólo diseñador sigue sin fotógrafo", async () => {
    B.agregar("fotofficeProyectoRol", { id: "dis", workspaceId: "w1", name: "Diseño" });
    B.agregar("fotofficeProyectoParticipante", { workspaceId: "w1", proyectoId: "xv-w1", userId: 7, roleId: "dis" });
    const t = await bien("buscar_coberturas", { sin_cubrir: true });
    expect(t).toMatch(/XV de Mora.*Eve.*Diseño.*SIN FOTÓGRAFO/);
    B.agregar("fotofficeProyectoParticipante", { workspaceId: "w1", proyectoId: "xv-w1", userId: 995, roleId: "fot-w1" });
    expect(await bien("buscar_coberturas", { sin_cubrir: true })).not.toContain("XV de Mora");
  });
});

describe("permisos y aislamiento", () => {
  const nombres = async (q: Ctx["persona"]) => (await (await conectar(q)).listTools()).tools.map((t) => t.name).sort();
  it("sólo mirar no deja asignar; sin ninguno de los dos módulos no hay herramientas", async () => {
    expect(await nombres(persona({ coverages: "VIEW" }, "STAFF"))).toEqual(["buscar_coberturas", "quien_esta_libre", "ver_cobertura"]);
    expect(await nombres(SOLO_ESTUDIO)).toContain("asignar_cobertura");
    await expect(nombres(persona({ projects: "NONE" }, "STAFF"))).rejects.toThrow();
  });
  it("cada uno ve sólo lo de sus módulos", async () => {
    const estudio = await bien("buscar_coberturas", {}, SOLO_ESTUDIO);
    expect(estudio).toContain("XV de Mora");
    expect(estudio).not.toContain("Maratón");
    const institucion = await bien("buscar_coberturas", {}, SOLO_INSTITUCION);
    expect(institucion).toContain("Maratón");
    expect(institucion).not.toContain("XV de Mora");
    expect((await usar("ver_cobertura", { cobertura: "cob-w1" }, SOLO_ESTUDIO)).mal).toBe(true);
    expect((await usar("ver_cobertura", { cobertura: "xv-w1" }, SOLO_INSTITUCION)).mal).toBe(true);
  });
  it("gestionar coberturas sin la acción de coordinar no alcanza para invitar", async () => {
    H.accion.mockResolvedValue(false);
    expect((await usar("asignar_cobertura", { cobertura: "cob-w1", persona: "Ana" })).texto).toContain("permiso");
    expect(H.accion).toHaveBeenCalledWith(4, "w1", "coverages", "coverages.coordinate");
  });
  it("si le sacan la acción entre el resumen y el sí, no invita", async () => {
    const a = { cobertura: "cob-w1", persona: "Ana" };
    const si = conSi(a, await bien("asignar_cobertura", a));
    H.accion.mockResolvedValue(false);
    expect((await usar("asignar_cobertura", si)).mal).toBe(true);
    expect(B.datos.coverageAssignment).toHaveLength(0);
  });
  it("lo de otro estudio no existe", async () => {
    for (const cobertura of ["cob-w2", "xv-w2", "P-w2"]) {
      expect((await usar("ver_cobertura", { cobertura })).mal).toBe(true);
      expect((await usar("asignar_cobertura", { cobertura, persona: "Eve", puesto: "Fotógrafo" })).mal).toBe(true);
    }
    expect(await bien("buscar_coberturas")).not.toMatch(/-w2/);
    expect(await bien("quien_esta_libre", { fecha: DIA })).not.toMatch(/-w2/);
  });
});

describe("buscar y ver", () => {
  it("por día, institución, estado y lo que falta cubrir", async () => {
    const t = await bien("buscar_coberturas", { sin_cubrir: true });
    expect(t).toMatch(/09\/01\/2027.*XV de Mora/);
    expect(t).toMatch(/09\/01\/2027 21:30.*Maratón/);
    expect(await bien("buscar_coberturas", { texto: "atlas" })).toContain("Maratón");
    expect(await bien("buscar_coberturas", { estado: "BUSCANDO_EQUIPO" })).toContain("No encontré");
    expect(await bien("buscar_coberturas", { desde: "2027-01-10" })).toContain("No encontré");
    B.agregar("fotofficeProyectoParticipante", { workspaceId: "w1", proyectoId: "xv-w1", userId: 7, roleId: "fot-w1" });
    expect(await bien("buscar_coberturas", { sin_cubrir: true })).not.toContain("XV de Mora");
    // Un evento cancelado no se cubre.
    B.agregar("fotofficeJourney", { workspaceId: "w1", subjectType: "PROYECTO", subjectId: "xv-w1", kind: "TRABAJO", circuitId: "ev-w1", outcome: "CANCELADO", closedAt: AHORA });
    expect(await bien("buscar_coberturas")).not.toContain("XV de Mora");
  });
  it("muestra horarios, lugar, equipo y puestos libres de cada una", async () => {
    B.agregar("coverageAssignment", { coverageId: "cob-w1", roleId: "rol-w1", memberId: "ana-w1", status: "INVITADA", origin: "INVITACION_DIRECTA" });
    B.datos.coverageRole[0].vacancies = 2;
    const c = await bien("ver_cobertura", { cobertura: "cob-w1" });
    for (const s of ["21:30", "Oroño 100", "Club Atlas", "Ana Gómez", "falta 1"]) expect(c).toContain(s);
    B.agregar("fotofficeCita", { id: "ci", workspaceId: "w1", title: "Fiesta", proyectoId: "xv-w1", startAt: new Date(`${DIA}T23:00:00Z`), endAt: new Date("2027-01-10T06:00:00Z"), location: "Los Robles" });
    const e = await bien("ver_cobertura", { cobertura: "xv-w1" });
    for (const s of ["XV de Mora", "Nadie", "20:00", "Los Robles"]) expect(e).toContain(s);
  });
});

describe("quién está libre", () => {
  it("separa a los que tienen un evento, una cita o una cobertura ese día", async () => {
    B.agregar("fotofficeProyectoParticipante", { workspaceId: "w1", proyectoId: "xv-w1", userId: 7, roleId: "fot-w1" });
    B.agregar("fotofficeCita", { id: "ci", workspaceId: "w1", title: "Sesión", ownerUserId: 995, startAt: new Date(`${DIA}T15:00:00Z`), endAt: new Date(`${DIA}T16:00:00Z`) });
    B.agregar("coverageAssignment", { coverageId: "cob-w1", roleId: "rol-w1", memberId: "ana-w1", status: "CONFIRMADA", origin: "POSTULACION" });
    const t = await bien("quien_esta_libre", { fecha: DIA });
    const [equipo, colaboradores] = t.split("Colaboradores");
    expect(equipo).toMatch(/Libres: .*Daniel/);
    expect(equipo).toMatch(/Eve.*XV de Mora/);
    expect(equipo).toMatch(/Sabi.*Sesión/);
    expect(colaboradores).toMatch(/Libres: .*Bea/);
    expect(colaboradores).toMatch(/Ana Gómez.*Maratón/);
    // Al otro día están todos; y una cita anulada no ocupa.
    expect(await bien("quien_esta_libre", { fecha: "2027-01-10" })).not.toContain("Ocupados");
    B.datos.fotofficeCita[0].status = "ANULADA";
    expect(await bien("quien_esta_libre", { fecha: DIA })).not.toContain("Sesión");
    expect((await usar("quien_esta_libre", { fecha: "2027-02-30" })).mal).toBe(true);
  });
  it("sin permiso de Agenda dice que está ocupado, pero no con qué", async () => {
    B.agregar("fotofficeCita", { id: "ci", workspaceId: "w1", title: "Médico", ownerUserId: 995, startAt: new Date(`${DIA}T15:00:00Z`), endAt: new Date(`${DIA}T16:00:00Z`) });
    const t = await bien("quien_esta_libre", { fecha: DIA }, SOLO_ESTUDIO);
    expect(t).toMatch(/Sabi.*agendado/);
    expect(t).not.toContain("Médico");
  });
  it("quien es del equipo y también socio figura ocupado en los dos lados", async () => {
    B.datos.member.find((m) => m.id === "ana-w1")!.userId = 7;
    B.agregar("coverageAssignment", { coverageId: "cob-w1", roleId: "rol-w1", memberId: "ana-w1", status: "INVITADA", origin: "POSTULACION" });
    expect((await bien("quien_esta_libre", { fecha: DIA })).split("Colaboradores")[0]).toMatch(/Eve.*Maratón/);
  });
});

describe("asignar a un evento del estudio", () => {
  const a = { cobertura: "xv-w1", persona: "Eve", puesto: "Fotógrafo" };
  it("queda como participante con el sí, sin mandarle nada, y el código no se repite", async () => {
    expect((await usar("asignar_cobertura", { ...a, puesto: undefined })).texto).toContain("Fotógrafo");
    const resumen = await bien("asignar_cobertura", a);
    expect(resumen).toContain("No le llega");
    expect(B.datos.fotofficeProyectoParticipante).toHaveLength(0);
    const si = conSi(a, resumen);
    await bien("asignar_cobertura", si);
    expect(B.datos.fotofficeProyectoParticipante).toMatchObject([{ proyectoId: "xv-w1", userId: 7, roleId: "fot-w1" }]);
    expect((await usar("asignar_cobertura", si)).mal).toBe(true);
    expect((await usar("asignar_cobertura", a)).texto).toContain("ya");
    expect(B.datos.fotofficeProyectoParticipante).toHaveLength(1);
    expect(H.correo).not.toHaveBeenCalled();
    expect(B.datos.fotofficeConectorRegistro).toHaveLength(1);
  });
  it("si se ocupó entre el resumen y el sí, hay que volver a mirar", async () => {
    const si = conSi(a, await bien("asignar_cobertura", a));
    B.agregar("fotofficeCita", { id: "ci", workspaceId: "w1", title: "Sesión", ownerUserId: 7, startAt: new Date(`${DIA}T15:00:00Z`), endAt: new Date(`${DIA}T16:00:00Z`) });
    expect((await usar("asignar_cobertura", si)).mal).toBe(true);
    expect(await bien("asignar_cobertura", a)).toMatch(/OJO.*Sesión/);
  });
});

describe("invitar a una cobertura de la institución", () => {
  const a = { cobertura: "cob-w1", persona: "ana" };
  it("invita por la misma vía que la pantalla: correo, historial y una sola vez", async () => {
    const resumen = await bien("asignar_cobertura", a);
    for (const s of ["ana@x.com", "Fotógrafo", "21:30"]) expect(resumen).toContain(s);
    expect(H.correo).not.toHaveBeenCalled();
    const si = conSi(a, resumen);
    expect(await bien("asignar_cobertura", si)).toContain("Listo");
    expect(B.datos.coverageAssignment).toMatchObject([{ memberId: "ana-w1", roleId: "rol-w1", status: "INVITADA", origin: "INVITACION_DIRECTA", assignedByUserId: 4 }]);
    expect(B.datos.coverage[0].status).toBe("BUSCANDO_EQUIPO");
    expect(B.datos.coverageEvent.map((e) => e.entityType)).toEqual(["ASSIGNMENT", "COVERAGE"]);
    expect(destinatarios()).toEqual(["ana@x.com"]);
    expect((await usar("asignar_cobertura", si)).mal).toBe(true);
    expect((await usar("asignar_cobertura", { ...a, persona: "bea" })).mal).toBe(true);
    expect(destinatarios()).toHaveLength(1);
  });
  it("si otra persona ocupó el puesto o cambió el horario antes del sí, no invita", async () => {
    let si = conSi(a, await bien("asignar_cobertura", a));
    B.datos.coverage[0].startsAt = new Date(`${DIA}T20:00:00Z`);
    expect((await usar("asignar_cobertura", si)).mal).toBe(true);
    si = conSi(a, await bien("asignar_cobertura", a));
    B.agregar("coverageAssignment", { coverageId: "cob-w1", roleId: "rol-w1", memberId: "bea-w1", status: "INVITADA", origin: "POSTULACION" });
    expect((await usar("asignar_cobertura", si)).mal).toBe(true);
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("sin correo o si no sale, lo dice", async () => {
    H.correo.mockResolvedValue({ status: "PROVIDER_ERROR", detail: "x" });
    expect(await bien("asignar_cobertura", conSi(a, await bien("asignar_cobertura", a)))).toContain("el correo no salió");
    B.datos.coverageAssignment.length = 0;
    B.datos.member.find((m) => m.id === "bea-w1")!.email = null;
    expect(await bien("asignar_cobertura", { ...a, persona: "bea" })).toContain("no tiene correo");
  });
  it("quien no es colaborador activo no aparece, y una cancelada no admite gente", async () => {
    B.datos.coverageCollaboratorProfile.find((p) => p.id === "pf-ana-w1")!.active = false;
    expect((await usar("asignar_cobertura", a)).texto).toContain("Bea");
    B.datos.coverage[0].status = "CANCELADA";
    expect((await usar("asignar_cobertura", { ...a, persona: "bea" })).texto).toContain("ya no admite");
  });
});
