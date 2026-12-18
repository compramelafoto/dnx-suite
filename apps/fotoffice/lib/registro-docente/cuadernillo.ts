import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb, type RGB } from "pdf-lib";
import sharp from "sharp";
import { hayContenidoDeClase, opcionesPorDefecto, type EstiloExportar, type OpcionesExportar } from "./exportar-opciones";

/**
 * Cuadernillo de una planificación (PDF). Módulo PURO: sin base de datos, sin R2 ni Next. Los archivos
 * los entrega `leerArchivo(clave)`, inyectado por quien lo llama.
 *
 * Orden: portada, índice, presentación y por cada clase su hoja de título seguida de sus archivos (PDF e
 * imágenes). Se arma en dos pasadas: primero el contenido (para saber en qué página empieza cada clase)
 * y después se insertan al principio el índice y la portada.
 *
 * `opciones` elige el estilo (cálido, clásico, minimalista o compacto) y qué secciones se imprimen
 * (ver `exportar-opciones.ts`). Sin opciones sale el cuadernillo de siempre en el estilo por defecto.
 */

export const MAX_BYTES_CUADERNILLO = 150 * 1024 * 1024;

export type MaterialCuadernillo =
  | { tipo: "ARCHIVO"; titulo: string; clave: string; nombreArchivo: string; mime: string; tamano: number }
  | { tipo: "ENLACE"; titulo: string; url: string }
  | { tipo: "REFERENCIA"; titulo: string; referencia: string };

export type TpCuadernillo = { titulo: string; consignas: { texto: string; peso: number }[] };

export type ClaseCuadernillo = {
  numero: number;
  titulo: string;
  temas: string;
  tarea: string | null;
  paraTraer: string | null;
  materiales: MaterialCuadernillo[];
  /** Sólo en la exportación de la docente y si lo pidió: nunca llega a estudiantes. */
  tpModelo?: TpCuadernillo | null;
  /** Sólo en la exportación de la docente y si lo pidió: nunca llega a estudiantes. */
  notasPrivadas?: string | null;
};

export type EntradaCuadernillo = {
  portada: { titulo: string; lineas: string[] };
  /** Descripción general de la planificación. */
  presentacion?: string | null;
  unidades: { titulo: string; descripcion?: string | null; clases: ClaseCuadernillo[] }[];
};

export type FilaIndice = { nivel: "UNIDAD" | "CLASE"; texto: string; pagina: number };

const A4_ANCHO = 595;
const A4_ALTO = 842;
const MARGEN = 36;
const AVISO_ARCHIVO = "Este archivo no se pudo agregar al cuadernillo: bajalo aparte desde la clase";

// Caracteres de WinAnsi fuera de Latin-1 que Helvetica sí dibuja.
const EXTRA_WINANSI = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));

/** Deja sólo lo que Helvetica (WinAnsi) dibuja. \r\n → \n, tabs → espacio, espacios repetidos → uno. */
export function textoParaPdf(s: string): string {
  const base = s.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  let out = "";
  for (const ch of base) {
    const c = ch.codePointAt(0) ?? 0;
    if (ch === "\n" || (c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff) || EXTRA_WINANSI.has(ch)) out += ch;
    else if (c === 0xa0) out += " ";
  }
  return out
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim())
    .join("\n");
}

/** Bytes de los archivos que entran en el PDF (cero si no se incluyen los adjuntos). */
export function bytesDeArchivos(e: EntradaCuadernillo, opciones?: OpcionesExportar): number {
  if (opciones && !opciones.secciones.archivos) return 0;
  let total = 0;
  for (const u of e.unidades) for (const c of u.clases) for (const m of c.materiales) if (m.tipo === "ARCHIVO") total += m.tamano;
  return total;
}

/** «Unidad 2 · La cámara», salvo que la docente ya haya escrito «Unidad …» en el título. */
export function tituloUnidad(titulo: string, n: number): string {
  return /^\s*unidad\b/i.test(titulo) ? titulo : `Unidad ${n} · ${titulo}`;
}

export function armarIndice(e: EntradaCuadernillo, paginasPorClase: number[], primeraPagina: number): FilaIndice[] {
  const filas: FilaIndice[] = [];
  let pagina = primeraPagina;
  let i = 0;
  e.unidades.forEach((u, ui) => {
    if (u.clases.length === 0) return;
    filas.push({ nivel: "UNIDAD", texto: tituloUnidad(u.titulo, ui + 1), pagina });
    for (const c of u.clases) {
      filas.push({ nivel: "CLASE", texto: `Clase ${c.numero} · ${c.titulo}`, pagina });
      pagina += Math.max(1, paginasPorClase[i] ?? 1);
      i++;
    }
  });
  return filas;
}

export function medidasDeImagenEnPagina(w: number, h: number): { x: number; y: number; ancho: number; alto: number } {
  const maxAncho = A4_ANCHO - MARGEN * 2;
  const maxAlto = A4_ALTO - MARGEN * 2;
  const escala = Math.min(maxAncho / w, maxAlto / h);
  const ancho = w * escala;
  const alto = h * escala;
  return { x: (A4_ANCHO - ancho) / 2, y: (A4_ALTO - alto) / 2, ancho, alto };
}

