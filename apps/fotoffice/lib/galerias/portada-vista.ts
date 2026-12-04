/**
 * De dónde sale la imagen de la portada de la galería del cliente, qué fecha muestra y cómo se cuentan
 * fotos y secciones. Módulo PURO: sin base, sin red y sin APIs de node.
 */

export type FuentePortada = { tipo: "subida"; clave: string } | { tipo: "foto"; clave: string } | { tipo: "texto" };

type FotoLista = { id: string; viewKey: string | null; tipo: "FOTO" | "VIDEO" };

/**
 * Orden: 1) la portada subida aparte; 2) la vista de la foto elegida como portada; 3) la primera FOTO lista
 * con vista (en el orden de la galería); 4) portada sólo de texto. Un video nunca es portada.
 * `fotosListas` tiene que venir sólo con las fotos LISTAS de la galería, ya ordenadas.
 */
export function elegirFuentePortada(g: { coverUploadKey: string | null; coverFotoId: string | null }, fotosListas: readonly FotoLista[]): FuentePortada {
  if (g.coverUploadKey) return { tipo: "subida", clave: g.coverUploadKey };
  const sirve = (f: FotoLista | undefined): f is FotoLista & { viewKey: string } => !!f && f.tipo === "FOTO" && !!f.viewKey;
  const elegida = g.coverFotoId ? fotosListas.find((f) => f.id === g.coverFotoId) : undefined;
  if (sirve(elegida)) return { tipo: "foto", clave: elegida.viewKey };
  const primera = fotosListas.find(sirve);
  if (primera?.viewKey) return { tipo: "foto", clave: primera.viewKey };
  return { tipo: "texto" };
}

const AR = "America/Argentina/Buenos_Aires";
const DIA_LARGO = { day: "numeric", month: "long", year: "numeric" } as const;
const diaDeColumnaDate = new Intl.DateTimeFormat("es-AR", { ...DIA_LARGO, timeZone: "UTC" });
const diaArgentino = new Intl.DateTimeFormat("es-AR", { ...DIA_LARGO, timeZone: AR });

/**
 * La fecha de la portada, p. ej. «14 de marzo de 2026». Primero la del evento del proyecto: es una columna de
 * sólo día (`@db.Date`) que Prisma devuelve como medianoche UTC, así que se lee en UTC (en hora argentina
 * caería el día anterior). Si no hay, la de publicación de la galería, en hora argentina.
 */
export function fechaDePortada(fechaEvento: Date | null, publicadaEn: Date | null): string | null {
  if (fechaEvento && !Number.isNaN(fechaEvento.getTime())) return diaDeColumnaDate.format(fechaEvento);
  if (publicadaEn && !Number.isNaN(publicadaEn.getTime())) return diaArgentino.format(publicadaEn);
  return null;
}

/** «120 fotos · 3 secciones» (sin secciones si no hay ninguna; null si no hay fotos). */
export function textoCantidades(fotos: number, secciones: number): string | null {
  if (fotos <= 0) return null;
  const f = fotos === 1 ? "1 foto" : `${fotos.toLocaleString("es-AR")} fotos`;
  if (secciones <= 0) return f;
  return `${f} · ${secciones === 1 ? "1 sección" : `${secciones.toLocaleString("es-AR")} secciones`}`;
}
