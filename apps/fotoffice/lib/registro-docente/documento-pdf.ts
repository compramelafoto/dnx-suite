import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { TipoDocumento } from "./banco";
import type { DocumentoParaImprimir } from "./banco-servidor";
import { maquetarDocumento, sanearWinAnsi, tituloSinTipo, type OpcionesImpresion, type Pieza } from "./documento-maqueta";
import type { LetraVersion } from "./versiones";

/**
 * Dibuja con pdf-lib las hojas que arma `maquetarDocumento`. Módulo sin acceso a la base ni al
 * almacenamiento: recibe el documento y el logo ya leído, y devuelve los bytes del PDF.
 */

export type LogoEscuela = { bytes: Uint8Array; mime: "image/png" | "image/jpeg" };

/** Tope del logo de la escuela. */
export const MAX_BYTES_LOGO = 1024 * 1024;

/** El tipo real del archivo según sus primeros bytes (el tipo que informa el navegador no alcanza). */
export function detectarMimeLogo(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/**
 * `<tipo>-<titulo>-<sufijo>.pdf` en minúsculas, sin acentos ni espacios ni símbolos. Sin sufijo queda
 * `<tipo>-<titulo>.pdf`. Si el título ya empieza con el tipo, no se repite.
 */
export function nombreArchivoDocumento(tipo: TipoDocumento, titulo: string, sufijo: string): string {
  const limpiar = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const cuerpo = limpiar(tituloSinTipo(tipo, titulo) ?? titulo).slice(0, 60).replace(/-+$/, "") || "documento";
  const fin = sufijo.replace(/[^a-zA-Z0-9-]+/g, "").replace(/^-+|-+$/g, "");
  return `${limpiar(tipo)}-${cuerpo}${fin ? `-${fin}` : ""}.pdf`;
}

/**
 * Lo que va al final del nombre del archivo según lo que se imprime. `letras` = `[null]` cuando el
 * documento no tiene versiones (guía, cuadernillo, o una sola versión): ahí no va letra.
 */
export function sufijoArchivoDocumento(letras: readonly (LetraVersion | null)[], conClave: boolean): string {
  const letra = letras.length === 1 ? letras[0] : null;
  const varias = letras.length > 1;
  if (conClave) return varias ? "claves" : letra ? `clave-${letra}` : "clave";
  return varias ? "todas" : (letra ?? "");
}

type Fuentes = { normal: PDFFont; negrita: PDFFont };

function dibujarPieza(pagina: PDFPage, p: Pieza, f: Fuentes, logo: PDFImage | null) {
  const negro = rgb(0, 0, 0);
  switch (p.tipo) {
    case "texto": {
      const texto = sanearWinAnsi(p.texto);
      if (texto) pagina.drawText(texto, { x: p.x, y: p.y, size: p.tamano, font: p.negrita ? f.negrita : f.normal, color: negro });
      break;
    }
    case "linea":
      pagina.drawLine({ start: { x: p.x1, y: p.y1 }, end: { x: p.x2, y: p.y2 }, thickness: p.grosor, color: negro });
      break;
    case "circulo":
      pagina.drawCircle({ x: p.x, y: p.y, size: p.r, borderWidth: 1, borderColor: negro, color: p.relleno ? negro : rgb(1, 1, 1) });
      break;
    case "rect":
      pagina.drawRectangle({ x: p.x, y: p.y, width: p.ancho, height: p.alto, borderWidth: 1, borderColor: negro });
      break;
    case "logo": {
      if (!logo) break;
      // Entra en el cuadro sin deformarse y queda pegado arriba a la izquierda.
      const escala = Math.min(p.ancho / logo.width, p.alto / logo.height);
      const ancho = logo.width * escala;
      const alto = logo.height * escala;
      pagina.drawImage(logo, { x: p.x, y: p.y + p.alto - alto, width: ancho, height: alto });
      break;
    }
  }
}

/**
 * Un solo PDF con varias impresiones del mismo documento (por ejemplo las versiones A, B y C, o cada
 * versión y su clave), una tras otra: cada una arranca en hoja nueva y lleva su propio «Hoja N de M».
 * Si el logo no se puede incrustar, el PDF sale sin logo.
 */
export async function generarPdfVersiones(doc: DocumentoParaImprimir, ops: OpcionesImpresion[], logo: LogoEscuela | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fuentes: Fuentes = { normal: await pdf.embedFont(StandardFonts.Helvetica), negrita: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const medir = (texto: string, tamano: number, negrita: boolean) =>
    (negrita ? fuentes.negrita : fuentes.normal).widthOfTextAtSize(sanearWinAnsi(texto), tamano);

  let imagen: PDFImage | null = null;
  if (logo) {
    try {
      imagen = logo.mime === "image/png" ? await pdf.embedPng(logo.bytes) : await pdf.embedJpg(logo.bytes);
    } catch {
      imagen = null;
    }
  }

  for (const op of ops) {
    const paginas = maquetarDocumento(doc, { ...op, encabezado: { ...op.encabezado, logo: op.encabezado.logo && imagen !== null } }, medir);
    for (const pag of paginas) {
      const hoja = pdf.addPage([595.28, 841.89]);
      for (const pieza of pag.piezas) dibujarPieza(hoja, pieza, fuentes, imagen);
    }
  }
  return pdf.save();
}

export function generarPdfDocumento(doc: DocumentoParaImprimir, op: OpcionesImpresion, logo: LogoEscuela | null): Promise<Uint8Array> {
  return generarPdfVersiones(doc, [op], logo);
}