/** Parte un texto en renglones que entren en `ancho`; las palabras larguísimas se cortan por letra. */
function partirEnRenglones(texto: string, fuente: PDFFont, tam: number, ancho: number): string[] {
  const renglones: string[] = [];
  const medir = (t: string) => fuente.widthOfTextAtSize(t, tam);
  for (const parrafo of textoParaPdf(texto).split("\n")) {
    if (!parrafo) {
      renglones.push("");
      continue;
    }
    let actual = "";
    for (const palabra of parrafo.split(" ")) {
      const candidato = actual ? `${actual} ${palabra}` : palabra;
      if (medir(candidato) <= ancho) {
        actual = candidato;
        continue;
      }
      if (actual) renglones.push(actual);
      actual = "";
      let resto = palabra;
      while (medir(resto) > ancho) {
        // Búsqueda binaria del largo máximo que entra (una palabra de miles de letras no puede costar O(n²)).
        let lo = 1;
        let hi = resto.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (medir(resto.slice(0, mid)) <= ancho) lo = mid;
          else hi = mid - 1;
        }
        const n = lo;
        renglones.push(resto.slice(0, n));
        resto = resto.slice(n);
      }
      actual = resto;
    }
    renglones.push(actual);
  }
  return renglones;
}


// ───────────────────────────── Estilos ─────────────────────────────

function hex(h: string): RGB {
  return rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
}

type Tema = {
  fuentes: { normal: StandardFonts; negrita: StandardFonts; cursiva: StandardFonts };
  /** Margen izquierdo y derecho. */
  mx: number;
  arriba: number;
  abajo: number;
  tam: number;
  interlineado: number;
  tamClase: number;
  color: { texto: RGB; suave: RGB; acento: RGB; linea: RGB; fondo?: RGB; acentoSuave?: RGB; aviso?: RGB; avisoSuave?: RGB; tp?: RGB; tpSuave?: RGB };
  /** Cada clase arranca en hoja nueva (salvo que no haya nada más que títulos). */
  hojaPorClase: boolean;
  /** La portada ocupa una hoja propia; si no, va como encabezado arriba del contenido. */
  portadaEnHoja: boolean;
  altoFilaIndice: number;
  /** Ancho de la columna de etiquetas («Temas», «Tarea»…) en el estilo compacto. */
  columnaEtiqueta?: number;
};

const TEMAS: Record<EstiloExportar, Tema> = {
  calido: {
    fuentes: { normal: StandardFonts.Helvetica, negrita: StandardFonts.HelveticaBold, cursiva: StandardFonts.HelveticaOblique },
    mx: 48,
    arriba: 58,
    abajo: 54,
    tam: 10.5,
    interlineado: 1.45,
    tamClase: 21,
    color: {
      texto: hex("#1f2937"),
      suave: hex("#78716c"),
      acento: hex("#0f766e"),
      linea: hex("#efe7da"),
      fondo: hex("#fbf8f3"),
      acentoSuave: hex("#ccfbf1"),
      aviso: hex("#b45309"),
      avisoSuave: hex("#fef3c7"),
      tp: hex("#be123c"),
      tpSuave: hex("#ffe4e6"),
    },
    hojaPorClase: true,
    portadaEnHoja: true,
    altoFilaIndice: 19,
  },
  clasico: {
    fuentes: { normal: StandardFonts.TimesRoman, negrita: StandardFonts.TimesRomanBold, cursiva: StandardFonts.TimesRomanItalic },
    mx: 78,
    arriba: 70,
    abajo: 62,
    tam: 12,
    interlineado: 1.35,
    tamClase: 22,
    color: { texto: hex("#111827"), suave: hex("#4b5563"), acento: hex("#1e3a8a"), linea: hex("#dc2626"), aviso: hex("#1e3a8a") },
    hojaPorClase: true,
    portadaEnHoja: true,
    altoFilaIndice: 20,
  },
  minimalista: {
    fuentes: { normal: StandardFonts.Helvetica, negrita: StandardFonts.HelveticaBold, cursiva: StandardFonts.HelveticaOblique },
    mx: 64,
    arriba: 72,
    abajo: 64,
    tam: 10.5,
    interlineado: 1.5,
    tamClase: 19,
    color: { texto: rgb(0, 0, 0), suave: rgb(0.35, 0.35, 0.35), acento: rgb(0, 0, 0), linea: rgb(0, 0, 0) },
    hojaPorClase: true,
    portadaEnHoja: true,
    altoFilaIndice: 18,
  },
  compacto: {
    fuentes: { normal: StandardFonts.Helvetica, negrita: StandardFonts.HelveticaBold, cursiva: StandardFonts.HelveticaOblique },
    mx: 34,
    arriba: 46,
    abajo: 36,
    tam: 8.8,
    interlineado: 1.28,
    tamClase: 11,
    color: { texto: hex("#111827"), suave: hex("#64748b"), acento: hex("#334155"), linea: hex("#cbd5e1") },
    hojaPorClase: false,
    portadaEnHoja: false,
    altoFilaIndice: 13,
    columnaEtiqueta: 84,
  },
};

type Fuentes = { normal: PDFFont; negrita: PDFFont; cursiva: PDFFont };
type TipoFuente = keyof Fuentes;

