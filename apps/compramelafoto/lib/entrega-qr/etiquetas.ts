import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import { geometriaDeEtiqueta } from "@/lib/design-v2/produccion-reglas";
import { aNombreDe, nombreSinContacto } from "@/lib/print-batches/puerta-del-lab";

/**
 * Etiqueta única de los sobres (pedidos comunes y escolares): A4, 3 columnas × 8 filas, el texto a la
 * izquierda y el QR de entrega (`/q/<codigo>`) a la derecha. Sin base de datos ni `server-only`, para
 * poder probarla; quien la usa arma los datos. Nunca lleva correo, teléfono ni total.
 */

export type EtiquetaDeSobre =
  | {
      tipo: "ESCOLAR";
      alumno: string;
      cliente: string;
      curso: string | null;
      escuela: string | null;
      contenido: string;
      pedido: number | null;
      qrUrl: string | null;
    }
  | {
      tipo: "COMUN";
      fotografo: string;
      cliente: string;
      retiraCliente: boolean;
      laboratorio?: string;
      pedido: number;
      lote: string;
      album: string;
      contenido: string;
      qrUrl: string;
    };

/**
 * Los PDFs usan fuentes estándar (WinAnsi). Se conserva el Latin-1 imprimible (tildes, ñ, ü, «×», «·»,
 * que Helvetica sí codifica); las letras con otras tildes quedan sin tilde y se saca lo demás (emojis,
 * símbolos) para que no rompa el PDF.
 */
const SIN_TILDE: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i", Œ: "OE", œ: "oe" };
export const limpio = (s: string) =>
  s
    .normalize("NFC")
    // Letras con tilde fuera de Latin-1 (ā, ł, ő, č...): se pasan a su letra base en vez de perderse.
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014]/g, (c) => (SIN_TILDE[c] ?? c).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014]/g, ""));

/** La marca del retiro, en dos líneas para que se lea completa (la celda es angosta). */
export const MARCA_RETIRA = ["RETIRA EL CLIENTE", "PAGADO — no cobrar"] as const;

/** Achica la letra hasta que entre; si ni en 6 pt entra, corta con «...». */
export function ajustar(texto: string, f: PDFFont, tam: number, max: number) {
  let size = tam;
  while (size > 6 && f.widthOfTextAtSize(texto, size) > max) size -= 0.5;
  let t = texto;
  if (f.widthOfTextAtSize(t, size) > max) {
    while (t.length > 0 && f.widthOfTextAtSize(`${t}...`, size) > max) t = t.slice(0, -1);
    t = `${t.trimEnd()}...`;
  }
  return { t, size };
}

const presente = (s: string | null | undefined): s is string => Boolean(s && s.trim());

/** Las líneas de texto de la etiqueta, de arriba hacia abajo (la primera es la grande). */
export function lineasDeLaEtiqueta(e: EtiquetaDeSobre): string[] {
  if (e.tipo === "ESCOLAR") {
    const lineas = [e.alumno.trim() || "Sin nombre"];
    const comprador = nombreSinContacto(e.cliente ?? "");
    if (comprador !== "Cliente") lineas.push(`Compró: ${comprador}`);
    if (presente(e.curso)) lineas.push(e.curso.trim());
    if (presente(e.escuela)) lineas.push(e.escuela.trim());
    if (presente(e.contenido)) lineas.push(e.contenido.trim());
    if (e.pedido != null) lineas.push(`Pedido #${e.pedido}`);
    return lineas;
  }
  const lineas = [aNombreDe(e.fotografo, nombreSinContacto(e.cliente ?? ""))];
  if (e.retiraCliente) {
    lineas.push(...MARCA_RETIRA);
    if (presente(e.laboratorio)) lineas.push(e.laboratorio.trim());
  }
  lineas.push(`Pedido #${e.pedido} · ${e.lote}`);
  if (presente(e.album)) lineas.push(e.album.trim());
  if (presente(e.contenido)) lineas.push(e.contenido.trim());
  return lineas;
}

const png = (url: string) => QRCode.toBuffer(url, { type: "png", width: 240, margin: 1 });

