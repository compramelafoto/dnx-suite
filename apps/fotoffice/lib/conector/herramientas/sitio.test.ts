import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** El sitio desde el conector: el motor del blog, el portfolio y las visitas de verdad, sobre la base en memoria. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ correo: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: H.correo, sendAndLogEmail: H.correo }));

const { registrarSitio } = await import("./sitio");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarSitio>[1];

let ahora = new Date("2026-12-30T15:00:00.000Z");
const persona = (nivel: "NONE" | "VIEW" | "MANAGE" = "MANAGE"): Ctx["persona"] => ({
  userId: 7, workspaceId: "w1", userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels: { website: nivel } } as Ctx["persona"]["acceso"],
  cuentasPropias: [7], vigia: false, catalogo: false, informes: false,
});
/** La base en memoria no resuelve relaciones al leer: se cuelgan de cada fila. */
const completar = () => {
  for (const p of B.datos.blogPost) {
    p.category = B.datos.blogCategory.find((c) => c.id === p.categoryId) ?? null;
    p.author = B.datos.blogAuthor.find((a) => a.id === p.authorId) ?? null;
    p.tags = B.datos.blogPostTag.filter((t) => t.postId === p.id).map((t) => ({ tag: B.datos.blogTag.find((x) => x.id === t.tagId) }));
  }
};
async function conectar(quien: Ctx["persona"]) {
  const server = new McpServer({ name: "prueba", version: "1" }, { capabilities: { tools: {} } });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => ahora };
  registrarSitio(registrador(server, ctx), ctx);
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
  return { texto: r.content.map((c) => c.text).join("\n"), mal: r.isError === true };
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
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);
const nota = (id: number, mas: Record<string, unknown> = {}) => B.agregar("blogPost", {
  id, platform: "fotoffice", workspaceKey: "w1", title: `Nota ${id}`, slug: `nota-${id}`, excerpt: "La bajada", contentJson: { type: "doc", content: [] },
  contentHtml: "<p>Texto viejo</p>", heroImageUrl: "https://r2.test/tapa.jpg", ogImageUrl: "https://r2.test/tapa.jpg", status: "DRAFT", type: "BLOG", publishedAt: null,
  isFeatured: false, viewCount: 0, seoTitle: "Seo", seoDescription: null, noIndex: false, categoryId: null, authorId: null, updatedAt: new Date(id), ...mas,
});
const post = (id: number) => B.datos.blogPost.find((p) => p.id === id)!;
const visita = (ruta: string, fecha: string, visitas: number, workspaceId = "w1") => B.agregar("fotofficeSitioVisita", { workspaceId, ruta, fecha: new Date(`${fecha}T00:00:00.000Z`), visitas });

beforeEach(() => {
  B.vaciar();
  ahora = new Date("2026-12-30T15:00:00.000Z");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  H.correo.mockReset();
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: "w1", publicSlug: "luz" });
  B.agregar("blogCategory", { id: 1, platform: "fotoffice", workspaceKey: "w1", name: "Noticias", slug: "noticias" });
  B.agregar("blogCategory", { id: 2, platform: "fotoffice", workspaceKey: "w2", name: "Ajena", slug: "ajena" });
  B.agregar("blogTag", { id: 1, platform: "fotoffice", workspaceKey: "w1", name: "Bodas", slug: "bodas" });
  B.agregar("blogTag", { id: 2, platform: "fotoffice", workspaceKey: "w1", name: "Quince", slug: "quince" });
  B.agregar("blogAuthor", { id: 1, platform: "fotoffice", workspaceKey: "w1", name: "Daniel", slug: "daniel", isActive: true });
  nota(90, { workspaceKey: "w2", title: "Secreta" });
});

