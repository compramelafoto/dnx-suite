import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Galerías desde el conector: servicios de verdad sobre la base en memoria; sólo se simulan el correo y el avance del trabajo. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ correo: vi.fn(), avance: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (f: () => unknown) => f() }));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/proyectos/avance-automatico", () => ({ avanzarPorGaleria: H.avance }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: H.correo }));
vi.mock("@/lib/communications/load-workspace-signature", () => ({
  loadWorkspaceEmailContext: async () => ({ organizationName: "Estudio Luz", signature: { html: "<p>Luz</p>", text: "Luz" }, contact: { email: "hola@luz.test", phone: null, whatsapp: null, website: null, instagram: null, city: null } }),
}));
vi.mock("@/lib/presupuestos/sitio", () => ({ sitioDelWorkspace: async (ws: string) => ({ workspaceId: ws, slug: "luz", customDomain: null, nombre: "Luz", logoUrl: null, whatsapp: null, email: null }) }));

const { registrarGalerias } = await import("./galerias");
const { registrador } = await import("./comun");
const { hashDeToken, tokenDeGaleriaCliente } = await import("@/lib/galerias/enlace");
type Ctx = Parameters<typeof registrarGalerias>[1];

const CLAVE = "clave-de-prueba";
const AHORA = new Date("2026-12-30T15:00:00.000Z");
const persona = (nivel: "NONE" | "VIEW" | "MANAGE" = "MANAGE"): Ctx["persona"] => ({
  userId: 7, workspaceId: "w1", userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels: { gallery: nivel, clients: "VIEW" } } as Ctx["persona"]["acceso"],
  cuentasPropias: [7], vigia: false, catalogo: false, informes: false,
});
/** La base en memoria no resuelve relaciones al leer: se cuelgan de cada fila. */
const completar = () => {
  for (const g of B.datos.fotofficeGaleria) {
    const p = B.datos.fotofficeProyecto.find((x) => x.id === g.proyectoId)!;
    g.proyecto = { id: p.id, number: p.number, name: p.name, client: B.datos.client.find((c) => c.id === p.clientId) };
  }
  for (const c of B.datos.fotofficeGaleriaCliente) c._count = { selecciones: B.datos.fotofficeGaleriaSeleccion.filter((s) => s.galeriaClienteId === c.id).length };
};
async function conectar(quien: Ctx["persona"]) {
  const server = new McpServer({ name: "prueba", version: "1" }, { capabilities: { tools: {} } });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  registrarGalerias(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  completar();
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  const texto = r.content.map((c) => c.text).join("\n");
  // Nunca sale el enlace personal de un cliente ni su token.
  expect(texto).not.toMatch(/\/w\/luz\//);
  for (const c of B.datos.fotofficeGaleriaCliente) {
    expect(texto).not.toContain(String(c.tokenHash));
    expect(texto).not.toContain(tokenDeGaleriaCliente(c.id as string, c.tokenIssuedAt as Date, CLAVE));
  }
  return { texto, mal: r.isError === true };
}
async function bien(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<string> {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(false);
  return r.texto;
}
async function mal(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<string> {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(true);
  return r.texto;
}
const conSi = (args: Record<string, unknown>, resumen: string) => ({ ...args, confirmar: true, codigo: /codigo: "([^"]+)"/.exec(resumen)![1] });
const correos = () => H.correo.mock.calls.map((c) => (c[0] as { to: string }).to);
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);
const galeria = (id: string, mas: Record<string, unknown> = {}) => B.agregar("fotofficeGaleria", { id, workspaceId: "w1", proyectoId: "pr1", number: `G-${id}`, name: `Galería ${id}`, status: "PUBLICADA", ...mas });
const cliente = (id: string, galeriaId: string, name: string, mas: Record<string, unknown> = {}) =>
  B.agregar("fotofficeGaleriaCliente", { id, workspaceId: "w1", galeriaId, name, email: `${id}@x.com`, tokenHash: hashDeToken(tokenDeGaleriaCliente(id, AHORA, CLAVE)), tokenIssuedAt: AHORA, ...mas });
const foto = (id: string, galeriaId: string, status = "LISTA") => B.agregar("fotofficeGaleriaFoto", { id, workspaceId: "w1", galeriaId, fileName: `${id}.jpg`, originalKey: id, status });

beforeEach(() => {
  B.vaciar();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", CLAVE);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  H.correo.mockReset().mockResolvedValue({ status: "SENT", providerId: "p" });
  H.avance.mockReset().mockResolvedValue({ movidos: [] });
  B.agregar("client", { id: "c1", workspaceId: "w1", kind: "PERSONA", firstName: "Ana", lastName: "Gómez", businessName: null, email: "ana@x.com", phone: null });
  B.agregar("client", { id: "aj", workspaceId: "w2", kind: "PERSONA", firstName: "Otra", lastName: "Ajena", businessName: null, email: null, phone: null });
  B.agregar("fotofficeProyecto", { id: "pr1", workspaceId: "w1", number: "PY-1", name: "Boda de Ana", clientId: "c1", ownerUserId: 3 });
  B.agregar("fotofficeProyecto", { id: "pr-aj", workspaceId: "w2", number: "PY-9", name: "Ajeno", clientId: "aj" });
  B.agregar("fotofficeGaleria", { id: "g-aj", workspaceId: "w2", proyectoId: "pr-aj", number: "G-9", name: "Ajena", status: "PUBLICADA" });
});

describe("agregar un cliente", () => {
  it("lo suma sin mandarle nada; ni repetido, ni de otro estudio, ni en una archivada", async () => {
    galeria("g1");
    const t = await bien("agregar_cliente_a_galeria", { galeria_id: "g1", cliente_id: "c1" });
    expect(t).toContain("No le mandé nada");
    expect(t).toContain("ana@x.com");
    expect(B.datos.fotofficeGaleriaCliente).toMatchObject([{ galeriaId: "g1", clientId: "c1", name: "Ana Gómez" }]);
    expect(correos()).toEqual([]);
    await mal("agregar_cliente_a_galeria", { galeria_id: "g1", cliente_id: "c1" });
    await mal("agregar_cliente_a_galeria", { galeria_id: "g1", cliente_id: "aj" });
    expect(await mal("agregar_cliente_a_galeria", { galeria_id: "g-aj", cliente_id: "c1" })).toContain("No encontré");
    galeria("g2", { status: "ARCHIVADA" });
    await mal("agregar_cliente_a_galeria", { galeria_id: "g2", cliente_id: "c1" });
    expect(B.datos.fotofficeGaleriaCliente).toHaveLength(1);
    expect(registro()).toEqual(["agregar_cliente_a_galeria"]);
  });
  it("si no tiene correo, avisa", async () => {
    galeria("g1");
    B.datos.client[0].email = null;
    expect(await bien("agregar_cliente_a_galeria", { galeria_id: "g1", cliente_id: "c1" })).toContain("no tiene un correo válido");
  });
});

describe("permisos", () => {
  it("sin Ver no hay herramientas; con Ver, sólo leer", async () => {
    const nombres = async (n: "NONE" | "VIEW" | "MANAGE") => (await (await conectar(persona(n))).listTools().catch(() => ({ tools: [] }))).tools.map((t) => t.name);
    expect(await nombres("NONE")).toEqual([]);
    expect(await nombres("VIEW")).toEqual(["buscar_galerias", "ver_galeria"]);
    expect(await nombres("MANAGE")).toEqual(["buscar_galerias", "ver_galeria", "crear_galeria", "agregar_cliente_a_galeria", "cambiar_galeria", "enviar_galeria"]);
  });
  it("lo de otro estudio no existe", async () => {
    expect(await bien("buscar_galerias")).toContain("No encontré");
    for (const t of ["ver_galeria", "cambiar_galeria", "enviar_galeria"]) expect(await mal(t, { galeria_id: "g-aj", nombre: "X" })).toContain("No encontré");
    expect(await mal("crear_galeria", { trabajo_id: "pr-aj" })).toContain("No encontré");
    expect(B.datos.fotofficeGaleria).toMatchObject([{ name: "Ajena" }]);
  });
});

describe("buscar_galerias y ver_galeria", () => {
  beforeEach(() => {
    galeria("g1");
    galeria("g2", { kind: "ENTREGA" });
    galeria("g3", { status: "BORRADOR" });
    cliente("k1", "g1", "Ana Gómez");
    cliente("k2", "g1", "Luis Pérez", { status: "EN_REVISION", submittedAt: AHORA });
    cliente("k3", "g2", "Tía Marta", { clientId: "c1" });
    foto("f1", "g1");
    foto("f2", "g1");
    foto("f3", "g1", "PENDIENTE");
    B.agregar("fotofficeGaleriaSeleccion", { workspaceId: "w1", galeriaClienteId: "k1", fotoId: "f1" });
  });
  it("quién no terminó de elegir, y quién espera revisión", async () => {
    const t = await bien("buscar_galerias", { seleccion: "sin_terminar" }, persona("VIEW"));
    expect(t).toContain("1 galerías");
    expect(t).toMatch(/Ana Gómez[^\n]*Eligiendo[^\n]*1 elegida/);
    expect(t).toContain("2 fotos");
    // La entrega no se elige; el enlace anulado tampoco cuenta.
    B.datos.fotofficeGaleriaCliente[0]!.revokedAt = AHORA;
    expect(await bien("buscar_galerias", { seleccion: "sin_terminar" })).toContain("No encontré");
    expect(await bien("buscar_galerias", { seleccion: "para_revisar" })).toContain("Luis Pérez");
  });
  it("por cliente, texto y estado", async () => {
    expect(await bien("buscar_galerias", { cliente_id: "c1" })).toContain("3 galerías");
    expect(await bien("buscar_galerias", { cliente_id: "aj" })).toContain("No encontré");
    expect(await bien("buscar_galerias", { texto: "luis perez" })).toContain("1 galerías");
    expect(await bien("buscar_galerias", { estado: "BORRADOR" })).toContain("galeria_id g3");
  });
  it("la ficha dice cuántas fotos, el avance de cada uno y la pantalla interna", async () => {
    const t = await bien("ver_galeria", { galeria_id: "G-g1" });
    expect(t).toContain("2 fotos");
    expect(t).toContain("1 sin terminar de subir");
    expect(t).toMatch(/Luis Pérez[^\n]*Esperando tu revisión/);
    expect(t).toContain("no vencen");
    expect(t).toContain("https://fo.test/galerias/g1");
    expect(registro()).toEqual([]);
  });
});

describe("crear_galeria", () => {
  it("nace vacía y en borrador, y no se duplica sola", async () => {
    const t = await bien("crear_galeria", { trabajo_id: "PY-1", nombre: "Fiesta" });
    expect(t).toContain("borrador");
    expect(B.datos.fotofficeGaleria.at(-1)).toMatchObject({ workspaceId: "w1", proyectoId: "pr1", name: "Fiesta", status: "BORRADOR", kind: "SELECCION" });
    expect(await mal("crear_galeria", { trabajo_id: "pr1", nombre: "fiesta" })).toContain("ya tiene");
    await bien("crear_galeria", { trabajo_id: "pr1", nombre: "Sesión", tipo: "ENTREGA" });
    expect(registro()).toEqual(["crear_galeria", "crear_galeria"]);
  });
});

describe("cambiar_galeria", () => {
  beforeEach(() => galeria("g1", { status: "BORRADOR", message: "Hola", selectionMode: "CANTIDAD", minSelect: 10, maxSelect: 20, downloadMode: "NINGUNA" }));
  it("el nombre se cambia en el momento y lo demás queda igual", async () => {
    await bien("cambiar_galeria", { galeria_id: "g1", nombre: "Boda en Funes" });
    expect(B.datos.fotofficeGaleria.at(-1)).toMatchObject({ name: "Boda en Funes", status: "BORRADOR", message: "Hola", selectionMode: "CANTIDAD", minSelect: 10, maxSelect: 20, downloadMode: "NINGUNA" });
    expect(await mal("cambiar_galeria", { galeria_id: "g1" })).toContain("Decime");
  });
  it("publicar pide fotos y el «sí», avanza el trabajo y no le escribe a nadie", async () => {
    const args = { galeria_id: "g1", publicar: true };
    expect(await mal("cambiar_galeria", args)).toContain("foto");
    foto("f1", "g1");
    const resumen = await bien("cambiar_galeria", args);
    expect(resumen).toContain("1 foto");
    expect(B.datos.fotofficeGaleria.at(-1)!.status).toBe("BORRADOR");
    const si = conSi(args, resumen);
    // Cambió lo que se iba a publicar: hay que volver a mostrarlo.
    foto("f2", "g1");
    expect(await mal("cambiar_galeria", si)).toContain("algo cambió");
    const otro = conSi(args, await bien("cambiar_galeria", args));
    expect(await bien("cambiar_galeria", otro)).toContain("Listo");
    expect(B.datos.fotofficeGaleria.at(-1)!.status).toBe("PUBLICADA");
    expect(await bien("cambiar_galeria", otro)).toContain("ya estaba publicada");
    expect(H.avance).toHaveBeenCalledExactlyOnceWith("w1", "g1", "GALERIA_PUBLICADA", "g1");
    expect(H.correo).not.toHaveBeenCalled();
    expect(registro()).toEqual(["cambiar_galeria"]);
  });
});

describe("enviar_galeria", () => {
  beforeEach(() => {
    galeria("g1");
    cliente("k1", "g1", "Ana Gómez");
    cliente("k2", "g1", "Luis Pérez", { status: "FINALIZADO" });
    cliente("k3", "g1", "Tía Marta", { email: null });
    cliente("k4", "g1", "Anulada", { revokedAt: AHORA });
  });
  const args = { galeria_id: "g1" };
  it("a los que no terminaron, con el texto a la vista, y una sola vez aunque se repita el código", async () => {
    const resumen = await bien("enviar_galeria", args);
    expect(resumen).toContain("k1@x.com");
    expect(resumen).not.toContain("k2@x.com");
    expect(resumen).toMatch(/Tía Marta[^\n]*no tiene correo/);
    expect(resumen).toContain("Elegí tus fotos");
    expect(H.correo).not.toHaveBeenCalled();
    const si = conSi(args, resumen);
    expect(await bien("enviar_galeria", si)).toContain("Listo");
    expect(await mal("enviar_galeria", si)).toContain("algo cambió");
    expect(correos()).toEqual(["k1@x.com"]);
    // Un recordatorio nuevo sí se puede, y avisa que ya se mandó.
    expect(await bien("enviar_galeria", args)).toContain("ya se le mandó");
    expect(registro()).toEqual(["enviar_galeria"]);
  });
  it("a uno solo, aunque ya haya terminado", async () => {
    const uno = { ...args, destinatario_id: "k2" };
    await bien("enviar_galeria", conSi(uno, await bien("enviar_galeria", uno)));
    expect(correos()).toEqual(["k2@x.com"]);
    expect(await mal("enviar_galeria", { ...args, destinatario_id: "k4" })).toContain("anulado");
    expect(await mal("enviar_galeria", { ...args, destinatario_id: "k3" })).toContain("correo");
  });
  it("si cambia el correo entre el resumen y el «sí», no manda", async () => {
    const resumen = await bien("enviar_galeria", args);
    B.datos.fotofficeGaleriaCliente[0]!.email = "otro@x.com";
    expect(await mal("enviar_galeria", conSi(args, resumen))).toContain("algo cambió");
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("avisa si el correo no salió, y un borrador no se manda", async () => {
    H.correo.mockResolvedValue({ status: "PROVIDER_REJECTED", detail: "HTTP 500" });
    expect(await mal("enviar_galeria", conSi(args, await bien("enviar_galeria", args)))).toContain("NO salió");
    B.datos.fotofficeGaleria.at(-1)!.status = "BORRADOR";
    expect(await mal("enviar_galeria", args)).toContain("borrador");
  });
});
