/**
 * Capacitaciones del equipo: materiales de estudio (páginas con texto, gráficos y audio) que el
 * dueño sube para su gente. No hay tabla: cada espacio tiene en el R2 privado una carpeta
 * `capacitaciones/<workspaceId>/` con un `indice.json` y una subcarpeta por material.
 *
 *   capacitaciones/<ws>/indice.json                 → [{ slug, titulo, descripcion, actualizado, categoria, etiquetas }]
 *   capacitaciones/<ws>/<slug>/index.html           → la página
 *   capacitaciones/<ws>/<slug>/audio/v01.mp3 …      → lo que la página pide con rutas relativas
 *
 * Es la etapa previa a las capacitaciones con video: cuando lleguen, esto se reemplaza.
 */

export type Material = {
  slug: string;
  titulo: string;
  descripcion: string;
  /** AAAA-MM-DD. */
  actualizado: string | null;
  /** El grupo en el que se muestra («Ventas y clientes»). Sin categoría va a «Otros». */
  categoria: string | null;
  /** Etiquetas para filtrar («WhatsApp», «Caja»). */
  etiquetas: string[];
};

/** El orden en que se muestran las categorías conocidas; las demás van después, por nombre. */
export const ORDEN_DE_CATEGORIAS = ["Primeros pasos", "Ventas y clientes", "Productos", "Fotografía", "Gestión del local"] as const;
export const SIN_CATEGORIA = "Otros";

function textoCorto(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function leerEtiquetas(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const vistas = new Set<string>();
  for (const e of v) {
    const t = textoCorto(e, 30);
    const k = t.toLocaleLowerCase("es");
    if (!t || vistas.has(k)) continue;
    vistas.add(k);
    out.push(t);
    if (out.length >= 8) break;
  }
  return out;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const SEGMENTO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export function prefijoDelEspacio(workspaceId: string): string {
  return `capacitaciones/${workspaceId}/`;
}

export function claveDelIndice(workspaceId: string): string {
  return `${prefijoDelEspacio(workspaceId)}indice.json`;
}

export function esSlugValido(slug: string): boolean {
  return SLUG.test(slug);
}

/**
 * Clave en el R2 de un archivo del material, o null si la ruta pide algo que no corresponde
 * (`..`, segmentos raros, demasiado profunda). Sin ruta es la página del material.
 */
export function claveDeArchivo(workspaceId: string, slug: string, ruta: readonly string[]): string | null {
  if (!esSlugValido(slug)) return null;
  if (ruta.length > 4) return null;
  if (!ruta.every((s) => SEGMENTO.test(s) && !s.includes(".."))) return null;
  const resto = ruta.length === 0 ? "index.html" : ruta.join("/");
  return `${prefijoDelEspacio(workspaceId)}${slug}/${resto}`;
}

/** Lee el índice tolerando basura: lo que no tiene forma de material se descarta. */
export function leerIndice(texto: string | null): Material[] {
  if (!texto) return [];
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    return [];
  }
  if (!Array.isArray(datos)) return [];
  const out: Material[] = [];
  const vistos = new Set<string>();
  for (const d of datos) {
    if (!d || typeof d !== "object") continue;
    const r = d as Record<string, unknown>;
    const slug = typeof r.slug === "string" ? r.slug : "";
    const titulo = typeof r.titulo === "string" ? r.titulo.trim() : "";
    if (!esSlugValido(slug) || !titulo || vistos.has(slug)) continue;
    vistos.add(slug);
    const actualizado = typeof r.actualizado === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.actualizado) ? r.actualizado : null;
    out.push({
      slug,
      titulo,
      descripcion: typeof r.descripcion === "string" ? r.descripcion.trim() : "",
      actualizado,
      categoria: textoCorto(r.categoria, 40) || null,
      etiquetas: leerEtiquetas(r.etiquetas),
    });
  }
  return out;
}

export type GrupoDeMateriales = { categoria: string; materiales: Material[] };

/** Agrupa por categoría respetando el orden del índice dentro de cada grupo. */
export function agruparPorCategoria(materiales: readonly Material[]): GrupoDeMateriales[] {
  const grupos = new Map<string, Material[]>();
  for (const m of materiales) {
    const c = m.categoria ?? SIN_CATEGORIA;
    const lista = grupos.get(c);
    if (lista) lista.push(m);
    else grupos.set(c, [m]);
  }
  const conocidas: readonly string[] = ORDEN_DE_CATEGORIAS;
  const peso = (c: string) => {
    const i = conocidas.indexOf(c);
    if (i >= 0) return i;
    return c === SIN_CATEGORIA ? conocidas.length + 1 : conocidas.length;
  };
  return [...grupos.entries()]
    .sort(([a], [b]) => peso(a) - peso(b) || a.localeCompare(b, "es"))
    .map(([categoria, lista]) => ({ categoria, materiales: lista }));
}

/** Todas las etiquetas usadas, sin repetir (sin distinguir mayúsculas) y por orden alfabético. */
export function etiquetasUsadas(materiales: readonly Material[]): string[] {
  const porClave = new Map<string, string>();
  for (const m of materiales) for (const e of m.etiquetas) {
    const k = e.toLocaleLowerCase("es");
    if (!porClave.has(k)) porClave.set(k, e);
  }
  return [...porClave.values()].sort((a, b) => a.localeCompare(b, "es"));
}

export function tieneEtiqueta(m: Material, etiqueta: string): boolean {
  const k = etiqueta.toLocaleLowerCase("es");
  return m.etiquetas.some((e) => e.toLocaleLowerCase("es") === k);
}

const TIPOS: Record<string, string> = {
  html: "text/html; charset=utf-8",
  mp3: "audio/mpeg",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

export function tipoDeArchivo(clave: string): string {
  const ext = clave.split(".").pop()?.toLowerCase() ?? "";
  return TIPOS[ext] ?? "application/octet-stream";
}
