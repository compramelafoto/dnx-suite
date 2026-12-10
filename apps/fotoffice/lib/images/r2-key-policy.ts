/**
 * Política de keys R2 propias de FotoOffice.
 *
 * El bucket es propio (`fotoffice-media`), no compartido — ver `r2-client.ts`. El nivel `fotoffice/`
 * que encabeza cada prefijo es herencia de cuando sí se compartía; se conserva porque las
 * direcciones ya guardadas lo tienen.
 *
 * **La lista sigue siendo la frontera de borrado**, y por eso importa: `assertFotofficeDeletableR2Key`
 * sólo deja borrar lo que empieza con uno de estos prefijos. Un error de cálculo que arme una key
 * fuera de la lista falla en vez de borrar algo que no corresponde.
 */
export const FOTOFFICE_R2_PREFIXES = {
  workspaceLogo: "fotoffice/workspace-logos",
  /** El mismo logo en negativo, para el menú oscuro del panel y el portal. */
  workspaceLogoDark: "fotoffice/workspace-logos-dark",
  workspaceCover: "fotoffice/workspace-covers",
  memberAvatar: "fotoffice/member-avatars",
  memberBusinessLogo: "fotoffice/member-business-logos",
  blogHero: "fotoffice/blog-hero",
  blogMedia: "fotoffice/blog-media",
  photographerAvatar: "fotoffice/photographer-avatars",
  courseCover: "fotoffice/course-covers",
  websiteHeroImage: "fotoffice/website-hero-images",
  websiteBlockImage: "fotoffice/website-block-images",
  /** Imagen al compartir el sitio o una de sus páginas (Sitio web → Ajustes). */
  websiteShareImage: "fotoffice/website-share-images",
  favicon: "fotoffice/favicons",
  templateImage: "fotoffice/template-images",
  productPhoto: "fotoffice/product-photos",
  /** Galería de la ficha online (tienda). */
  productGallery: "fotoffice/product-gallery",
  /** Foto de frente enderezada de un modelo de marco del probador de cuadros (PNG con la ventana transparente). */
  frameModel: "fotoffice/frame-models",
  /** Imagen de la tabla de talles de un producto (tienda). */
  sizeChart: "fotoffice/size-charts",
  memberPortfolioPhoto: "fotoffice/member-portfolio",
  /** Fotos de los Trabajos del estudio que se muestran en el sitio público. */
  siteTrabajoPhoto: "fotoffice/site-trabajos",
  /** Foto del autor de un testimonio del sitio (la sube el autor desde el formulario público). */
  siteTestimonioPhoto: "fotoffice/site-testimonios",
  /** Imágenes de las páginas propias del sitio que trajo el importador de Alboom. */
  sitePaginaImage: "fotoffice/site-paginas",
  /** Fotos de un fotolibro (original, vista y miniatura), por plantilla. */
  fotolibroPhoto: "fotoffice/fotolibros",
  /** Foto que sube el inscripto a un evento, para su credencial y su placa de bienvenida. */
  eventoInscriptoPhoto: "fotoffice/evento-inscriptos",
  /**
   * Fotos que sube un cliente nuevo desde su formulario de alta (`/alta/<token>`): productos,
   * logo, taller. Una carpeta por formulario: `fotoffice/alta-clientes/<id del alta>/`.
   */
  altaClientePhoto: "fotoffice/alta-clientes",
  /** Fotos que el socio sube sólo para su placa de Socio de la semana («Más sobre mí»). */
  memberFeaturedPhoto: "fotoffice/member-featured",
  /** Vista previa con marca de agua de una obra de concurso de FotoRank publicada en la tienda. */
  artworkPreview: "fotoffice/artwork-previews",
  /**
   * Archivos de proyectos de la comisión (Gobierno): cualquier tipo, privados. Nunca se muestran
   * por la dirección pública: se descargan por una ruta que verifica permiso y firma la URL.
   */
  governanceFile: "fotoffice/governance",
  /**
   * Documentos (PDF) que el sitio comparte con un enlace `/w/<slug>/d/<documento>`. Se sirven por
   * esa ruta con un enlace firmado de minutos; la dirección pública del bucket no se muestra.
   */
  websiteDocument: "fotoffice/website-documents",
} as const;

export const FOTOFFICE_R2_DELETABLE_PREFIXES = Object.values(FOTOFFICE_R2_PREFIXES).map(
  (p) => `${p}/`,
);

/** Solo keys relativas del bucket (sin http/https, sin ..). */
export function assertSafeFotofficeR2Key(key: string): string {
  const trimmed = key.trim().replace(/^\/+/, "");
  if (!trimmed) throw new Error("Key R2 vacía");
  if (/^https?:\/\//i.test(trimmed)) {
    throw new Error("No se permiten URLs externas como key R2");
  }
  if (trimmed.includes("..") || trimmed.includes("\\")) {
    throw new Error("Key R2 inválida");
  }
  return trimmed;
}

export function isFotofficeOwnedR2Key(key: string): boolean {
  try {
    const safe = assertSafeFotofficeR2Key(key);
    return FOTOFFICE_R2_DELETABLE_PREFIXES.some((prefix) => safe.startsWith(prefix));
  } catch {
    return false;
  }
}

/** Valida que la key sea borrable por FotoOffice (fuera de su namespace: rechazada). */
export function assertFotofficeDeletableR2Key(key: string): string {
  const safe = assertSafeFotofficeR2Key(key);
  if (!FOTOFFICE_R2_DELETABLE_PREFIXES.some((prefix) => safe.startsWith(prefix))) {
    throw new Error("Key R2 fuera del namespace de FotoOffice");
  }
  return safe;
}
