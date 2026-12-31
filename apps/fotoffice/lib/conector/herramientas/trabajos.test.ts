import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Los trabajos contra el motor de verdad y la base en memoria: sólo se simulan los envíos y Google. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ correo: vi.fn(), google: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (f: () => unknown) => void f() }));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn() }));
vi.mock("@/lib/access/acceso", () => ({ resolverAcceso: vi.fn() }));
vi.mock("@/lib/modules/gating", () => ({ isModuleEnabledForWorkspace: async () => true, getEnabledModuleKeysForWorkspace: async () => new Set(["projects"]) }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async () => true, hasModuleAction: async () => true }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: H.correo }));
vi.mock("@/lib/communications/load-workspace-sender", () => ({ loadWorkspaceSender: async () => null }));
vi.mock("@/lib/agenda/google/empuje", () => ({ alCambiarProyecto: H.google }));

const { registrarTrabajos } = await import("./trabajos");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarTrabajos>[1];

const AHORA = new Date("2026-12-28T18:00:00.000Z");
const persona = (nivel = "MANAGE", p: Partial<Ctx["persona"]> = {}): Ctx["persona"] => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels: { projects: nivel } } as Ctx["persona"]["acceso"], cuentasPropias: [4], vigia: false, catalogo: false, informes: false, ...p };
};
const SABI = persona("MANAGE", { userId: 995, userLabel: "Sabi", role: "STAFF" });