type Renglon = { texto: string; negrita: boolean; roja: boolean; size: number };

/** Parte el texto en palabras para que cada renglón entre en `max` a ese tamaño. */
function partir(texto: string, f: PDFFont, size: number, max: number): string[] {
  const salida: string[] = [];
  let actual = "";
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra;
    if (!actual || f.widthOfTextAtSize(prueba, size) <= max) actual = prueba;
    else {
      salida.push(actual);
      actual = palabra;
    }
  }
  if (actual) salida.push(actual);
  return salida;
}

/**
 * Reparte los textos secundarios en renglones: si no entran a su tamaño, se achican hasta 7 pt y, si
 * aun así no entran, pasan a dos (o más) renglones. Cortar con «...» es el último recurso.
 */
export function renglonesDe(lineas: string[], font: PDFFont, bold: PDFFont, tam: number, max: number): Renglon[] {
  const salida: Renglon[] = [];
  for (const l of lineas) {
    const roja = (MARCA_RETIRA as readonly string[]).includes(l);
    const f = roja ? bold : font;
    const base = roja ? tam - 0.5 : tam;
    let size = base;
    while (size > 7 && f.widthOfTextAtSize(l, size) > max) size -= 0.5;
    if (f.widthOfTextAtSize(l, size) <= max) {
      salida.push({ texto: l, negrita: roja, roja, size });
      continue;
    }
    const piezas = partir(l, f, 7, max);
    for (const pz of piezas) {
      const a = ajustar(pz, f, 7, max);
      salida.push({ texto: a.t, negrita: roja, roja, size: a.size });
    }
  }
  return salida;
}

export async function pdfDeEtiquetas(etiquetas: EtiquetaDeSobre[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const cols = 3;
  const filas = 8;
  const margen = 20;
  const ancho = (595 - margen * 2) / cols;
  const alto = (842 - margen * 2) / filas;
  for (const [i, e] of etiquetas.entries()) {
    const enHoja = i % (cols * filas);
    if (enHoja === 0) doc.addPage([595, 842]);
    const page = doc.getPages()[doc.getPageCount() - 1]!;
    const x = margen + (enHoja % cols) * ancho;
    const yTop = 842 - margen - Math.floor(enHoja / cols) * alto;
    const yBase = yTop - alto;
    const g = geometriaDeEtiqueta(ancho, alto, Boolean(e.qrUrl));
    page.drawRectangle({ x: x + 3, y: yBase + 3, width: ancho - 6, height: alto - 6, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 0.5 });
    const [primera, ...resto] = lineasDeLaEtiqueta(e).map(limpio);
    const dibujar = (texto: string, f: PDFFont, tam: number, y: number, color?: ReturnType<typeof rgb>) => {
      const a = ajustar(texto, f, tam, g.textoMax);
      page.drawText(a.t, { x: x + g.textoX, y, size: a.size, font: f, color });
    };
    dibujar(primera ?? "", bold, 12, yTop - 24);
    // Primero con letra cómoda; si no entra todo, más chica y más junta.
    const limiteY = yBase + 8;
    let paso = 11;
    let renglones = renglonesDe(resto, font, bold, 8.5, g.textoMax);
    if (yTop - 38 - (renglones.length - 1) * paso < limiteY) {
      paso = 9;
      renglones = renglonesDe(resto, font, bold, 7.5, g.textoMax);
    }
    let y = yTop - (paso === 11 ? 38 : 36);
    for (const r of renglones) {
      page.drawText(r.texto, { x: x + g.textoX, y, size: r.size, font: r.negrita ? bold : font, color: r.roja ? rgb(0.75, 0.1, 0.1) : rgb(0.25, 0.25, 0.25) });
      y -= paso;
    }
    if (g.qr && e.qrUrl) {
      const qr = await doc.embedPng(await png(e.qrUrl));
      page.drawImage(qr, { x: x + g.qr.x, y: yBase + g.qr.y, width: g.qr.lado, height: g.qr.lado });
    }
  }
  if (doc.getPageCount() === 0) doc.addPage([595, 842]);
  return doc.save();
}