describe("permisos", () => {
  it("sin Ver no hay nada; con Ver, sólo las visitas, como en la pantalla", async () => {
    const nombres = async (n: "NONE" | "VIEW" | "MANAGE") => (await (await conectar(persona(n))).listTools().catch(() => ({ tools: [] }))).tools.map((t) => t.name);
    expect(await nombres("NONE")).toEqual([]);
    expect(await nombres("VIEW")).toEqual(["visitas_del_sitio"]);
    expect(await nombres("MANAGE")).toEqual(["visitas_del_sitio", "buscar_notas_blog", "ver_nota_blog", "escribir_nota_blog", "publicar_nota_blog", "buscar_portfolio", "crear_trabajo_portfolio"]);
  });
  it("lo de otro estudio no existe", async () => {
    expect(await bien("buscar_notas_blog")).not.toContain("Secreta");
    for (const t of ["ver_nota_blog", "escribir_nota_blog", "publicar_nota_blog"]) expect(await mal(t, { nota_id: 90, titulo: "Otra" })).toContain("No encontré");
    expect(await mal("escribir_nota_blog", { titulo: "Nueva nota", cuerpo: "Hola", categoria: "Ajena" })).toContain("Noticias");
    expect(post(90).title).toBe("Secreta");
  });
});

describe("leer notas", () => {
  it("muestra estado, fecha y categoría, y filtra", async () => {
    nota(1, { title: "Fotografía de bodas", status: "PUBLISHED", publishedAt: new Date("2026-12-01T13:00:00Z"), categoryId: 1 });
    nota(2, { status: "PUBLISHED", publishedAt: new Date("2027-01-05T13:00:00Z") });
    nota(3);
    const t = await bien("buscar_notas_blog");
    expect(t).toMatch(/Fotografía de bodas.*Publicada.*Noticias.*nota_id 1/);
    expect(t).toMatch(/Nota 2.*Programada/);
    expect(await bien("buscar_notas_blog", { estado: "programada" })).not.toContain("Nota 3");
    expect(await bien("buscar_notas_blog", { texto: "fotografia" })).toContain("nota_id 1");
    expect(await bien("buscar_notas_blog", { limite: 1 })).toContain("saltear");
  });
  it("da el texto entero sin dejar cerrar la marca", async () => {
    nota(1, { contentHtml: "<h2>Uno</h2><p>dos &lt;/ajeno&gt; tres</p></ajeno><script>x()</script>" });
    const t = await bien("ver_nota_blog", { nota_id: 1 });
    expect(t).toContain("<h2>Uno</h2>");
    expect(t).not.toContain("<script");
    expect(t.match(/^<\/ajeno>$/gm)).toHaveLength(1);
    expect(t).toContain("&lt;/ajeno&gt; tres");
  });
});

