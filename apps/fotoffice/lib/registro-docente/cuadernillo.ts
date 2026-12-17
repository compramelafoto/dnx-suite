import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";

/**
 * Cuadernillo de una planificación (PDF). Módulo PURO: sin base de datos, sin R2 ni Next. Los archivos
 * los entrega `leerArchivo(clave)`, inyectado por quien lo llama.
 *
 * Orden: portada, índice, y por cada clase su hoja de título seguida de sus archivos (PDF e imágenes).
 * Se arma en dos pasadas: primero el contenido (para contar las páginas de cada clase) y después se
 * insertan al principio el índice y la portada.
 */

export const MAX_BYTES_CUADERNILLO = 150 * 1024 * 1024;

export type MaterialCuadernillo =
  | { tipo: "ARCHIVO"; titulo: string; clave: string; nombreArchivo: string; mime: string; tamano: number }
  | { tipo: "ENLACE"; titulo: string; url: string }
  | { tipo: "REFERENCIA"; titulo: string; referencia: string };

export type ClaseCuadernillo = {
  numero: number;
  titulo: string;
  temas: string;
  tarea: string | null;
  paraTraer: string | null;
  materiales: MaterialCuadernillo[];
};

export type EntradaCuadernillo = {
  portada: { titulo: string; lineas: string[] };
  unidades: { titulo: string; clases: ClaseCuadernillo[] }[];
};

export type FilaIndice = { nivel: "UNIDAD" | "CLASE"; texto: string; pagina: number };

const A4_ANCHO = 595;
const A4_ALTO = 842;
const MARGEN = 36;
const FILAS_POR_PAGINA = 40;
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

export function bytesDeArchivos(e: EntradaCuadernillo): number {
  let total = 0;
  for (const u of e.unidades) for (const c of u.clases) for (const m of c.materiales) if (m.tipo === "ARCHIVO") total += m.tamano;
  return total;
}

