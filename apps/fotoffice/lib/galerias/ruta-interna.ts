/**
 * La galería del cliente se dibuja sin el encabezado ni el pie del sitio público.
 *
 * Direcciones públicas (las que recibe el cliente y no cambian):
 * - En FOTOFFICE: `/w/<slug>/galeria/<token>[/descargas|/imprimir]`.
 * - En el dominio propio del estudio: `/galeria/<token>[/...]` (`decideCustomDomainRoute` la pasa a
 *   `/w/<slug>/galeria/...` y de ahí a la ruta interna).
 *
 * Esas direcciones NO se dibujan bajo `app/w/[workspaceSlug]/`: ese layout pone el armazón del sitio
 * (`PublicSiteShell`). El proxy las reescribe a la ruta interna `/galeria-cliente/<slug>/<token>[/...]`,
 * con su propio layout. Mismo mecanismo que el formulario insertado (`lib/service-leads/insertar.ts`).
 * La dirección que ve el navegador —y a la que van las acciones del servidor— sigue siendo la pública.
 *
 * Función pura: se prueba sin levantar Next.
 */

export const RUTA_INTERNA_GALERIA = "/galeria-cliente";

// El slug, con la misma expresión que `rutaInternaInsertada`. El token es base64url (ver
// `tokenDeGaleriaCliente` en `lib/galerias/enlace.ts`): lleva mayúsculas, `-` y `_`, nunca `.` ni `/`.
const SLUG = "[a-z0-9][a-z0-9-]{0,62}";
const TOKEN = "[A-Za-z0-9_-]{1,128}";
const PUBLICA = new RegExp(`^/w/(${SLUG})/galeria/(${TOKEN})((?:/${SLUG})*)/?$`);

/**
 * `/w/<slug>/galeria/<token>[/<resto>]` → `/galeria-cliente/<slug>/<token>[/<resto>]`.
 * null si la dirección no es el enlace de una galería.
 */
export function rutaInternaGaleria(pathname: string): string | null {
  const m = PUBLICA.exec(pathname);
  if (!m) return null;
  const [, slug, token, resto] = m;
  return `${RUTA_INTERNA_GALERIA}/${slug}/${token}${resto ?? ""}`;
}
