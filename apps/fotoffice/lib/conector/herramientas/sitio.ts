import "server-only";
import { prisma } from "@repo/db";
import { extractPlainTextFromContentJson, parseContentHtmlToJson, sanitizeContentHtml } from "@repo/content";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { appUrl } from "@/lib/app-url";
import { BLOG_ADMIN_BASE } from "@/lib/blog/admin-nav";
import { blogDisplayStatus } from "@/lib/blog/admin-labels";
import { createBlogPost, getBlogAdminPost, listAdminBlogAuthors, listAdminBlogCategories, listAdminBlogTags, listBlogAdminPosts, loadPublicSlug, updateBlogPost } from "@/lib/blog/admin-queries";
import { mensajeDeRelacion } from "@/lib/blog/admin-utils";
import { slugLibre, soloLoQueCambia, validarArticuloNuevo } from "@/lib/blog/articulos";
import { fechaLegible, hoyArgentina } from "@/lib/equipo/fechas";
import { loadLinkedPost } from "@/lib/mailing/messages";
import { getMailingSettings } from "@/lib/mailing/settings";
import { MEMBERS_MODULE_KEY } from "@/lib/members/constants";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { NOTICE_WINDOW_DAYS } from "@/lib/notifications/feed";
import { fechaDeBase, fechaParaBase } from "@/lib/pedidos/plan";
import { AVISO_TABLAS_FALTANTES, esTablaFaltante, TRABAJOS_ADMIN_BASE } from "@/lib/trabajos/reglas";
import { crearTrabajo, listarCategorias, listarTrabajos } from "@/lib/trabajos/repositorio";
import { parseWebsiteSections } from "@/lib/website/blocks";
import { WEBSITE_MODULE_KEY } from "@/lib/website/constants";
import { listCustomPages } from "@/lib/website/pages";
import { diaArgentino, diaComoFecha, sumarDias } from "@/lib/website/visitas";
import { resumenDeVisitas, TOPE_FILAS_VISITAS } from "@/lib/website/visitas.server";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, limpio, ok, type CtxConector, type Registrar, type Salida } from "./comun";
import { CAMBIA, CONFIRMAR, contiene, diaExiste, DIRECTO, elegir, enDosPasos, FECHA, HORA, instante, limite, normal, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/**
 * Sitio web: el blog, el portfolio y las visitas. Como en la pantalla, el blog y el portfolio piden
 * Gestionar en Sitio web, y las visitas, Ver. No se borra ni se despublica nada, y desde acá nunca
 * sale un correo a los socios.
 */

const NO_EXISTE = "No encontré esa nota.";
const notaId = z.number().int().positive().describe("El nota_id de buscar_notas_blog");
const MAX_CUERPO = 60_000;
const ESTADOS_NOTA = { borrador: "DRAFT", publicada: "PUBLISHED", programada: "SCHEDULED", archivada: "ARCHIVED" } as const;
const ETIQUETA_NOTA: Record<string, string> = { DRAFT: "Borrador", PUBLISHED: "Publicada", SCHEDULED: "Programada", ARCHIVED: "Archivada" };
const nombres = (l: readonly { name: string }[]) => l.map((x) => ajeno(x.name)).join(", ");
const cuantas = (n: number, una: string) => `${n.toLocaleString("es-AR")} ${una}${n === 1 ? "" : "s"}`;
const conNombre = (l: readonly { id: number; name: string }[]) => l.map((x) => ({ id: x.id, nombre: x.name }));

type Json = Awaited<ReturnType<typeof parseContentHtmlToJson>>;
type Nota = NonNullable<Awaited<ReturnType<typeof getBlogAdminPost>>>;

/** Imágenes y videos que tiene un cuerpo del blog. */
function medios(n: Json | null | undefined): number {
  if (!n || typeof n !== "object") return 0;
  return (["image", "youtube", "instagramEmbed"].includes(n.type ?? "") ? 1 : 0) + (n.content ?? []).reduce((s, x) => s + medios(x), 0);
}

const FORMATO = "HTML simple: <p>, <h2>, <h3>, <ul>, <ol>, <li>, <strong>, <em>, <a href>, <blockquote>, <img src>. Sin formato, cada bloque separado por un renglón vacío es un párrafo. No uses Markdown";
/** El texto como HTML. No hace falta escapar nada: después lo limpia `sanitizeContentHtml`. null = vino en Markdown. */
function comoHtml(texto: string): string | null {
  // El título de la nota ya es el principal de la página: adentro no va otro (igual que en la pantalla).
  if (/<(p|h[1-6]|ul|ol|blockquote|table|figure|img|div|pre|hr|iframe)\b/i.test(texto)) return texto.replace(/<(\/?)h1\b/gi, "<$1h2");
  if (/^#{1,6}\s/m.test(texto) || /\*\*[^*\n]+\*\*/.test(texto) || /\]\(https?:/.test(texto)) return null;
  return texto.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}
const ES_MARKDOWN = "No guardé nada: el texto vino en Markdown. Mandalo de nuevo como HTML simple (<h2>, <p>, <ul>, <strong>…).";

/** El cuerpo en el formato del editor, con su misma limpieza: lo que no es de la lista permitida no entra. */
async function cuerpoDelEditor(texto: string): Promise<{ ok: true; json: Json } | { ok: false; error: string }> {
  const html = comoHtml(texto);
  if (html === null) return { ok: false, error: ES_MARKDOWN };
  const json = await parseContentHtmlToJson(html);
  const pedidos = (html.match(/<(img|iframe)\b/gi) ?? []).length;
  if (medios(json) < pedidos) return { ok: false, error: "No guardé nada: el texto trae imágenes o videos que desde acá no se pueden guardar. Sirven las imágenes con dirección https; los videos se agregan en la pantalla." };
  if (medios(json) === 0 && !extractPlainTextFromContentJson(json)) return { ok: false, error: "No guardé nada: el texto quedó vacío." };
  return { ok: true, json };
}

/** Lo que, si cambia, invalida un código. Sin `updatedAt`: lo mueve cada visita que se cuenta. */
const estadoDeNota = (p: Nota) => ({
  titulo: p.title, slug: p.slug, bajada: p.excerpt, cuerpo: p.contentHtml, foto: p.heroImageUrl, estado: p.status, fecha: p.publishedAt, categoria: p.categoryId, autor: p.authorId,
  etiquetas: p.tags.map((t) => t.id), seo: [p.seoTitle, p.seoDescription, p.noIndex],
});

/** Los rechazos esperables al guardar; cualquier otro error sigue su camino. */
function motivo(e: unknown): string {
  const relacion = mensajeDeRelacion(e);
  if (relacion) return relacion;
  if ((e as { code?: unknown } | null)?.code === "P2002") return "Ya hay otra nota con esa dirección.";
  throw e;
}

/** Las tablas del portfolio se crean a mano: si faltan, se dice eso. */
async function conTablas(f: () => Promise<Salida>): Promise<Salida> {
  try {
    return await f();
  } catch (e) {
    if (esTablaFaltante(e)) return error(AVISO_TABLAS_FALTANTES);
    throw e;
  }
}

export function registrarSitio(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  if (!puede(persona.acceso, "ver", WEBSITE_MODULE_KEY)) return;

  tool("visitas_del_sitio", {
    title: "Visitas del sitio",
    description: "Cuántas veces se abrieron las páginas del sitio web en un período, cuáles fueron las más vistas y la comparación con el período anterior. No dice quiénes entraron ni desde dónde.",
    inputSchema: {
      dias: z.number().int().min(1).max(90).default(30).describe("Cuántos días abarca"), hasta: FECHA.optional().describe("Último día del período; si no se dice, hoy"),
      limite: limite.describe("Cuántas páginas mostrar"), saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ dias, hasta, limite: cuantos, saltear: desde }) => {
    const hoy = diaArgentino(ctx.ahora());
    if (hasta && !diaExiste(hasta)) return error("Ese día no existe.");
    if (hasta && hasta > hoy) return error("Ese día todavía no llegó.");
    const fin = hasta ?? hoy;
    const inicio = sumarDias(fin, -(dias - 1));
    const finAnterior = sumarDias(inicio, -1);
    const inicioAnterior = sumarDias(finAnterior, -(dias - 1));
    // El mediodía argentino de cada último día: así el servicio cuenta hasta ese día inclusive.
    const actual = await resumenDeVisitas(workspaceId, dias, instante(fin, "12:00")!);
    if (!actual) return error("Falta crear la tabla de visitas en la base. Avisale al administrador.");
    const filasEntre = (a: string, b: string) => prisma.fotofficeSitioVisita.count({ where: { workspaceId, fecha: { gte: diaComoFecha(a), lte: diaComoFecha(b) } } });
    const [anterior, primera, filas, filasAntes, sitio] = await Promise.all([
      resumenDeVisitas(workspaceId, dias, instante(finAnterior, "12:00")!),
      prisma.fotofficeSitioVisita.findFirst({ where: { workspaceId }, orderBy: { fecha: "asc" }, select: { fecha: true } }),
      filasEntre(inicio, fin), filasEntre(inicioAnterior, finAnterior),
      prisma.fotofficeWorkspaceWebsite.findUnique({ where: { workspaceId }, select: { sectionsJson: true } }),
    ]);
    const cortado = filas > TOPE_FILAS_VISITAS;
    const titulos = new Map<string, string>([["/", "Portada"], ...(sitio ? listCustomPages(parseWebsiteSections(sitio.sectionsJson)).map((p): [string, string] => [`/${p.slug}`, p.title]) : [])]);
    const completo = anterior && primera && fechaDeBase(primera.fecha) <= inicioAnterior && !cortado && filasAntes <= TOPE_FILAS_VISITAS;
    const cambio = completo && anterior.total > 0 ? Math.round(((actual.total - anterior.total) / anterior.total) * 100) : null;
    const mejor = actual.porDia.reduce((m, d) => (d.visitas > m.visitas ? d : m), actual.porDia[0]);
    const periodo = (a: string, b: string) => (a === b ? `el ${fechaLegible(a)}` : `del ${fechaLegible(a)} al ${fechaLegible(b)}`);
    const pagina = actual.porPagina.slice(desde, desde + cuantos);
    return ok([
      `Sitio web, ${periodo(inicio, fin)}: ${cuantas(actual.total, "visita")}.${fin === hoy ? " El día de hoy todavía no terminó." : ""}`,
      ...(cortado ? [`OJO: hay demasiados datos en este período y sólo leí ${TOPE_FILAS_VISITAS.toLocaleString("es-AR")} registros: los números son parciales. Pedí menos días.`] : []),
      completo
        ? `Período anterior (${periodo(inicioAnterior, finAnterior)}): ${cuantas(anterior.total, "visita")}${cambio === null ? "" : `, ${cambio === 0 ? "igual" : `${cambio > 0 ? "+" : ""}${cambio} %`}`}.`
        : `Del período anterior no hay con qué comparar${primera ? `: los datos completos empiezan el ${fechaLegible(fechaDeBase(primera.fecha))}` : ""}.`,
      ...(actual.total > 0 && dias > 1 ? [`El día con más visitas: ${fechaLegible(mejor.dia)} (${mejor.visitas.toLocaleString("es-AR")}).`] : []),
      "", actual.porPagina.length === 0 ? "No hay visitas en este período." : `Páginas más vistas (${actual.porPagina.length}${tramo(actual.porPagina.length, cuantos, desde)}):`,
      ...pagina.map((p) => `- ${titulos.has(p.ruta) ? `${limpio(titulos.get(p.ruta)!)} (${p.ruta})` : p.ruta}: ${p.visitas.toLocaleString("es-AR")}`),
      "", "Son veces que se abrió una página, no personas. No cuenta buscadores ni robots.",
    ].join("\n"));
  });

  if (!puede(persona.acceso, "operar", WEBSITE_MODULE_KEY)) return;

  const editor = (n: number | string) => `${appUrl()}${BLOG_ADMIN_BASE}/${n}`;
  const estadoDe = (p: { status: string; publishedAt: Date | string | null }) => blogDisplayStatus(p.status, p.publishedAt, ctx.ahora());
  const cuando = (p: { status: string; publishedAt: Date | string | null }) =>
    p.status === "PUBLISHED" && p.publishedAt ? `${estadoDe(p) === "SCHEDULED" ? "sale" : "publicada"} el ${fechaYHora(new Date(p.publishedAt))}` : null;
  const enlacePublico = async (slug: string) => {
    const sitio = await loadPublicSlug(workspaceId);
    return sitio ? `${appUrl()}/w/${sitio}/blog/${slug}` : null;
  };
  /** La nota que propuso el Periodista y espera que alguien la apruebe. */
  async function esperaAprobacion(postId: number): Promise<boolean> {
    try {
      return (await prisma.fotofficeAgentePropuesta.findFirst({ where: { agente: "PERIODISTA", workspaceId, blogPostId: postId, estado: "PENDIENTE" }, select: { id: true } })) !== null;
    } catch (e) {
      if (esTablaFaltante(e)) return false;
      throw e;
    }
  }

  tool("buscar_notas_blog", {
    title: "Buscar notas del blog",
    description: "Las notas del blog del sitio, primero las tocadas hace menos: título, estado, fecha, categoría y vistas. También dice qué categorías y etiquetas hay.",
    inputSchema: {
      texto: z.string().trim().min(2).max(100).optional().describe("Parte del título o de la dirección"), estado: z.enum(["borrador", "publicada", "programada", "archivada"]).optional(),
      categoria: z.string().trim().min(2).max(100).optional(), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ texto, estado, categoria, limite: cuantos, saltear: desde }) => {
    const [todas, categorias, etiquetas] = await Promise.all([listBlogAdminPosts(workspaceId), listAdminBlogCategories(workspaceId), listAdminBlogTags(workspaceId)]);
    const filas = todas.filter((p) =>
      (!estado || estadoDe(p) === ESTADOS_NOTA[estado]) && (!texto || contiene(`${p.title} ${p.slug}`, texto)) && (!categoria || (p.category !== null && contiene(p.category.name, categoria))));
    const hay = [`Categorías: ${nombres(categorias) || "ninguna"}. Etiquetas: ${nombres(etiquetas) || "ninguna"}.`];
    if (filas.length === 0) return ok(["No encontré notas así.", ...hay].join("\n"));
    return ok([
      AVISO_AJENO, "", `${cuantas(filas.length, "nota")}${tramo(filas.length, cuantos, desde)}:`,
      ...filas.slice(desde, desde + cuantos).map((p) => [
        `- ${ajeno(p.title)}`, ETIQUETA_NOTA[estadoDe(p)] ?? p.status, cuando(p), p.category ? ajeno(p.category.name) : "sin categoría", p.isFeatured && "destacada", cuantas(p.viewCount, "vista"), `nota_id ${p.id}`,
      ].filter(Boolean).join(" · ")),
      "", ...hay,
    ].join("\n"));
  });

  tool("ver_nota_blog", {
    title: "Leer una nota del blog",
    description: "Una nota del blog con todo su texto. Leela antes de cambiarle el cuerpo: para corregir una parte hay que mandar el texto entero.",
    inputSchema: { nota_id: notaId },
    annotations: SOLO_LEE,
  }, async ({ nota_id }) => {
    const p = await getBlogAdminPost(workspaceId, nota_id);
    if (!p) return error(NO_EXISTE);
    const [publico, espera] = await Promise.all([estadoDe(p) === "PUBLISHED" ? enlacePublico(p.slug) : null, esperaAprobacion(p.id)]);
    // Saneado no puede traer la marca de cierre: las etiquetas desconocidas se van y los «<» sueltos salen escapados.
    const html = sanitizeContentHtml(p.contentHtml);
    return ok([
      AVISO_AJENO, "", [ajeno(p.title), ETIQUETA_NOTA[estadoDe(p)] ?? p.status, cuando(p)].filter(Boolean).join(" · "),
      `Bajada: ${p.excerpt ? ajeno(p.excerpt) : "no tiene"}`,
      `Categoría: ${p.category ? ajeno(p.category.name) : "ninguna"} · Etiquetas: ${nombres(p.tags) || "ninguna"} · Autor: ${p.author ? ajeno(p.author.name) : "ninguno"} · Foto de tapa: ${p.heroImageUrl ? "sí" : "no"}`,
      `Para buscadores: título ${p.seoTitle ? ajeno(p.seoTitle) : "el de la nota"} · descripción ${p.seoDescription ? ajeno(p.seoDescription) : "la bajada"}${p.noIndex ? " · oculta para los buscadores" : ""}`,
      ...(espera ? ["La propuso el Periodista y espera aprobación en Mi día."] : []),
      "", ...(html.length > MAX_CUERPO ? [`Texto (muestro los primeros ${MAX_CUERPO} caracteres: esta nota es muy larga, cambiale el cuerpo en la pantalla):`] : ["Texto:"]),
      "<ajeno>", html.length > MAX_CUERPO ? html.slice(0, MAX_CUERPO).replace(/<[^>]*$/, "") : html, "</ajeno>",
      "", ...(publico ? [publico] : []), `${editor(p.id)} · nota_id ${p.id}`,
    ].join("\n"));
  });

  tool("escribir_nota_blog", {
    title: "Escribir una nota del blog",
    description: "Crea una nota del blog en borrador, o cambia una que ya está (con nota_id; sólo se toca lo que mandás). Nunca publica: para eso está publicar_nota_blog. La foto de tapa y los videos se cargan en la pantalla. Los borradores se guardan en el momento: usala sólo si la persona lo pidió en esta conversación. Si la nota ya está publicada o programada:" + PASOS,
    inputSchema: {
      nota_id: notaId.optional().describe("Para cambiar una que ya está; sin esto se crea una nueva"),
      titulo: z.string().trim().min(3).max(200).optional(), bajada: z.string().trim().max(500).optional().describe("El resumen corto; vacío para sacarlo"),
      cuerpo: z.string().trim().min(1).max(MAX_CUERPO).optional().describe(`El texto entero. ${FORMATO}`),
      categoria: z.string().trim().max(100).optional().describe("Una que ya exista; vacío para sacarla"), etiquetas: z.array(z.string().trim().min(1).max(100)).max(20).optional().describe("Todas las que tiene que llevar, de las que ya existen"),
      autor: z.string().trim().max(100).optional().describe("Uno de los autores cargados; vacío para sacarlo"),
      titulo_buscadores: z.string().trim().max(200).optional().describe("Título para Google; vacío para sacarlo"), descripcion_buscadores: z.string().trim().max(320).optional().describe("Descripción para Google; vacío para sacarla"),
      crear_otra: z.boolean().optional().describe("true sólo si la persona quiere otra con el mismo título"), sacar_imagenes: z.boolean().optional().describe("true sólo si la persona quiere que el texto nuevo quede sin imágenes o videos que la nota tenía"),
      ...CONFIRMAR,
    },
    annotations: CAMBIA,
  }, async (a) => {
    const p = a.nota_id === undefined ? null : await getBlogAdminPost(workspaceId, a.nota_id);
    if (a.nota_id !== undefined && !p) return error(NO_EXISTE);
    const cambio: Record<string, unknown> = {};
    const lineas: string[] = [];
    const anotar = (campo: string, valor: unknown, que: string, texto: string) => {
      cambio[campo] = valor;
      lineas.push(`- ${que}: ${texto}`);
    };
    if (a.titulo !== undefined) anotar("title", a.titulo, "Título", `«${limpio(a.titulo)}»`);
    if (a.bajada !== undefined) anotar("excerpt", a.bajada, "Bajada", a.bajada ? `«${limpio(a.bajada)}»` : "se saca");
    if (a.categoria !== undefined) {
      const c = a.categoria ? elegir(conNombre(await listAdminBlogCategories(workspaceId)), a.categoria, "la categoría") : null;
      if (c && !c.ok) return error(`${c.error} Las nuevas se crean en la pantalla.`);
      anotar("categoryId", c ? c.valor.id : null, "Categoría", c ? limpio(c.valor.nombre) : "se saca");
    }
    if (a.etiquetas !== undefined) {
      const hay = a.etiquetas.length > 0 ? conNombre(await listAdminBlogTags(workspaceId)) : [];
      const elegidas = new Map<number, string>();
      for (const e of a.etiquetas) {
        const t = elegir(hay, e, "la etiqueta");
        if (!t.ok) return error(`${t.error} Las nuevas se crean en la pantalla.`);
        elegidas.set(t.valor.id, limpio(t.valor.nombre));
      }
      anotar("tagIds", [...elegidas.keys()], "Etiquetas", [...elegidas.values()].join(", ") || "se sacan todas");
    }
    if (a.autor !== undefined) {
      const u = a.autor ? elegir(conNombre(await listAdminBlogAuthors(workspaceId, { activeOnly: true })), a.autor, "el autor") : null;
      if (u && !u.ok) return error(u.error);
      anotar("authorId", u ? u.valor.id : null, "Autor", u ? limpio(u.valor.nombre) : "se saca");
    }
    if (a.titulo_buscadores !== undefined) anotar("seoTitle", a.titulo_buscadores, "Título para Google", a.titulo_buscadores ? `«${limpio(a.titulo_buscadores)}»` : "se saca");
    if (a.descripcion_buscadores !== undefined) anotar("seoDescription", a.descripcion_buscadores, "Descripción para Google", a.descripcion_buscadores ? `«${limpio(a.descripcion_buscadores)}»` : "se saca");
    if (a.cuerpo !== undefined) {
      const c = await cuerpoDelEditor(a.cuerpo);
      if (!c.ok) return error(c.error);
      const seVan = p ? medios(p.contentJson as Json) - medios(c.json) : 0;
      if (seVan > 0 && !a.sacar_imagenes) return error(`No guardé nada: el texto nuevo deja afuera ${seVan} de las imágenes o videos que tiene la nota. Leela con ver_nota_blog y mandá el texto con ellas, o preguntale a la persona si quiere sacarlas (sacar_imagenes: true).`);
      anotar("contentJson", c.json, "Texto nuevo, en lugar del que está", `${seVan > 0 ? `(se van ${seVan} de sus imágenes o videos) ` : ""}${limpio(extractPlainTextFromContentJson(c.json))}`);
    }

    if (!p) {
      if (!a.titulo || !a.cuerpo) return error("Para una nota nueva hacen falta el título y el texto.");
      const ya = (await listBlogAdminPosts(workspaceId)).find((x) => normal(x.title) === normal(a.titulo!));
      if (ya && !a.crear_otra) return error(`No creé otra: ya hay una nota con ese título (nota_id ${ya.id}, ${(ETIQUETA_NOTA[estadoDe(ya)] ?? ya.status).toLowerCase()}). Si la persona quiere una más, pedila con crear_otra: true.`);
      const v = validarArticuloNuevo({ ...cambio, slug: await slugLibre(workspaceId, a.titulo, hoyArgentina(ctx.ahora())), status: "DRAFT" });
      if (!v.ok) return error(`No la guardé: ${v.error}`);
      try {
        const nueva = await createBlogPost(workspaceId, v.datos);
        return hecho(`Listo: la nota quedó en borrador, no se ve en el sitio. La foto de tapa se carga acá: ${editor(nueva.id)}\nnota_id ${nueva.id}`, `Nota del blog «${limpio(a.titulo)}» creada en borrador`);
      } catch (e) {
        return error(`No la guardé: ${motivo(e)}`);
      }
    }

    if (lineas.length === 0) return error("Decime qué hay que cambiar de la nota.");
    const datos = soloLoQueCambia(cambio);
    if (!datos) return error("No la guardé: algún dato no es válido.");
    const nota = p;
    const guardar = async (): Promise<Salida> => {
      try {
        const r = await updateBlogPost(workspaceId, nota.id, datos);
        if (!r) return error(NO_EXISTE);
      } catch (e) {
        return error(`No la guardé: ${motivo(e)}`);
      }
      const espera = await esperaAprobacion(nota.id);
      const donde = nota.status === "PUBLISHED" ? (estadoDe(nota) === "SCHEDULED" ? "Sigue programada." : "El cambio ya se ve en el sitio.") : `Sigue sin publicar (${(ETIQUETA_NOTA[nota.status] ?? nota.status).toLowerCase()}).`;
      return hecho(
        [`Listo: guardé los cambios. ${donde}`, espera && "OJO: la propuso el Periodista y espera aprobación; si después se le pide una corrección, vuelve a escribirla y pisa este cambio.", `${editor(nota.id)} · nota_id ${nota.id}`].filter(Boolean).join("\n"),
        `Nota del blog «${limpio(a.titulo ?? nota.title)}» cambiada${nota.status === "PUBLISHED" ? " (ya publicada)" : ""}`,
      );
    };
    if (nota.status !== "PUBLISHED") return guardar();
    return enDosPasos(ctx, "escribir_nota_blog", a, {
      datos: { nota: nota.id, cambio }, antes: estadoDeNota(nota),
      resumen: [
        estadoDe(nota) === "SCHEDULED" ? `La nota ${ajeno(nota.title)} está PROGRAMADA: ${cuando(nota)}, con estos cambios:` : `La nota ${ajeno(nota.title)} YA ESTÁ PUBLICADA: el cambio se ve en el sitio enseguida.`,
        ...lineas, "No le llega ningún aviso a nadie.",
      ].join("\n"),
      hacer: guardar,
    });
  });

  tool("publicar_nota_blog", {
    title: "Publicar una nota del blog",
    description: "Publica una nota del blog en el momento, o la programa para un día y una hora. No se la manda por correo a los socios." + PASOS,
    inputSchema: { nota_id: notaId, fecha: FECHA.optional().describe("Para programarla; sin fecha sale ahora"), hora: HORA.optional().describe("Hora argentina, junto con la fecha"), ...CONFIRMAR },
    annotations: { ...CAMBIA, openWorldHint: true },
  }, async ({ nota_id, fecha, hora, confirmar, codigo }) => {
    const p = await getBlogAdminPost(workspaceId, nota_id);
    if (!p) return error(NO_EXISTE);
    if (estadoDe(p) === "PUBLISHED") return error("No hice nada: esa nota ya está publicada.");
    if (await esperaAprobacion(p.id)) return error(`No la publiqué: la propuso el Periodista y espera aprobación. Se aprueba, se corrige o se descarta en ${appUrl()}/mi-dia.`);
    if (Boolean(fecha) !== Boolean(hora)) return error("Para programarla hacen falta el día y la hora.");
    const ahora = ctx.ahora();
    const programada = fecha && hora ? instante(fecha, hora) : null;
    if (fecha && !programada) return error("Ese día no existe.");
    if (programada && programada <= ahora) return error("Esa hora ya pasó. Elegí una que venga, o pedila sin fecha para que salga ahora.");
    // Como en la pantalla, una nota que ya tenía fecha (la importaron, o estuvo publicada) la conserva.
    const original = !programada && p.publishedAt && new Date(p.publishedAt) <= ahora ? new Date(p.publishedAt) : null;
    const sale = programada ?? original ?? ahora;

    const [enlace, correo, conSocios, mensajes] = await Promise.all([
      enlacePublico(p.slug), getMailingSettings(workspaceId), isModuleEnabledForWorkspace(workspaceId, MEMBERS_MODULE_KEY),
      prisma.fotofficeMailingMessage.findMany({ where: { workspaceId, status: "SCHEDULED", ctaUrl: { not: null } }, orderBy: { scheduledAt: "asc" }, select: { id: true, subject: true, ctaUrl: true, scheduledAt: true } })
        .catch((e: unknown) => { if (esTablaFaltante(e)) return []; throw e; }),
    ]);
    const reciente = (dias: number) => sale.getTime() >= ahora.getTime() - dias * 86_400_000;
    // Un correo ya programado cuyo botón lleva a esta nota espera a que se vea: publicarla lo suelta.
    const sueltas: { id: string; subject: string; ctaUrl: string | null; scheduledAt: Date | null }[] = [];
    if (correo.bulkEnabled) for (const m of mensajes) if ((await loadLinkedPost(workspaceId, m.ctaUrl))?.slug === p.slug) sueltas.push(m);
    const enResumen = correo.bulkEnabled && correo.weeklyBlogDigest && reciente(7);
    const enPortal = conSocios && reciente(NOTICE_WINDOW_DAYS);
    return enDosPasos(ctx, "publicar_nota_blog", { confirmar, codigo }, {
      datos: { nota: p.id, fecha: fecha ?? null, hora: hora ?? null },
      antes: { ...estadoDeNota(p), enlace, enResumen, enPortal, sueltas: sueltas.map((m) => [m.id, m.subject, m.scheduledAt]) },
      resumen: [
        `${programada ? `Se programa para el ${fechaYHora(programada)}` : "Se publica ahora"} la nota ${ajeno(p.title)}${p.status === "ARCHIVED" ? " (estaba archivada)" : p.status === "PUBLISHED" ? ` (estaba programada: ${cuando(p)})` : ""}.`,
        `Bajada: ${p.excerpt ? ajeno(p.excerpt) : "no tiene"} · Categoría: ${p.category ? ajeno(p.category.name) : "ninguna"} · Foto de tapa: ${p.heroImageUrl ? "sí" : "NO tiene"}`,
        `Empieza así: ${ajeno(extractPlainTextFromContentJson(p.contentJson as Json).slice(0, 300))}`,
        ...(original ? [`Lleva su fecha original: ${fechaYHora(original)}.`] : []),
        enlace ? `La ve cualquiera que entre a ${enlace}${p.noIndex ? " (está oculta para los buscadores)" : ""}.` : "OJO: el sitio todavía no tiene dirección pública, así que nadie la va a poder abrir.",
        "No se manda por correo a los socios: eso se hace aparte, en la pantalla.",
        ...(enPortal ? ["Los socios la ven entre las novedades de su portal."] : []),
        ...(enResumen ? ["OJO: el estudio tiene encendido el resumen semanal del blog: esta nota entra en el correo automático que les llega a los socios el lunes siguiente a que salga."] : []),
        ...sueltas.map((m) => `OJO: hay un correo a los socios ya programado cuyo botón lleva a esta nota (${ajeno(m.subject)}${m.scheduledAt ? `, para el ${fechaYHora(m.scheduledAt)}` : ""}). Espera a que la nota se vea: al publicarse, ${m.scheduledAt && m.scheduledAt <= sale ? "sale solo" : "sale a su hora"}.`),
      ].join("\n"),
      hacer: async () => {
        const cambio = soloLoQueCambia({ status: "PUBLISHED", publishedAt: sale.toISOString() });
        const r = cambio ? await updateBlogPost(workspaceId, p.id, cambio) : null;
        if (!r) return error("No la publiqué: no pude guardar el cambio.");
        const que = programada ? `programada para el ${fechaYHora(programada)}` : "publicada";
        return hecho(`Listo: la nota quedó ${que}. ${sueltas.length > 0 ? "El correo a los socios que la esperaba sale como te avisé." : "No le mandé ningún correo a nadie."}\n${enlace ?? editor(p.id)}`, `Nota del blog «${limpio(p.title)}» ${que}`);
      },
    });
  });

  tool("buscar_portfolio", {
    title: "Buscar en el portfolio",
    description: "Los trabajos que muestra el sitio web (el portfolio): título, categoría, fecha, cuántas fotos tiene y si está publicado. No son los trabajos en producción de los clientes: para ésos está trabajos_pendientes.",
    inputSchema: {
      texto: z.string().trim().min(2).max(100).optional().describe("Título o lugar"), categoria: z.string().trim().min(1).max(100).optional(), estado: z.enum(["borrador", "publicado"]).optional(), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ texto, categoria, estado, limite: cuantos, saltear: desde }) => conTablas(async () => {
    const categorias = await listarCategorias(workspaceId);
    const c = categoria ? elegir(categorias, categoria, "la categoría") : null;
    if (c && !c.ok) return error(c.error);
    const deId = new Map(categorias.map((x) => [x.id, x]));
    const filas = (await listarTrabajos(workspaceId, { categoriaId: c?.valor.id, estado: estado?.toUpperCase() })).filter((t) => !texto || contiene(`${t.titulo} ${t.lugar ?? ""}`, texto));
    const hay = `Categorías: ${categorias.map((x) => ajeno(x.nombre)).join(", ") || "ninguna"}.`;
    if (filas.length === 0) return ok(`No encontré trabajos así en el portfolio.\n${hay}`);
    return ok([
      AVISO_AJENO, "", `${cuantas(filas.length, "trabajo")}${tramo(filas.length, cuantos, desde)}:`,
      ...filas.slice(desde, desde + cuantos).map((t) => {
        const cat = t.categoriaId ? deId.get(t.categoriaId) : undefined;
        // El sitio sólo lista los publicados que tienen una categoría visible.
        const oculto = t.estado === "PUBLICADO" && !cat?.visible ? " (no se ve: le falta una categoría visible)" : "";
        return [
          `- ${ajeno(t.titulo)}`, `${t.estado === "PUBLICADO" ? "Publicado" : "Borrador"}${oculto}`, cat ? ajeno(cat.nombre) : "sin categoría", t.fecha && fechaLegible(fechaDeBase(t.fecha)), t.lugar && ajeno(t.lugar),
          cuantas(t.cantidadFotos, "foto"), cuantas(t.vistas, "vista"), `trabajo_portfolio_id ${t.id}`,
        ].filter(Boolean).join(" · ");
      }),
      "", hay,
    ].join("\n"));
  }));

  tool("crear_trabajo_portfolio", {
    title: "Crear un trabajo del portfolio",
    description: "Crea en borrador un trabajo para mostrar en el portfolio del sitio web. Las fotos se cargan y se publica en la pantalla." + DIRECTO,
    inputSchema: {
      titulo: z.string().trim().min(1).max(200), categoria: z.string().trim().min(1).max(100).optional().describe("Una que ya exista; sin categoría no se ve en el sitio"), lugar: z.string().trim().max(200).optional(),
      fecha: FECHA.optional().describe("El día del trabajo"), descripcion: z.string().trim().max(MAX_CUERPO).optional().describe(FORMATO),
      titulo_buscadores: z.string().trim().max(120).optional().describe("Título para Google"), descripcion_buscadores: z.string().trim().max(320).optional().describe("Descripción para Google"),
      crear_otro: z.boolean().optional().describe("true sólo si la persona quiere otro con el mismo título"),
    },
    annotations: CAMBIA,
  }, async (a) => conTablas(async () => {
    if (a.fecha && !diaExiste(a.fecha)) return error("Ese día no existe.");
    const c = a.categoria ? elegir(await listarCategorias(workspaceId), a.categoria, "la categoría") : null;
    if (c && !c.ok) return error(`${c.error} Las nuevas se crean en la pantalla.`);
    const html = a.descripcion ? comoHtml(a.descripcion) : null;
    if (a.descripcion && html === null) return error(ES_MARKDOWN);
    const ya = (await listarTrabajos(workspaceId)).find((t) => normal(t.titulo) === normal(a.titulo));
    if (ya && !a.crear_otro) return error(`No creé otro: ya hay uno con ese título (trabajo_portfolio_id ${ya.id}). Si la persona quiere uno más, pedilo con crear_otro: true.`);
    const r = await crearTrabajo(workspaceId, {
      titulo: a.titulo, categoriaId: c?.valor.id ?? null, lugar: a.lugar, fecha: a.fecha ? fechaParaBase(a.fecha) : null, descripcionHtml: html, seoTitle: a.titulo_buscadores, seoDescription: a.descripcion_buscadores,
    });
    if (!r.ok) return error(`No lo creé: ${r.error}`);
    return hecho(
      `Listo: el trabajo quedó en borrador y sin fotos, no se ve en el sitio.${c ? "" : " Le falta la categoría: sin una, no se muestra ni publicado."} Las fotos se cargan acá: ${appUrl()}${TRABAJOS_ADMIN_BASE}/${r.valor.id}\ntrabajo_portfolio_id ${r.valor.id}`,
      `Trabajo del portfolio «${limpio(a.titulo)}» creado en borrador`,
    );
  }));
}