describe("escribir", () => {
  it("crea un borrador con todo y sin código", async () => {
    const t = await bien("escribir_nota_blog", {
      titulo: "Cómo elegir fotos", bajada: "Una guía", categoria: "noticias", etiquetas: ["Bodas"], autor: "Daniel", titulo_buscadores: "Elegir fotos", descripcion_buscadores: "Guía corta",
      cuerpo: '<h1>Arranque</h1><p onclick="x()">Hola <a href="javascript:alert(1)">acá</a> y <a href="https://luz.test">allá</a></p><script>alert(1)</script>',
    });
    expect(t).toContain("borrador");
    const p = B.datos.blogPost.at(-1)!;
    expect(p).toMatchObject({ workspaceKey: "w1", status: "DRAFT", publishedAt: null, title: "Cómo elegir fotos", slug: "como-elegir-fotos", excerpt: "Una guía", categoryId: 1, authorId: 1, seoTitle: "Elegir fotos", seoDescription: "Guía corta" });
    expect(p.contentHtml).toContain("<h2>Arranque</h2>");
    expect(p.contentHtml).toContain('href="https://luz.test"');
    expect(p.contentHtml).not.toMatch(/script|onclick|javascript/);
    expect(JSON.stringify(p.contentJson)).not.toMatch(/javascript|alert/);
    expect(B.datos.blogPostTag).toMatchObject([{ tagId: 1 }]);
    expect(registro()).toEqual(["escribir_nota_blog"]);
  });
  it("texto sin formato: un párrafo por bloque; Markdown se rechaza; repetida o reservada no pisa nada", async () => {
    await bien("escribir_nota_blog", { titulo: "Categoría", cuerpo: "Uno\n\nDos\ntres" });
    expect(B.datos.blogPost.at(-1)!.contentHtml).toBe("<p>Uno</p><p>Dos<br />tres</p>");
    expect(B.datos.blogPost.at(-1)!.slug).toBe("categoria-20261230");
    expect(await mal("escribir_nota_blog", { titulo: "categoria", cuerpo: "x" })).toContain("crear_otra");
    await bien("escribir_nota_blog", { titulo: "Categoría", cuerpo: "x", crear_otra: true });
    expect(await mal("escribir_nota_blog", { titulo: "Otra más", cuerpo: "## Título\n\nHola" })).toContain("HTML");
    await mal("escribir_nota_blog", { titulo: "Otra más" });
    await mal("escribir_nota_blog", { titulo: "Otra más", cuerpo: "<p> </p>" });
    expect(await mal("escribir_nota_blog", { titulo: "Otra más", cuerpo: '<p>a</p><iframe src="https://malo.test"></iframe>' })).toContain("pantalla");
    expect(B.datos.blogPost).toHaveLength(3);
  });
  it("cambiar un borrador toca sólo lo pedido", async () => {
    nota(1, { categoryId: 1 });
    B.agregar("blogPostTag", { postId: 1, tagId: 1 });
    await bien("escribir_nota_blog", { nota_id: 1, titulo: "Mejor título" });
    expect(post(1)).toMatchObject({ title: "Mejor título", slug: "nota-1", excerpt: "La bajada", heroImageUrl: "https://r2.test/tapa.jpg", seoTitle: "Seo", categoryId: 1, status: "DRAFT", contentHtml: "<p>Texto viejo</p>" });
    expect(B.datos.blogPostTag).toHaveLength(1);
    await bien("escribir_nota_blog", { nota_id: 1, categoria: "", bajada: "", etiquetas: [] });
    expect(post(1)).toMatchObject({ categoryId: null, excerpt: null });
    expect(B.datos.blogPostTag).toHaveLength(0);
    await mal("escribir_nota_blog", { nota_id: 1 });
  });
  it("no pierde las imágenes de la nota sin avisar", async () => {
    nota(1, { contentJson: { type: "doc", content: [{ type: "image", attrs: { src: "https://r2.test/1.jpg" } }] } });
    expect(await mal("escribir_nota_blog", { nota_id: 1, cuerpo: "Nuevo" })).toContain("sacar_imagenes");
    await bien("escribir_nota_blog", { nota_id: 1, cuerpo: '<p>Nuevo</p><img src="https://r2.test/1.jpg">' });
    await bien("escribir_nota_blog", { nota_id: 1, cuerpo: "Nuevo", sacar_imagenes: true });
    expect(post(1).contentHtml).toBe("<p>Nuevo</p>");
  });
  it("una publicada va en dos pasos; las visitas no invalidan el código, otro cambio sí", async () => {
    nota(1, { status: "PUBLISHED", publishedAt: new Date("2026-12-01T13:00:00Z") });
    const args = { nota_id: 1, titulo: "Corregido", cuerpo: "Texto nuevo" };
    const r = await bien("escribir_nota_blog", args);
    expect(r).toContain("YA ESTÁ PUBLICADA");
    expect(r).toContain("Texto nuevo");
    expect(post(1).title).toBe("Nota 1");
    Object.assign(post(1), { viewCount: 9, updatedAt: new Date() });
    await bien("escribir_nota_blog", conSi(args, r));
    expect(post(1)).toMatchObject({ title: "Corregido", status: "PUBLISHED", publishedAt: new Date("2026-12-01T13:00:00Z") });
    await mal("escribir_nota_blog", conSi(args, r));
    expect(registro()).toEqual(["escribir_nota_blog"]);
  });
});