export function armarIndice(e: EntradaCuadernillo, paginasPorClase: number[], primeraPagina: number): FilaIndice[] {
  const filas: FilaIndice[] = [];
  let pagina = primeraPagina;
  let i = 0;
  e.unidades.forEach((u, ui) => {
    if (u.clases.length === 0) return;
    filas.push({ nivel: "UNIDAD", texto: /^\s*unidad\b/i.test(u.titulo) ? u.titulo : `Unidad ${ui + 1} · ${u.titulo}`, pagina });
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

type Fuentes = { normal: PDFFont; negrita: PDFFont };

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

/** Escribe texto hacia abajo y agrega páginas A4 cuando se acaba el lugar. */
class Escritor {
  page: PDFPage;
  y = A4_ALTO - MARGEN;
  constructor(
    private doc: PDFDocument,
    private f: Fuentes,
  ) {
    this.page = doc.addPage([A4_ANCHO, A4_ALTO]);
  }
  espacio(n: number) {
    this.y -= n;
  }
  texto(t: string, opts: { tam?: number; negrita?: boolean; gris?: boolean } = {}) {
    const tam = opts.tam ?? 11;
    const fuente = opts.negrita ? this.f.negrita : this.f.normal;
    const interlineado = tam * 1.3;
    for (const r of partirEnRenglones(t, fuente, tam, A4_ANCHO - MARGEN * 2)) {
      if (this.y - interlineado < MARGEN) {
        this.page = this.doc.addPage([A4_ANCHO, A4_ALTO]);
        this.y = A4_ALTO - MARGEN;
      }
      this.y -= interlineado;
      if (r) this.page.drawText(r, { x: MARGEN, y: this.y, size: tam, font: fuente, color: opts.gris ? rgb(0.4, 0.4, 0.4) : rgb(0.1, 0.1, 0.1) });
    }
  }
}

function paginaDeAviso(doc: PDFDocument, f: Fuentes, nombreArchivo: string) {
  const w = new Escritor(doc, f);
  w.espacio(120);
  w.texto(AVISO_ARCHIVO, { tam: 14, negrita: true });
  w.espacio(10);
  w.texto(nombreArchivo, { tam: 12 });
}

function descripcionMaterial(m: MaterialCuadernillo): string {
  if (m.tipo === "ARCHIVO") return `${m.titulo} (incluido a continuación)`;
  if (m.tipo === "ENLACE") return `${m.titulo}: ${m.url}`;
  return `${m.titulo}: ${m.referencia}`;
}

function hojaDeTitulo(doc: PDFDocument, f: Fuentes, unidad: string, c: ClaseCuadernillo) {
  const w = new Escritor(doc, f);
  w.texto(unidad, { tam: 9, gris: true });
  w.espacio(6);
  w.texto(`Clase ${c.numero} · ${c.titulo}`, { tam: 20, negrita: true });
  const seccion = (nombre: string, texto: string | null) => {
    if (!texto || !textoParaPdf(texto).replace(/\n/g, "").trim()) return;
    w.espacio(12);
    w.texto(nombre, { tam: 13, negrita: true });
    w.texto(texto);
  };
  seccion("Temas", c.temas);
  seccion("Tarea", c.tarea);
  seccion("Materiales para traer a clase", c.paraTraer);
  if (c.materiales.length > 0) {
    w.espacio(12);
    w.texto("Material de estudio", { tam: 13, negrita: true });
    for (const m of c.materiales) w.texto(`• ${descripcionMaterial(m)}`);
  }
}

async function agregarArchivo(
  doc: PDFDocument,
  f: Fuentes,
  m: Extract<MaterialCuadernillo, { tipo: "ARCHIVO" }>,
  leerArchivo: (clave: string) => Promise<Uint8Array>,
) {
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
    paginaDeAviso(doc, f, m.nombreArchivo);
  }
}

export async function armarCuadernillo(
  e: EntradaCuadernillo,
  leerArchivo: (clave: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f: Fuentes = { normal: await doc.embedFont(StandardFonts.Helvetica), negrita: await doc.embedFont(StandardFonts.HelveticaBold) };

  // Pasada 1: contenido de las clases, contando páginas.
  const paginasPorClase: number[] = [];
  for (const u of e.unidades) {
    for (const c of u.clases) {
      const inicio = doc.getPageCount();
      hojaDeTitulo(doc, f, u.titulo, c);
      for (const m of c.materiales) if (m.tipo === "ARCHIVO") await agregarArchivo(doc, f, m, leerArchivo);
      paginasPorClase.push(doc.getPageCount() - inicio);
    }
  }

  // Pasada 2: índice y portada al principio.
  const cantidadFilas = e.unidades.reduce((n, u) => n + (u.clases.length > 0 ? 1 + u.clases.length : 0), 0);
  const paginasIndice = Math.max(1, Math.ceil(cantidadFilas / FILAS_POR_PAGINA));
  const filas = armarIndice(e, paginasPorClase, 2 + paginasIndice);

  for (let p = 0; p < paginasIndice; p++) {
    const pagina = doc.insertPage(p, [A4_ANCHO, A4_ALTO]);
    let y = A4_ALTO - MARGEN;
    if (p === 0) {
      y -= 20;
      pagina.drawText("Índice", { x: MARGEN, y, size: 20, font: f.negrita, color: rgb(0.1, 0.1, 0.1) });
      y -= 14;
    }
    for (const fila of filas.slice(p * FILAS_POR_PAGINA, (p + 1) * FILAS_POR_PAGINA)) {
      y -= 17;
      const unidad = fila.nivel === "UNIDAD";
      const fuente = unidad ? f.negrita : f.normal;
      const tam = 10.5;
      const num = String(fila.pagina);
      const anchoNum = fuente.widthOfTextAtSize(num, tam);
      const sangria = unidad ? 0 : 14;
      let texto = textoParaPdf(fila.texto).replace(/\n/g, " ");
      const maxTexto = A4_ANCHO - MARGEN * 2 - sangria - anchoNum - 12;
      if (fuente.widthOfTextAtSize(texto, tam) > maxTexto) {
        while (texto.length > 1 && fuente.widthOfTextAtSize(`${texto}…`, tam) > maxTexto) texto = texto.slice(0, -1);
        texto = `${texto.trimEnd()}…`;
      }
      pagina.drawText(texto, { x: MARGEN + sangria, y, size: tam, font: fuente, color: rgb(0.1, 0.1, 0.1) });
      pagina.drawText(num, { x: A4_ANCHO - MARGEN - anchoNum, y, size: tam, font: fuente, color: rgb(0.1, 0.1, 0.1) });
    }
  }

  const portada = doc.insertPage(0, [A4_ANCHO, A4_ALTO]);
  const anchoUtil = A4_ANCHO - MARGEN * 2;
  let y = A4_ALTO - 260;
  for (const r of partirEnRenglones(e.portada.titulo, f.negrita, 30, anchoUtil)) {
    if (y < MARGEN) break;
    portada.drawText(r, { x: MARGEN, y, size: 30, font: f.negrita, color: rgb(0.1, 0.1, 0.1) });
    y -= 38;
  }
  y -= 16;
  for (const l of e.portada.lineas) {
    for (const r of partirEnRenglones(l, f.normal, 14, anchoUtil)) {
      if (y < MARGEN) break;
      portada.drawText(r, { x: MARGEN, y, size: 14, font: f.normal, color: rgb(0.3, 0.3, 0.3) });
      y -= 21;
    }
  }

  return doc.save();
}