type Ctx = {
  doc: PDFDocument;
  f: Fuentes;
  t: Tema;
  estilo: EstiloExportar;
  op: OpcionesExportar;
  tituloPlan: string;
  /** Páginas dibujadas por el armado (no los PDF ni las fotos adjuntas): llevan número al pie. */
  propias: Set<PDFPage>;
};

/** Rectángulo de esquinas redondeadas; (x, yArriba) es la esquina superior izquierda. */
function recuadroRedondeado(page: PDFPage, x: number, yArriba: number, ancho: number, alto: number, r: number, o: { color?: RGB; borde?: RGB; grosor?: number }) {
  const rr = Math.min(r, alto / 2, ancho / 2);
  const d = `M ${rr} 0 H ${ancho - rr} Q ${ancho} 0 ${ancho} ${rr} V ${alto - rr} Q ${ancho} ${alto} ${ancho - rr} ${alto} H ${rr} Q 0 ${alto} 0 ${alto - rr} V ${rr} Q 0 0 ${rr} 0 Z`;
  page.drawSvgPath(d, { x, y: yArriba, color: o.color, borderColor: o.borde, borderWidth: o.borde ? (o.grosor ?? 1) : 0 });
}

/** Fondo y adornos fijos de cada hoja según el estilo. */
function decorarPagina(c: Ctx, page: PDFPage) {
  const { t } = c;
  if (c.estilo === "calido") {
    page.drawRectangle({ x: 0, y: 0, width: A4_ANCHO, height: A4_ALTO, color: t.color.fondo });
    page.drawRectangle({ x: 0, y: A4_ALTO - 8, width: A4_ANCHO, height: 8, color: t.color.acento });
  } else if (c.estilo === "clasico") {
    // Margen rojo de carpeta y renglón azul arriba.
    page.drawLine({ start: { x: t.mx - 16, y: 0 }, end: { x: t.mx - 16, y: A4_ALTO }, thickness: 0.9, color: t.color.linea });
    page.drawLine({ start: { x: 0, y: A4_ALTO - 44 }, end: { x: A4_ANCHO, y: A4_ALTO - 44 }, thickness: 0.6, color: hex("#93c5fd") });
  } else if (c.estilo === "compacto") {
    const titulo = recortar(textoParaPdf(c.tituloPlan).replace(/\n/g, " "), c.f.normal, 7.5, A4_ANCHO - t.mx * 2 - 40);
    page.drawText(titulo, { x: t.mx, y: A4_ALTO - 26, size: 7.5, font: c.f.normal, color: t.color.suave });
    page.drawLine({ start: { x: t.mx, y: A4_ALTO - 31 }, end: { x: A4_ANCHO - t.mx, y: A4_ALTO - 31 }, thickness: 0.5, color: t.color.linea });
  }
}