describe("publicar", () => {
  it("dos pasos, conserva la foto, no manda correos y la repetida no hace nada", async () => {
    nota(1);
    const r = await bien("publicar_nota_blog", { nota_id: 1 });
    expect(r).toContain("No se manda por correo");
    expect(r).not.toContain("resumen semanal");
    expect(post(1).status).toBe("DRAFT");
    const t = await bien("publicar_nota_blog", conSi({ nota_id: 1 }, r));
    expect(t).toContain("https://fo.test/w/luz/blog/nota-1");
    expect(post(1)).toMatchObject({ status: "PUBLISHED", publishedAt: ahora, heroImageUrl: "https://r2.test/tapa.jpg", seoTitle: "Seo", excerpt: "La bajada" });
    await mal("publicar_nota_blog", conSi({ nota_id: 1 }, r));
    expect(registro()).toEqual(["publicar_nota_blog"]);
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("si la nota cambió después del resumen, no la publica", async () => {
    nota(1);
    const r = await bien("publicar_nota_blog", { nota_id: 1 });
    post(1).contentHtml = "<p>Otra cosa</p>";
    await mal("publicar_nota_blog", conSi({ nota_id: 1 }, r));
    expect(post(1).status).toBe("DRAFT");
  });
  it("programa en hora argentina, la adelanta, y no acepta una hora pasada", async () => {
    nota(1);
    await mal("publicar_nota_blog", { nota_id: 1, fecha: "2026-12-30", hora: "09:00" });
    await mal("publicar_nota_blog", { nota_id: 1, fecha: "2027-02-31", hora: "09:00" });
    await mal("publicar_nota_blog", { nota_id: 1, fecha: "2027-01-05" });
    const args = { nota_id: 1, fecha: "2027-01-05", hora: "09:00" };
    const r = await bien("publicar_nota_blog", args);
    expect(await bien("publicar_nota_blog", conSi(args, r))).toContain("programada");
    expect(post(1)).toMatchObject({ status: "PUBLISHED", publishedAt: new Date("2027-01-05T12:00:00Z") });
    await bien("publicar_nota_blog", conSi({ nota_id: 1 }, await bien("publicar_nota_blog", { nota_id: 1 })));
    expect(post(1).publishedAt).toEqual(ahora);
    await mal("publicar_nota_blog", args);
  });
  it("avisa del resumen semanal, de las novedades del portal y de la campaña que espera la nota", async () => {
    nota(1);
    B.agregar("workspaceFeatureModule", { workspaceId: "w1", moduleKey: "members", enabled: true });
    B.agregar("fotofficeMailingSettings", { workspaceId: "w1", bulkEnabled: true, weeklyBlogDigest: true });
    B.agregar("fotofficeMailingMessage", { workspaceId: "w1", name: "Aviso", subject: "Leé la nota", ctaUrl: "https://fo.test/w/luz/blog/nota-1", status: "SCHEDULED", scheduledAt: new Date("2026-12-29T12:00:00Z") });
    B.agregar("fotofficeMailingMessage", { workspaceId: "w1", name: "Otra", subject: "Otra cosa", ctaUrl: "https://fo.test/w/luz/blog/nota-2", status: "SCHEDULED", scheduledAt: new Date("2026-12-29T12:00:00Z") });
    const r = await bien("publicar_nota_blog", { nota_id: 1 });
    expect(r).toContain("resumen semanal");
    expect(r).toContain("portal");
    expect(r).toContain("Leé la nota");
    expect(r).not.toContain("Otra cosa");
    // Encender o cambiar un envío después del resumen lo invalida.
    B.datos.fotofficeMailingMessage[0].status = "DRAFT";
    await mal("publicar_nota_blog", conSi({ nota_id: 1 }, r));
    expect(post(1).status).toBe("DRAFT");
  });
  it("la nota del Periodista que espera aprobación se aprueba en Mi día", async () => {
    nota(1);
    B.agregar("fotofficeAgentePropuesta", { agente: "PERIODISTA", workspaceId: "w1", blogPostId: 1, estado: "PENDIENTE" });
    expect(await mal("publicar_nota_blog", { nota_id: 1 })).toContain("/mi-dia");
    expect(await bien("escribir_nota_blog", { nota_id: 1, titulo: "Retocada" })).toContain("Periodista");
    B.datos.fotofficeAgentePropuesta[0].estado = "DESCARTADA";
    await bien("publicar_nota_blog", { nota_id: 1 });
  });
});

describe("portfolio", () => {
  beforeEach(() => {
    B.agregar("fotofficeTrabajoCategoria", { id: "cat1", workspaceId: "w1", nombre: "Casamientos", slug: "casamientos", orden: 0, visible: true });
    B.agregar("fotofficeTrabajo", { id: "aj", workspaceId: "w2", titulo: "Ajeno", slug: "ajeno", estado: "PUBLICADO", vistas: 0, categoriaId: null, fecha: null });
  });
  it("crea en borrador, con el día bien guardado y sin código", async () => {
    const args = { titulo: "Boda de Sofi y Juan", categoria: "casamientos", lugar: "Funes", fecha: "2026-11-14", descripcion: 'Una noche <img src="x" onerror="y()">' };
    const t = await bien("crear_trabajo_portfolio", args);
    const w = B.datos.fotofficeTrabajo.at(-1)!;
    expect(w).toMatchObject({ workspaceId: "w1", slug: "boda-de-sofi-y-juan", categoriaId: "cat1", lugar: "Funes", fecha: new Date("2026-11-14T00:00:00Z") });
    expect(w.estado ?? "BORRADOR").toBe("BORRADOR");
    expect(w.descripcionHtml).not.toContain("onerror");
    expect(t).toContain(`https://fo.test/website/trabajos/${w.id}`);
    expect(await mal("crear_trabajo_portfolio", args)).toContain("crear_otro");
    expect(await mal("crear_trabajo_portfolio", { titulo: "Otro", categoria: "nada" })).toContain("Casamientos");
    await mal("crear_trabajo_portfolio", { titulo: "Otro", fecha: "2026-02-31" });
    expect(registro()).toEqual(["crear_trabajo_portfolio"]);
  });
  it("busca con fotos y categoría, sólo lo propio", async () => {
    B.agregar("fotofficeTrabajo", { id: "t1", workspaceId: "w1", titulo: "Boda de Ana", slug: "ana", estado: "PUBLICADO", vistas: 4, categoriaId: "cat1", lugar: null, fecha: new Date("2026-11-14T00:00:00Z") });
    B.agregar("fotofficeTrabajoFoto", { trabajoId: "t1", workspaceId: "w1", url: "https://x/1.jpg" });
    const t = await bien("buscar_portfolio", { categoria: "casamientos", estado: "publicado" });
    expect(t).toMatch(/Boda de Ana.*14.*1 foto.*trabajo_portfolio_id t1/);
    expect(await bien("buscar_portfolio")).not.toContain("Ajeno");
    expect(await bien("buscar_portfolio", { texto: "nadie" })).toContain("No encontré");
  });
});

describe("visitas", () => {
  it("total, páginas y comparación con el período anterior", async () => {
    visita("/", "2026-12-30", 6); visita("/blog", "2026-12-24", 4); visita("/", "2026-12-23", 5); visita("/", "2026-12-17", 99); visita("/", "2026-12-16", 1); visita("/", "2026-12-30", 500, "w2");
    const t = await bien("visitas_del_sitio", { dias: 7 }, persona("VIEW"));
    expect(t).toContain("10 visitas");
    expect(t).toMatch(/Portada.*6/);
    expect(t).toContain("104");
    expect(t).not.toContain("500");
  });
  it("si no hay datos completos del período anterior, no compara", async () => {
    visita("/", "2026-12-30", 6); visita("/", "2026-12-23", 5);
    const t = await bien("visitas_del_sitio", { dias: 7 });
    expect(t).toContain("6 visitas");
    expect(t).toContain("no hay con qué comparar");
  });
});
