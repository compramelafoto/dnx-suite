/**
 * Capacitaciones del equipo: materiales de estudio (páginas con texto, gráficos y audio) que el
 * dueño sube para su gente. No hay tabla: cada espacio tiene en el R2 privado una carpeta
 * `capacitaciones/<workspaceId>/` con un `indice.json` y una subcarpeta por material.
 *
 *   capacitaciones/<ws>/indice.json                 → [{ slug, titulo, descripcion, actualizado }]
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
};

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
    out.push({ slug, titulo, descripcion: typeof r.descripcion === "string" ? r.descripcion.trim() : "", actualizado });
  }
  return out;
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