function recortar(texto: string, fuente: PDFFont, tam: number, max: number): string {
  if (fuente.widthOfTextAtSize(texto, tam) <= max) return texto;
  let s = texto;
  while (s.length > 1 && fuente.widthOfTextAtSize(`${s}…`, tam) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

type OpcionesTexto = { tam?: number; fuente?: TipoFuente; color?: RGB; sangria?: number; ancho?: number; centrado?: boolean; derecha?: boolean };

/** Escribe texto hacia abajo y agrega páginas A4 cuando se acaba el lugar. */
class Escritor {
  page!: PDFPage;
  y = 0;
  private pendiente = true;
  constructor(private c: Ctx) {}

  get ancho() {
    return A4_ANCHO - this.c.t.mx * 2;
  }
  get vacia() {
    return this.pendiente || this.y >= A4_ALTO - this.c.t.arriba - 0.5;
  }
  nuevaPagina() {
    this.page = this.c.doc.addPage([A4_ANCHO, A4_ALTO]);
    this.c.propias.add(this.page);
    decorarPagina(this.c, this.page);
    this.y = A4_ALTO - this.c.t.arriba;
    this.pendiente = false;
  }
  /** Lo próximo que se escriba arranca en hoja nueva (después de un adjunto, o al cambiar de clase). */
  cortar() {
    this.pendiente = true;
  }
  /** Asegura `alto` puntos libres; si no hay, pasa de hoja. */
  lugar(alto: number) {
    if (this.pendiente || this.y - alto < this.c.t.abajo) this.nuevaPagina();
  }
  espacio(n: number) {
    if (!this.vacia) this.y -= n;
  }
  renglones(texto: string, o: OpcionesTexto = {}): string[] {
    const tam = o.tam ?? this.c.t.tam;
    return partirEnRenglones(texto, this.c.f[o.fuente ?? "normal"], tam, o.ancho ?? this.ancho - (o.sangria ?? 0));
  }
  interlineado(tam?: number) {
    return (tam ?? this.c.t.tam) * this.c.t.interlineado;
  }
  /** Devuelve dónde quedó el primer renglón (para poner una etiqueta al lado). */
  texto(texto: string, o: OpcionesTexto = {}): { page: PDFPage; y: number } | null {
    const tam = o.tam ?? this.c.t.tam;
    const fuente = this.c.f[o.fuente ?? "normal"];
    const paso = this.interlineado(tam);
    const anchoLinea = o.ancho ?? this.ancho - (o.sangria ?? 0);
    let primero: { page: PDFPage; y: number } | null = null;
    for (const r of partirEnRenglones(texto, fuente, tam, anchoLinea)) {
      this.lugar(paso);
      this.y -= paso;
      if (!primero) primero = { page: this.page, y: this.y };
      if (!r) continue;
      let x = this.c.t.mx + (o.sangria ?? 0);
      if (o.centrado) x = this.c.t.mx + (this.ancho - fuente.widthOfTextAtSize(r, tam)) / 2;
      if (o.derecha) x = A4_ANCHO - this.c.t.mx - fuente.widthOfTextAtSize(r, tam);
      this.page.drawText(r, { x, y: this.y + tam * 0.22, size: tam, font: fuente, color: o.color ?? this.c.t.color.texto });
    }
    return primero;
  }
  linea(o: { color?: RGB; grosor?: number; desde?: number; largo?: number } = {}) {
    const x = this.c.t.mx + (o.desde ?? 0);
    this.page.drawLine({ start: { x, y: this.y }, end: { x: x + (o.largo ?? this.ancho - (o.desde ?? 0)), y: this.y }, thickness: o.grosor ?? 0.6, color: o.color ?? this.c.t.color.linea });
  }
}

function hayTexto(t: string | null | undefined): t is string {
  return !!t && textoParaPdf(t).replace(/\n/g, "").trim().length > 0;
}

/**
 * Bloque de texto con título. En el cálido y el clásico, los avisos van en un recuadro si entran
 * enteros en lo que queda de la hoja; si no, se escriben sin recuadro (un recuadro partido se ve roto).
 */
function seccion(
  c: Ctx,
  w: Escritor,
  nombre: string,
  cuerpo: string | string[],
  tono: "normal" | "aviso" | "tp" | "privado" = "normal",
  /** Nombre corto para la columna de etiquetas del compacto. */
  corto = nombre,
) {
  const { t, estilo } = c;
  const lineas = Array.isArray(cuerpo) ? cuerpo : [cuerpo];

  if (estilo === "compacto") {
    const col = t.columnaEtiqueta ?? 80;
    const etiqueta = recortar(textoParaPdf(corto), c.f.negrita, t.tam - 0.6, col - 6);
    w.espacio(3);
    let primero: { page: PDFPage; y: number } | null = null;
    for (const l of lineas) {
      const p = w.texto(l, { sangria: col });
      primero ??= p;
    }
    if (primero) primero.page.drawText(etiqueta, { x: t.mx, y: primero.y + t.tam * 0.22, size: t.tam - 0.6, font: c.f.negrita, color: tono === "privado" ? t.color.suave : t.color.acento });
    return;
  }

  const tamTitulo = estilo === "clasico" ? 13 : estilo === "minimalista" ? 8 : 9;
  const tituloImpreso = estilo === "clasico" ? textoParaPdf(nombre) : textoParaPdf(nombre).toUpperCase();
  const pad = 12;
  const conRecuadro = (estilo === "calido" && tono !== "normal") || (estilo === "clasico" && (tono === "aviso" || tono === "tp"));

  w.espacio(estilo === "minimalista" ? 18 : 14);

  if (conRecuadro) {
    const anchoInterior = w.ancho - pad * 2;
    const renglones = lineas.flatMap((l) => w.renglones(l, { ancho: anchoInterior }));
    const alto = pad * 2 + w.interlineado(tamTitulo) + 4 + renglones.length * w.interlineado();
    const entra = alto <= A4_ALTO - t.arriba - t.abajo;
    if (entra) {
      w.lugar(alto);
      const fondo =
        estilo === "clasico" ? undefined : tono === "aviso" ? t.color.avisoSuave : tono === "tp" ? t.color.tpSuave : hex("#f5f5f4");
      const borde = estilo === "clasico" ? t.color.acento : undefined;
      recuadroRedondeado(w.page, t.mx, w.y, w.ancho, alto, estilo === "clasico" ? 3 : 12, { color: fondo, borde, grosor: 0.8 });
      if (estilo === "calido") {
        const barra = tono === "aviso" ? t.color.aviso : tono === "tp" ? t.color.tp : t.color.suave;
        w.page.drawRectangle({ x: t.mx, y: w.y - alto + 10, width: 3, height: alto - 20, color: barra });
      }
      w.y -= pad;
      const colorTitulo = estilo === "clasico" ? t.color.acento : tono === "aviso" ? t.color.aviso : tono === "tp" ? t.color.tp : t.color.suave;
      w.texto(tituloImpreso, { tam: tamTitulo, fuente: "negrita", color: colorTitulo, sangria: pad, ancho: anchoInterior });
      w.y -= 4;
      for (const l of lineas) w.texto(l, { sangria: pad, ancho: anchoInterior });
      w.y -= pad;
      return;
    }
  }

  if (estilo === "minimalista") {
    w.lugar(w.interlineado(tamTitulo) + 8 + w.interlineado());
    w.linea({ grosor: 0.4 });
    w.y -= 6;
  } else {
    w.lugar(w.interlineado(tamTitulo) + 4 + w.interlineado());
  }
  const colorTitulo = estilo === "clasico" ? t.color.acento : estilo === "minimalista" ? t.color.texto : tono === "privado" ? t.color.suave : t.color.acento;
  const p = w.texto(tituloImpreso, { tam: tamTitulo, fuente: "negrita", color: colorTitulo });
  if (estilo === "clasico" && p) {
    const ancho = c.f.negrita.widthOfTextAtSize(tituloImpreso, tamTitulo);
    p.page.drawLine({ start: { x: t.mx, y: p.y - 1 }, end: { x: t.mx + ancho, y: p.y - 1 }, thickness: 0.6, color: t.color.acento });
  }
  w.y -= estilo === "clasico" ? 4 : 3;
  for (const l of lineas) w.texto(l, { fuente: tono === "privado" ? "cursiva" : "normal" });
}

function descripcionMaterial(m: MaterialCuadernillo, archivosAdentro: boolean): string {
  if (m.tipo === "ARCHIVO") return archivosAdentro ? `${m.titulo} (incluido a continuación)` : `${m.titulo} (archivo aparte: ${m.nombreArchivo})`;
  if (m.tipo === "ENLACE") return `${m.titulo}: ${m.url}`;
  return `${m.titulo}: ${m.referencia}`;
}

/** Título de la unidad al empezar sus clases (con su descripción, si se pidió). */
function bloqueUnidad(c: Ctx, w: Escritor, titulo: string, descripcion: string | null | undefined) {
  const { t, estilo } = c;
  const tam = estilo === "compacto" ? 10.5 : estilo === "clasico" ? 15 : 14;
  w.espacio(estilo === "compacto" ? 10 : 4);
  w.lugar(w.interlineado(tam) * 2 + 20);
  if (estilo === "calido") {
    const texto = textoParaPdf(titulo).replace(/\n/g, " ");
    const tamPill = 9;
    const visible = recortar(texto, c.f.negrita, tamPill, w.ancho - 24);
    const anchoPill = c.f.negrita.widthOfTextAtSize(visible, tamPill) + 22;
    const alto = 20;
    recuadroRedondeado(w.page, t.mx, w.y, anchoPill, alto, 10, { color: t.color.acentoSuave });
    w.page.drawText(visible, { x: t.mx + 11, y: w.y - 13.5, size: tamPill, font: c.f.negrita, color: t.color.acento });
    w.y -= alto + 6;
  } else if (estilo === "compacto") {
    w.page.drawRectangle({ x: t.mx, y: w.y - w.interlineado(tam) - 3, width: w.ancho, height: w.interlineado(tam) + 4, color: hex("#f1f5f9") });
    w.texto(titulo, { tam, fuente: "negrita", color: t.color.acento, sangria: 6 });
    w.y -= 3;
  } else if (estilo === "clasico") {
    w.texto(titulo, { tam, fuente: "cursiva", color: t.color.suave, derecha: true });
  } else {
    w.texto(titulo.toUpperCase(), { tam: 8.5, fuente: "negrita", color: t.color.suave });
  }
  if (c.op.secciones.descripcionUnidad && hayTexto(descripcion)) {
    w.espacio(2);
    w.texto(descripcion, { fuente: estilo === "compacto" ? "normal" : "cursiva", color: t.color.suave, sangria: estilo === "compacto" ? 6 : 0 });
    w.espacio(estilo === "compacto" ? 2 : 6);
  }
}

/** Etiqueta chica de la unidad arriba de cada hoja de clase que no es la primera de su unidad. */
function etiquetaUnidad(c: Ctx, w: Escritor, titulo: string) {
  const { t, estilo } = c;
  if (estilo === "clasico") w.texto(titulo, { tam: 10, fuente: "cursiva", color: t.color.suave, derecha: true });
  else if (estilo === "minimalista") w.texto(titulo.toUpperCase(), { tam: 8, fuente: "negrita", color: t.color.suave });
  else w.texto(titulo, { tam: 9, color: t.color.suave });
  w.espacio(4);
}

function tituloClase(c: Ctx, w: Escritor, cl: ClaseCuadernillo) {
  const { t, estilo } = c;
  const texto = `Clase ${cl.numero} · ${cl.titulo}`;
  if (estilo === "compacto") {
    w.espacio(7);
    w.lugar(w.interlineado(t.tamClase) + w.interlineado() + 6);
    w.linea({ grosor: 0.4 });
    w.y -= 3;
    w.texto(texto, { tam: t.tamClase, fuente: "negrita" });
    return;
  }
  if (estilo === "clasico") {
    w.espacio(6);
    w.texto(texto, { tam: t.tamClase, fuente: "negrita", color: t.color.acento, centrado: true });
    w.y -= 6;
    const largo = Math.min(w.ancho, 180);
    w.linea({ color: t.color.linea, grosor: 0.8, desde: (w.ancho - largo) / 2, largo });
    w.y -= 2.5;
    w.linea({ color: t.color.linea, grosor: 0.8, desde: (w.ancho - largo) / 2, largo });
    w.y -= 6;
    return;
  }
  w.espacio(4);
  w.texto(texto, { tam: t.tamClase, fuente: estilo === "minimalista" ? "normal" : "negrita", color: estilo === "calido" ? t.color.texto : t.color.texto });
  w.y -= 8;
  if (estilo === "calido") {
    w.page.drawRectangle({ x: t.mx, y: w.y, width: 44, height: 3, color: t.color.acento });
    w.y -= 4;
  } else {
    w.linea({ grosor: 0.5 });
  }
}

function contenidoClase(c: Ctx, w: Escritor, cl: ClaseCuadernillo) {
  const s = c.op.secciones;
  if (s.temas && hayTexto(cl.temas)) seccion(c, w, "Temas", cl.temas);
  if (s.tarea && hayTexto(cl.tarea)) seccion(c, w, "Tarea", cl.tarea);
  if (s.paraTraer && hayTexto(cl.paraTraer)) seccion(c, w, "Materiales para traer a clase", cl.paraTraer, "aviso", "Para traer");
  if (s.tpModelo && cl.tpModelo && cl.tpModelo.consignas.length > 0) {
    const tp = cl.tpModelo;
    const consignas = tp.consignas.map((k, i) => `${i + 1}. ${k.texto} (${k.peso} %)`);
    seccion(c, w, "Trabajo práctico modelo", [`«${tp.titulo}»`, ...consignas], "tp", "Trabajo práctico");
  }
  if (s.materiales && cl.materiales.length > 0) {
    seccion(c, w, "Material de estudio", cl.materiales.map((m) => `• ${descripcionMaterial(m, s.archivos)}`), "normal", "Material");
  }
  if (s.notasPrivadas && hayTexto(cl.notasPrivadas)) seccion(c, w, "Notas privadas (sólo para la docente)", cl.notasPrivadas, "privado", "Notas privadas");
}

function paginaDeAviso(c: Ctx, nombreArchivo: string) {
  const w = new Escritor(c);
  w.nuevaPagina();
  w.espacio(120);
  w.texto(AVISO_ARCHIVO, { tam: 14, fuente: "negrita" });
  w.espacio(10);
  w.texto(nombreArchivo, { tam: 12 });
}

async function agregarArchivo(
  c: Ctx,
  m: Extract<MaterialCuadernillo, { tipo: "ARCHIVO" }>,
  leerArchivo: (clave: string) => Promise<Uint8Array>,
) {
  const { doc } = c;
  const antes = doc.getPageCount();
  // Un fallo de lectura (R2 caído, timeout) es pasajero: se propaga y no se guarda nada.
  const bytes = await leerArchivo(m.clave);
  try {
    const mime = m.mime.toLowerCase();
    if (mime === "application/pdf") {
      const origen = await PDFDocument.load(bytes, { ignoreEncryption: false });
      const copiadas = await doc.copyPages(origen, origen.getPageIndices());
      if (copiadas.length === 0) throw new Error("PDF sin páginas");
      for (const p of copiadas) doc.addPage(p);
    } else if (mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png" || mime === "image/webp") {
      // pdf-lib ignora la orientación EXIF: sharp la aplica (rotate) y re-codifica ya derecha.
      // Se achica antes de codificar para no cargar fotos de 12 megapíxeles en memoria ni en el PDF.
      const base = () => sharp(bytes).rotate().resize({ width: 1700, height: 2400, fit: "inside", withoutEnlargement: true });
      let img;
      if (mime === "image/png" && (await sharp(bytes).metadata()).hasAlpha) img = await doc.embedPng(await base().png().toBuffer());
      else if (mime === "image/jpeg" || mime === "image/jpg") img = await doc.embedJpg(await base().jpeg({ quality: 85 }).toBuffer());
      else img = await doc.embedJpg(await base().flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer());
      const pagina = doc.addPage([A4_ANCHO, A4_ALTO]);
      const { x, y, ancho, alto } = medidasDeImagenEnPagina(img.width, img.height);
      pagina.drawImage(img, { x, y, width: ancho, height: alto });
    } else {
      throw new Error(`Tipo no soportado: ${m.mime}`);
    }
  } catch {
    // Archivo dañado, con clave o de un tipo que no se puede incluir: dejar el documento como estaba
    // antes de este archivo y poner una sola página de aviso.
    while (doc.getPageCount() > antes) doc.removePage(doc.getPageCount() - 1);
    paginaDeAviso(c, m.nombreArchivo);
  }
}

/** Encabezado de la portada cuando el estilo no le da hoja propia (compacto). */
function encabezadoPortada(c: Ctx, w: Escritor, p: EntradaCuadernillo["portada"]) {
  const { t } = c;
  w.lugar(60);
  w.texto(p.titulo, { tam: 17, fuente: "negrita" });
  w.espacio(2);
  w.texto(p.lineas.join("  ·  "), { tam: 9, color: t.color.suave });
  w.y -= 6;
  w.linea({ grosor: 1, color: t.color.acento });
  w.y -= 2;
}

function dibujarPortada(c: Ctx, page: PDFPage, p: EntradaCuadernillo["portada"]) {
  const { t, f, estilo } = c;
  const anchoUtil = A4_ANCHO - t.mx * 2;
  if (estilo === "calido") {
    page.drawRectangle({ x: 0, y: A4_ALTO - 380, width: A4_ANCHO, height: 380, color: t.color.acento });
    page.drawRectangle({ x: t.mx, y: A4_ALTO - 120, width: 56, height: 5, color: t.color.acentoSuave });
    let y = A4_ALTO - 175;
    for (const r of partirEnRenglones(p.titulo, f.negrita, 32, anchoUtil).slice(0, 5)) {
      page.drawText(r, { x: t.mx, y, size: 32, font: f.negrita, color: rgb(1, 1, 1) });
      y -= 40;
    }
    y = A4_ALTO - 430;
    for (const l of p.lineas) {
      for (const r of partirEnRenglones(l, f.normal, 14, anchoUtil)) {
        if (y < t.abajo) break;
        page.drawText(r, { x: t.mx, y, size: 14, font: f.normal, color: t.color.texto });
        y -= 22;
      }
    }
    return;
  }
  if (estilo === "clasico") {
    recuadroRedondeado(page, 40, A4_ALTO - 40, A4_ANCHO - 80, A4_ALTO - 80, 0, { borde: t.color.acento, grosor: 2 });
    recuadroRedondeado(page, 46, A4_ALTO - 46, A4_ANCHO - 92, A4_ALTO - 92, 0, { borde: t.color.acento, grosor: 0.6 });
    let y = A4_ALTO - 290;
    const centro = (r: string, tam: number, fuente: PDFFont) => (A4_ANCHO - fuente.widthOfTextAtSize(r, tam)) / 2;
    for (const r of partirEnRenglones(p.titulo, f.negrita, 30, anchoUtil).slice(0, 5)) {
      page.drawText(r, { x: centro(r, 30, f.negrita), y, size: 30, font: f.negrita, color: t.color.acento });
      y -= 38;
    }
    y -= 4;
    page.drawLine({ start: { x: A4_ANCHO / 2 - 80, y }, end: { x: A4_ANCHO / 2 + 80, y }, thickness: 1, color: t.color.linea });
    y -= 34;
    for (const l of p.lineas) {
      for (const r of partirEnRenglones(l, f.cursiva, 15, anchoUtil)) {
        if (y < t.abajo) break;
        page.drawText(r, { x: centro(r, 15, f.cursiva), y, size: 15, font: f.cursiva, color: t.color.texto });
        y -= 23;
      }
    }
    return;
  }
  // Minimalista: título abajo a la izquierda, sin color ni rellenos.
  const renglones = partirEnRenglones(p.titulo, f.normal, 34, anchoUtil).slice(0, 5);
  let y = 300 + renglones.length * 40;
  for (const r of renglones) {
    page.drawText(r, { x: t.mx, y, size: 34, font: f.normal, color: t.color.texto });
    y -= 40;
  }
  y -= 4;
  page.drawLine({ start: { x: t.mx, y }, end: { x: A4_ANCHO - t.mx, y }, thickness: 0.6, color: t.color.texto });
  y -= 26;
  for (const l of p.lineas) {
    for (const r of partirEnRenglones(l, f.normal, 12, anchoUtil)) {
      if (y < t.abajo) break;
      page.drawText(r, { x: t.mx, y, size: 12, font: f.normal, color: t.color.texto });
      y -= 18;
    }
  }
}

function filasPorPaginaIndice(t: Tema): number {
  return Math.max(10, Math.floor((A4_ALTO - t.arriba - t.abajo - 50) / t.altoFilaIndice));
}

function dibujarIndice(c: Ctx, page: PDFPage, filas: FilaIndice[], primera: boolean) {
  const { t, f, estilo } = c;
  let y = A4_ALTO - t.arriba;
  if (primera) {
    y -= 20;
    const fuente = estilo === "minimalista" ? f.normal : f.negrita;
    const color = estilo === "calido" || estilo === "clasico" ? t.color.acento : t.color.texto;
    const x = estilo === "clasico" ? (A4_ANCHO - fuente.widthOfTextAtSize("Índice", 22)) / 2 : t.mx;
    page.drawText("Índice", { x, y, size: estilo === "compacto" ? 14 : 22, font: fuente, color });
    y -= estilo === "compacto" ? 8 : 18;
  }
  const tam = estilo === "compacto" ? 8.8 : estilo === "clasico" ? 12 : 10.5;
  for (const fila of filas) {
    y -= t.altoFilaIndice;
    const unidad = fila.nivel === "UNIDAD";
    const fuente = unidad ? f.negrita : f.normal;
    const color = unidad && (estilo === "calido" || estilo === "clasico") ? t.color.acento : t.color.texto;
    const num = String(fila.pagina);
    const anchoNum = fuente.widthOfTextAtSize(num, tam);
    const sangria = unidad ? 0 : 14;
    const maxTexto = A4_ANCHO - t.mx * 2 - sangria - anchoNum - 12;
    const texto = recortar(textoParaPdf(fila.texto).replace(/\n/g, " "), fuente, tam, maxTexto);
    if (unidad && estilo === "calido") {
      recuadroRedondeado(page, t.mx - 8, y + tam + 4, A4_ANCHO - t.mx * 2 + 16, tam + 9, 6, { color: t.color.acentoSuave });
    }
    page.drawText(texto, { x: t.mx + sangria, y, size: tam, font: fuente, color });
    page.drawText(num, { x: A4_ANCHO - t.mx - anchoNum, y, size: tam, font: fuente, color });
    if (estilo === "clasico") {
      // Puntos guía entre el título y el número.
      const desde = t.mx + sangria + fuente.widthOfTextAtSize(texto, tam) + 6;
      const hasta = A4_ANCHO - t.mx - anchoNum - 6;
      if (hasta - desde > 10) page.drawLine({ start: { x: desde, y: y + 1 }, end: { x: hasta, y: y + 1 }, thickness: 0.8, color: t.color.suave, dashArray: [0.8, 3] });
    }
  }
}

function numerarPaginas(c: Ctx, sinNumero: PDFPage | null) {
  const { t, f, estilo } = c;
  c.doc.getPages().forEach((p, i) => {
    if (!c.propias.has(p) || p === sinNumero) return;
    const num = estilo === "clasico" ? `— ${i + 1} —` : String(i + 1);
    const fuente = estilo === "clasico" ? f.cursiva : f.normal;
    const tam = estilo === "compacto" ? 7.5 : 9;
    const ancho = fuente.widthOfTextAtSize(num, tam);
    const x = estilo === "calido" || estilo === "clasico" ? (A4_ANCHO - ancho) / 2 : A4_ANCHO - t.mx - ancho;
    p.drawText(num, { x, y: Math.max(18, t.abajo / 2 - 4), size: tam, font: fuente, color: t.color.suave });
  });
}

export async function armarCuadernillo(
  e: EntradaCuadernillo,
  leerArchivo: (clave: string) => Promise<Uint8Array>,
  opciones: OpcionesExportar = opcionesPorDefecto(),
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const t = TEMAS[opciones.estilo] ?? TEMAS.calido;
  const f: Fuentes = {
    normal: await doc.embedFont(t.fuentes.normal),
    negrita: await doc.embedFont(t.fuentes.negrita),
    cursiva: await doc.embedFont(t.fuentes.cursiva),
  };
  const c: Ctx = { doc, f, t, estilo: opciones.estilo, op: opciones, tituloPlan: e.portada.titulo, propias: new Set() };
  const s = opciones.secciones;
  // Sin nada más que títulos, una hoja por clase sería papel en blanco: queda un temario corrido.
  const hojaPorClase = t.hojaPorClase && hayContenidoDeClase(s);
  const portadaEnHoja = s.portada && t.portadaEnHoja;

  // Pasada 1: contenido, anotando en qué página (base 0) empieza cada clase.
  const w = new Escritor(c);
  if (s.portada && !t.portadaEnHoja) encabezadoPortada(c, w, e.portada);
  if (s.descripcionPlan && hayTexto(e.presentacion)) {
    seccion(c, w, "Presentación", e.presentacion);
    if (hojaPorClase) w.cortar();
  }
  const inicios: number[] = [];
  for (const [ui, u] of e.unidades.entries()) {
    const titulo = tituloUnidad(u.titulo, ui + 1);
    for (const [ci, cl] of u.clases.entries()) {
      if (hojaPorClase) w.cortar();
      if (ci === 0) bloqueUnidad(c, w, titulo, u.descripcion);
      else if (hojaPorClase) {
        w.lugar(40);
        etiquetaUnidad(c, w, titulo);
      }
      w.lugar(w.interlineado(t.tamClase) + w.interlineado() + 20);
      inicios.push(doc.getPageCount() - 1);
      tituloClase(c, w, cl);
      contenidoClase(c, w, cl);
      if (s.archivos) {
        const archivos = cl.materiales.filter((m): m is Extract<MaterialCuadernillo, { tipo: "ARCHIVO" }> => m.tipo === "ARCHIVO");
        for (const m of archivos) await agregarArchivo(c, m, leerArchivo);
        // Lo que siga va después de los adjuntos, nunca en una hoja anterior a ellos.
        if (archivos.length > 0) w.cortar();
      }
    }
  }
  if (doc.getPageCount() === 0) w.nuevaPagina();

  // Pasada 2: índice y portada al principio.
  let delante = portadaEnHoja ? 1 : 0;
  if (s.indice) {
    const porPagina = filasPorPaginaIndice(t);
    const cantidadFilas = e.unidades.reduce((n, u) => n + (u.clases.length > 0 ? 1 + u.clases.length : 0), 0);
    const paginasIndice = Math.max(1, Math.ceil(cantidadFilas / porPagina));
    delante += paginasIndice;
    const filas: FilaIndice[] = [];
    let i = 0;
    e.unidades.forEach((u, ui) => {
      if (u.clases.length === 0) return;
      filas.push({ nivel: "UNIDAD", texto: tituloUnidad(u.titulo, ui + 1), pagina: inicios[i] + delante + 1 });
      for (const cl of u.clases) {
        filas.push({ nivel: "CLASE", texto: `Clase ${cl.numero} · ${cl.titulo}`, pagina: inicios[i] + delante + 1 });
        i++;
      }
    });
    for (let p = 0; p < paginasIndice; p++) {
      const pagina = doc.insertPage(p, [A4_ANCHO, A4_ALTO]);
      c.propias.add(pagina);
      decorarPagina(c, pagina);
      dibujarIndice(c, pagina, filas.slice(p * porPagina, (p + 1) * porPagina), p === 0);
    }
  }

  let portada: PDFPage | null = null;
  if (portadaEnHoja) {
    portada = doc.insertPage(0, [A4_ANCHO, A4_ALTO]);
    c.propias.add(portada);
    if (c.estilo === "calido") portada.drawRectangle({ x: 0, y: 0, width: A4_ANCHO, height: A4_ALTO, color: t.color.fondo });
    dibujarPortada(c, portada, e.portada);
  }

  numerarPaginas(c, portada);
  return doc.save();
}
