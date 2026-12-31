import "server-only";
import { prisma } from "@repo/db";
import {
  formatContentValidationError, normalizeContentSlug, parseContentPostCreate, parseContentPostUpdate, type ContentPostCreateInput, type ContentPostUpdateInput,
} from "@repo/content";
import { stripClientScope } from "./admin-utils";
import { BLOG_RESERVED_POST_SLUGS } from "./public-format";
import { blogWhere } from "./scope";

/** Las reglas para guardar un artículo, las mismas para la pantalla, el Periodista y el conector. */

export type Validado<T> = { ok: true; datos: T } | { ok: false; error: string };

// "categoria", "tag" y "rss" son direcciones del propio blog: un artículo con ese nombre
// quedaría tapado por ellas y nadie podría abrirlo.
const reservada = (slug: string | undefined): string | null =>
  slug !== undefined && BLOG_RESERVED_POST_SLUGS.has(slug) ? `La dirección "${slug}" está reservada por el blog. Elegí otra.` : null;

export function validarArticuloNuevo(cuerpo: unknown): Validado<ContentPostCreateInput> {
  const r = parseContentPostCreate(stripClientScope(cuerpo));
  if (!r.success) return { ok: false, error: formatContentValidationError(r.error) };
  const error = reservada(r.data.slug);
  return error ? { ok: false, error } : { ok: true, datos: r.data };
}

/** Un guardado completo, como el del formulario: lo que no viene (resumen, foto, etiquetas) queda vacío. */
export function validarCambioDeArticulo(cuerpo: unknown): Validado<ContentPostUpdateInput> {
  const r = parseContentPostUpdate(stripClientScope(cuerpo));
  if (!r.success) return { ok: false, error: formatContentValidationError(r.error) };
  const error = reservada(r.data.slug);
  return error ? { ok: false, error } : { ok: true, datos: r.data };
}

/**
 * Valida un cambio al artículo y se queda SÓLO con los campos enviados. `parseContentPostUpdate`
 * completa con vacío lo que no recibe (foto, resumen, textos para Google, etiquetas): pasarle
 * sólo el estado al publicar borraba la foto de la nota. null = no pasó la validación.
 */
export function soloLoQueCambia(cambio: Record<string, unknown>): ContentPostUpdateInput | null {
  const r = parseContentPostUpdate(cambio);
  if (!r.success) return null;
  const enviados = new Set(Object.keys(cambio));
  return Object.fromEntries(Object.entries(r.data).filter(([k]) => enviados.has(k))) as ContentPostUpdateInput;
}

/** Un slug libre en el blog: el del título (≤ 55), y si ya existe, con la fecha o un sufijo. */
export async function slugLibre(workspaceId: string, titulo: string, dia: string): Promise<string> {
  const base = normalizeContentSlug(titulo).slice(0, 55).replace(/-+$/, "") || "nota";
  const candidatos = [base, `${base.slice(0, 48).replace(/-+$/, "")}-${dia.replace(/-/g, "")}`];
  for (const c of candidatos) {
    if (BLOG_RESERVED_POST_SLUGS.has(c)) continue;
    const existe = await prisma.blogPost.findFirst({ where: { ...blogWhere(workspaceId), slug: c }, select: { id: true } });
    if (!existe) return c;
  }
  return `${base.slice(0, 50).replace(/-+$/, "")}-${Math.random().toString(36).slice(2, 7)}`;
}