async function conectar(quien: Ctx["persona"]) {
  const server = new McpServer({ name: "prueba", version: "1" });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  registrarTrabajos(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()) {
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
const recorrido = (id = "p1") => B.datos.fotofficeJourney.find((j) => j.subjectId === id)!;
const destinatarios = () => H.correo.mock.calls.map((c) => (c[0] as { to: string }).to);
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);

function agregarTrabajo(id: string, ws: string, etapa: string, desde: string, extra: Record<string, unknown> = {}) {
  const client = B.datos.client.find((c) => c.workspaceId === ws)!;
  B.agregar("fotofficeProyecto", {
    id, workspaceId: ws, number: `T-${id}`, name: `Álbum ${id}`, clientId: client.id, client: { ...client }, product: null, proveedor: null, proveedorId: null,
    circuitId: `cir-${ws}`, baseDate: new Date("2026-12-01T00:00:00Z"), entregaPrometida: null, revisarDesde: null, ...extra,
  });
  B.agregar("fotofficeJourney", { workspaceId: ws, circuitId: `cir-${ws}`, kind: "TRABAJO", subjectType: "PROYECTO", subjectId: id, stageId: `${ws}-${etapa}`, enteredStageAt: new Date(desde) });
}

beforeEach(() => {
  B.vaciar();
  B.ganchos.alEjecutarSql = null;
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  H.correo.mockReset().mockResolvedValue({ status: "SENT", providerId: "r1" });
  H.google.mockReset().mockResolvedValue(undefined);
  for (const [id, name, role] of [[4, "Daniel", "WORKSPACE_OWNER"], [995, "Sabi", "STAFF"], [7, "Eve", "STAFF"]] as const) {
    B.agregar("user", { id, name, email: `${id}@x.com`, isBlocked: false });
    B.agregar("workspaceMembership", { workspaceId: "w1", userId: id, role, user: { id, name, email: `${id}@x.com` } });
  }
  for (const ws of ["w1", "w2"]) {
    B.agregar("client", { id: `cli-${ws}`, workspaceId: ws, firstName: "Laura", lastName: "Pérez", businessName: null, email: "laura@x.com", phone: null });
    B.agregar("fotofficeCircuit", { id: `cir-${ws}`, workspaceId: ws, name: "Álbum", kind: "TRABAJO", grupo: "MOSTRADOR" });
    for (const [i, [k, name, color]] of [["rec", "Recibido", "gris"], ["edi", "Edición", "azul"], ["lis", "Listo para retirar", "amarillo"], ["ent", "Entregado", "verde"]].entries())
      B.agregar("fotofficeStage", { id: `${ws}-${k}`, circuitId: `cir-${ws}`, name, color, order: i, retiraEnLocal: false, responsableUserId: null });
  }
  agregarTrabajo("p1", "w1", "rec", "2026-12-10T12:00:00Z");
  agregarTrabajo("ajeno", "w2", "rec", "2026-12-01T12:00:00Z");
});

describe("permisos y aislamiento", () => {
  it("quien sólo ve no puede cambiar nada, y sin Proyectos no hay herramientas", async () => {
    const nombres = async (q: Ctx["persona"]) => (await (await conectar(q)).listTools()).tools.map((t) => t.name).sort();
    expect(await nombres(persona())).toEqual(["anotar_en_trabajo", "avisar_listo", "mover_trabajo", "trabajos_trabados", "ver_trabajo"]);
    expect(await nombres(persona("VIEW", { role: "STAFF" }))).toEqual(["trabajos_trabados", "ver_trabajo"]);
    // Sin ninguna herramienta el servidor no anuncia que las tiene.
    await expect(nombres(persona("NONE", { role: "STAFF" }))).rejects.toThrow();
  });
  it("los trabajos de otro estudio no existen", async () => {
    for (const [t, a] of [["ver_trabajo", {}], ["mover_trabajo", { etapa: "Edición" }], ["mover_trabajo", { terminar: true }], ["anotar_en_trabajo", { nota: "x" }], ["avisar_listo", {}]] as const)
      for (const trabajo of ["ajeno", "T-ajeno"]) expect((await usar(t, { trabajo, ...a })).mal, t).toBe(true);
    expect(recorrido("ajeno").stageId).toBe("w2-rec");
    expect(await bien("trabajos_trabados", { dias: 1 })).not.toContain("trabajo ajeno");
    expect(B.datos.fotofficeProyectoNota).toHaveLength(0);
  });
});

describe("ver y anotar", () => {
  it("muestra etapa, lo que sigue, tareas, gente y notas", async () => {
    B.agregar("fotofficeTask", { workspaceId: "w1", journeyId: recorrido().id, stageId: "w1-rec", subjectType: "PROYECTO", subjectId: "p1", title: "Copiar tarjetas", required: true });
    B.agregar("fotofficeProyectoRol", { id: "fot", workspaceId: "w1", name: "Fotógrafo" });
    B.agregar("fotofficeProyectoParticipante", { workspaceId: "w1", proyectoId: "p1", userId: 7, roleId: "fot" });
    await bien("anotar_en_trabajo", { trabajo: "T-p1", nota: "Pidió tapa blanca" });
    const t = await bien("ver_trabajo", { trabajo: "p1" });
    for (const s of ["Recibido", "Edición → Listo para retirar → Entregado", "Copiar tarjetas", "obligatoria", "Eve", "Fotógrafo", "Pidió tapa blanca", "https://fo.test/proyectos/p1"]) expect(t).toContain(s);
    expect(B.datos.fotofficeProyectoNota).toMatchObject([{ proyectoId: "p1", authorUserId: 4 }]);
    expect(registro()).toEqual(["anotar_en_trabajo"]);
  });
});

describe("mover", () => {
  it("un avance que no le llega a nadie se hace en el momento", async () => {
    expect(await bien("mover_trabajo", { trabajo: "p1", etapa: "edicion" })).toContain("Edición");
    expect(recorrido().stageId).toBe("w1-edi");
    expect(H.correo).not.toHaveBeenCalled();
    expect(registro()).toEqual(["mover_trabajo"]);
    expect((await usar("mover_trabajo", { trabajo: "p1", etapa: "Edición" })).mal).toBe(true);
    expect((await usar("mover_trabajo", { trabajo: "p1", etapa: "Inexistente" })).texto).toContain("Opciones");
    expect((await usar("mover_trabajo", { trabajo: "p1" })).mal).toBe(true);
  });
  it("pasar a «Listo» pide el sí, avisa al cliente una vez y el código no se repite", async () => {
    const a = { trabajo: "p1", etapa: "Listo para retirar" };
    const resumen = await bien("mover_trabajo", a);
    expect(resumen).toContain("laura@x.com");
    expect(recorrido().stageId).toBe("w1-rec");
    expect(H.correo).not.toHaveBeenCalled();
    const si = conSi(a, resumen);
    expect(await bien("mover_trabajo", si)).toContain("laura@x.com");
    expect(recorrido().stageId).toBe("w1-lis");
    expect(destinatarios()).toEqual(["laura@x.com"]);
    expect((await usar("mover_trabajo", si)).mal).toBe(true);
    expect(destinatarios()).toHaveLength(1);
  });
  it("si el aviso no sale, lo dice y el trabajo queda movido", async () => {
    H.correo.mockResolvedValue({ status: "PROVIDER_ERROR" });
    const a = { trabajo: "p1", etapa: "Listo para retirar" };
    expect(await bien("mover_trabajo", conSi(a, await bien("mover_trabajo", a)))).toContain("no salió");
    expect(recorrido().stageId).toBe("w1-lis");
  });
  it("si alguien lo movió o cambió el correo entre el resumen y el sí, no hace nada", async () => {
    const a = { trabajo: "p1", etapa: "Listo para retirar" };
    const si = conSi(a, await bien("mover_trabajo", a));
    B.datos.client[0].email = "otra@x.com";
    B.datos.fotofficeProyecto[0].client = { ...B.datos.client[0] };
    expect((await usar("mover_trabajo", si)).mal).toBe(true);
    const si2 = conSi(a, await bien("mover_trabajo", a));
    Object.assign(recorrido(), { stageId: "w1-edi", enteredStageAt: new Date("2026-12-28T17:59:00Z") });
    expect((await usar("mover_trabajo", si2)).mal).toBe(true);
    expect(recorrido().stageId).toBe("w1-edi");
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("volver atrás a «Listo» no le avisa al cliente", async () => {
    recorrido().stageId = "w1-ent";
    const r = await bien("mover_trabajo", { trabajo: "p1", etapa: "Listo para retirar" });
    expect(r).not.toContain("RESUMEN");
    expect(recorrido().stageId).toBe("w1-lis");
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("si pasa a otra persona, pide el sí y le llega a ella", async () => {
    B.datos.fotofficeStage.find((e) => e.id === "w1-edi")!.responsableUserId = 7;
    const a = { trabajo: "p1", etapa: "Edición" };
    const resumen = await bien("mover_trabajo", a);
    expect(resumen).toContain("Eve");
    await bien("mover_trabajo", conSi(a, resumen));
    expect(recorrido()).toMatchObject({ stageId: "w1-edi", ownerUserId: 7 });
    await vi.waitFor(() => expect(destinatarios()).toEqual(["7@x.com"]));
  });
  it("no se entrega ni se termina debiendo, ni con el sí de un resumen anterior a la deuda", async () => {
    B.datos.fotofficeProyecto[0].pedidoId = "ped";
    B.agregar("fotofficePedido", { id: "ped", workspaceId: "w1", number: "2026-0001", clientId: "cli-w1", totalArs: "1000.00", items: [] });
    B.agregar("fotofficeCobro", { id: "co", workspaceId: "w1", pedidoId: "ped", amountArs: "400.00", receiptNumber: "1", receiptTokenHash: "h" });
    for (const a of [{ etapa: "Entregado" }, { terminar: true }]) expect((await usar("mover_trabajo", { trabajo: "p1", ...a })).texto).toContain("debe");
    B.datos.fotofficeCobro[0].amountArs = "1000.00";
    const a = { trabajo: "p1", terminar: true };
    const si = conSi(a, await bien("mover_trabajo", a));
    B.datos.fotofficeCobro[0].amountArs = "400.00";
    expect((await usar("mover_trabajo", si)).mal).toBe(true);
    expect(recorrido().closedAt).toBeNull();
    B.datos.fotofficeCobro[0].amountArs = "1000.00";
    await bien("mover_trabajo", conSi(a, await bien("mover_trabajo", a)));
    expect(recorrido()).toMatchObject({ outcome: "TERMINADO", stageId: null });
    expect(H.google).toHaveBeenCalledWith("w1", "p1");
    expect((await usar("mover_trabajo", { trabajo: "p1", etapa: "Edición" })).texto).toContain("terminado");
  });
  it("con tareas obligatorias pendientes sólo pasa quien administra, y con el sí", async () => {
    B.datos.fotofficeStage.find((e) => e.id === "w1-rec")!.requireTasks = true;
    B.agregar("fotofficeTask", { workspaceId: "w1", journeyId: recorrido().id, stageId: "w1-rec", subjectType: "PROYECTO", subjectId: "p1", title: "Copiar tarjetas", required: true });
    const a = { trabajo: "p1", etapa: "Edición" };
    const r = await usar("mover_trabajo", a, SABI);
    expect(r).toMatchObject({ mal: true });
    expect(r.texto).toContain("Copiar tarjetas");
    const resumen = await bien("mover_trabajo", a);
    expect(resumen).toContain("Copiar tarjetas");
    await bien("mover_trabajo", conSi(a, resumen));
    expect(B.datos.fotofficeJourneyStep.at(-1)).toMatchObject({ forcedWithPendingTasks: true, actorUserId: 4 });
  });
});

describe("trabados", () => {
  it("más de N días en la misma etapa, por grupo, sin los recién movidos ni los terminados", async () => {
    agregarTrabajo("nuevo", "w1", "edi", "2026-12-27T12:00:00Z");
    agregarTrabajo("hecho", "w1", "rec", "2026-12-01T12:00:00Z");
    Object.assign(recorrido("hecho"), { stageId: null, outcome: "TERMINADO", closedAt: new Date("2026-12-27T12:00:00Z") });
    const t = await bien("trabajos_trabados", { dias: 7 });
    expect(t).toContain("T-p1");
    expect(t).toContain("18 días");
    expect(t).toMatch(/mostrador/i);
    expect(t).not.toMatch(/T-nuevo|T-hecho/);
    expect(await bien("trabajos_trabados", { dias: 7, grupo: "evento" })).toContain("No hay");
    expect(await bien("trabajos_trabados", { dias: 18 })).toContain("No hay");
  });
});

describe("avisar que está listo", () => {
  const a = { trabajo: "p1" };
  it("si la carpeta tiene archivos, se dice que recibe el enlace; y si aparecen después, el código no sirve", async () => {
    recorrido().stageId = "w1-lis";
    const antes = await bien("avisar_listo", a);
    expect(antes).not.toContain("archivos");
    B.agregar("fotofficeArchivoTrabajo", { workspaceId: "w1", proyectoId: "p1", estado: "LISTO" });
    expect((await usar("avisar_listo", conSi(a, antes))).mal).toBe(true);
    expect(await bien("avisar_listo", a)).toMatch(/enlace para ver y descargar los archivos/);
    recorrido().stageId = "w1-edi";
    expect(await bien("mover_trabajo", { ...a, etapa: "Listo para retirar" })).toMatch(/enlace para ver y descargar los archivos/);
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("sólo si está para retirar; dos pasos y una sola vez", async () => {
    expect((await usar("avisar_listo", a)).texto).toContain("Recibido");
    recorrido().stageId = "w1-lis";
    const resumen = await bien("avisar_listo", a);
    expect(resumen).toContain("laura@x.com");
    expect(H.correo).not.toHaveBeenCalled();
    const si = conSi(a, resumen);
    await bien("avisar_listo", si);
    expect(destinatarios()).toEqual(["laura@x.com"]);
    expect((await usar("avisar_listo", si)).mal).toBe(true);
    expect(destinatarios()).toHaveLength(1);
    expect(await bien("avisar_listo", a)).toContain("Ya se le avisó");
  });
  it("sin correo no se puede, y si se movió antes del sí no sale", async () => {
    recorrido().stageId = "w1-lis";
    const si = conSi(a, await bien("avisar_listo", a));
    recorrido().stageId = "w1-edi";
    expect((await usar("avisar_listo", si)).mal).toBe(true);
    recorrido().stageId = "w1-lis";
    B.datos.fotofficeProyecto[0].client = { firstName: "Laura", lastName: "P", businessName: null, email: null, phone: null };
    B.datos.client[0].email = null;
    expect((await usar("avisar_listo", a)).texto).toContain("correo");
    expect(H.correo).not.toHaveBeenCalled();
  });
});
