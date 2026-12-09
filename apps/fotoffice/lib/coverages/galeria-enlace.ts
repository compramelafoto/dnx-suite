/**
 * El enlace con clave que recibe la organización para ver su galería. Módulo PURO.
 *
 * Mismo esquema que el enlace del presupuesto (`lib/presupuestos/enlace.ts`) y el de la galería
 * de cliente (`lib/galerias/enlace.ts`), sin inventar nada nuevo:
 *
 * - El token es HMAC-SHA256(clave de enlaces, "fotoffice-entrega:v1:<accessId>:<tokenIssuedAt ISO>")
 *   en base64url, 43 caracteres. No se adivina sin la clave, y el servidor lo **re-deriva** cuando
 *   el gestor quiere copiarlo: nunca se guarda en claro.
 * - En la base va sólo su hash SHA-256 en hexadecimal (`tokenHash`, único), para poder buscarlo.
 * - Regenerar = nuevo `tokenIssuedAt`, y el enlace anterior deja de andar en el mismo instante
 *   porque su hash ya no está. Anular = `revokedAt`.
 *
 * **El prefijo importa.** Es lo que hace que un token de galería de cliente no abra una entrega
 * de cobertura y al revés, aunque los dos se firmen con la misma clave: el texto que se firma
 * empieza distinto, así que el HMAC sale distinto.
 */
import { createHmac } from "node:crypto";
import { hashDeToken, resolverClaveDeEnlace, tokenConForma } from "@/lib/presupuestos/enlace";

export { hashDeToken, resolverClaveDeEnlace, tokenConForma };

const PREFIJO = "fotoffice-entrega:v1:";

/** El token de un acceso de organización emitido en `emitidoEn`. */
export function tokenDeAccesoAGaleria(accessId: string, emitidoEn: Date, clave: string): string {
  return createHmac("sha256", clave)
    .update(`${PREFIJO}${accessId}:${emitidoEn.toISOString()}`)
    .digest("base64url");
}

/** La ruta de la puerta de la organización, con la institución adentro. */
export function rutaDeEntrega(workspaceSlug: string, token: string): string {
  return `/entrega/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(token)}`;
}

/**
 * La dirección completa: el dominio propio de la institución si tiene uno conectado, y si no, el
 * origen de FOTOFFICE. `null` cuando no hay cómo armarla, para no mandar un enlace roto.
 */
export function urlDeEntrega(input: {
  customDomain: string | null;
  appOrigin: string;
  slug: string | null;
  token: string;
}): string | null {
  if (!input.slug) return null;
  const ruta = rutaDeEntrega(input.slug, input.token);
  if (input.customDomain) return `https://${input.customDomain}${ruta}`;
  if (!input.appOrigin) return null;
  return `${input.appOrigin}${ruta}`;
}
