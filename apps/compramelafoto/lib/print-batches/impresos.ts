import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { resumirCopias } from "./correos";
import { ajustar, limpio } from "@/lib/entrega-qr/etiquetas";

/**
 * PDFs del lote de impresión: etiqueta del lote y remito. Los sobres los arma la etiqueta única
 * (`lib/entrega-qr/etiquetas.ts`). Sin base de datos ni `server-only`, para poder probarlos; los datos
 * los arma `impresos-del-lote.ts`. Nunca llevan correo ni teléfono del cliente.
 */

export { limpio };

const png = (url: string) => QRCode.toBuffer(url, { type: "png", width: 240, margin: 1 });

/** «3× 13x18 brillo · 2× 10x15»: junta medida + acabado, ordenado por medida; sin acabado se omite. */
export function textoDeContenido(copias: Array<{ medida: string; acabado: string; cantidad: number }>): string {
  return resumirCopias(copias).map((c) => `${c.cantidad}× ${c.medida}${c.acabado ? ` ${c.acabado}` : ""}`).join(" · ");
}

/** Etiqueta del lote: una hoja A6 apaisada para pegar en la caja o bolsa. */
export async function pdfEtiquetaDeLote(l: {
  lote: string; fotografo: string; laboratorio: string; pedidos: number; copias: number; qrUrl: string; costoEstimado?: number;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 420;
  const H = 298;
  const page = doc.addPage([W, H]);
  const lado = 150;
  const textoMax = W - 40 - lado - 16;
  const linea = (texto: string, f: PDFFont, tam: number, y: number, color = rgb(0.1, 0.1, 0.1)) => {
    const a = ajustar(limpio(texto), f, tam, textoMax);
    page.drawText(a.t, { x: 20, y, size: a.size, font: f, color });
  };
  page.drawRectangle({ x: 8, y: 8, width: W - 16, height: H - 16, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 1 });
  linea(l.lote, bold, 30, H - 60);
  linea(l.fotografo, bold, 16, H - 92);
  linea(`Laboratorio: ${l.laboratorio}`, font, 12, H - 118, rgb(0.3, 0.3, 0.3));
  linea(`${l.pedidos} ${l.pedidos === 1 ? "pedido" : "pedidos"} · ${l.copias} ${l.copias === 1 ? "copia" : "copias"}`, font, 14, H - 148);
  if (l.costoEstimado != null) linea(`Costo estimado: $${Math.round(l.costoEstimado).toLocaleString("es-AR")}`, font, 12, H - 172, rgb(0.3, 0.3, 0.3));
  const qr = await doc.embedPng(await png(l.qrUrl));
  page.drawImage(qr, { x: W - 20 - lado, y: (H - lado) / 2, width: lado, height: lado });
  page.drawText("Escaneá para abrir el lote", { x: W - 20 - lado, y: (H - lado) / 2 - 14, size: 8, font, color: rgb(0.4, 0.4, 0.4) });
  return doc.save();
}

type DatosDeEtiquetaDeLote = Parameters<typeof pdfEtiquetaDeLote>[0];

/**
 * Las etiquetas de varios lotes juntas: cada una es la misma de `pdfEtiquetaDeLote`, puestas de a
 * cuatro (2 × 2) en hojas A4 apaisadas, con línea de corte, en el orden recibido.
 */
export async function pdfEtiquetasDeLotes(lotes: DatosDeEtiquetaDeLote[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const W = 842;
  const H = 595;
  const margen = 10;
  const celdaW = (W - margen * 2) / 2;
  const celdaH = (H - margen * 2) / 2;
  for (const [i, datos] of lotes.entries()) {
    const enHoja = i % 4;
    if (enHoja === 0) doc.addPage([W, H]);
    const page = doc.getPages()[doc.getPageCount() - 1]!;
    const [sola] = await doc.embedPdf(await pdfEtiquetaDeLote(datos));
    const escala = Math.min(1, celdaW / sola.width, celdaH / sola.height);
    const w = sola.width * escala;
    const h = sola.height * escala;
    const col = enHoja % 2;
    const fila = Math.floor(enHoja / 2);
    const x = margen + col * celdaW + (celdaW - w) / 2;
    const y = H - margen - (fila + 1) * celdaH + (celdaH - h) / 2;
    page.drawPage(sola, { x, y, width: w, height: h });
  }
  if (doc.getPageCount() === 0) doc.addPage([W, H]);
  return doc.save();
}

export type FilaDeRemito = { pedido: number; nombre: string; contenido: string; retiraCliente: boolean };
const FILAS_POR_PAGINA = 34;

/**
 * Remito del lote: una fila por pedido, con el nombre y el contenido. Si se pasa `noIncluidos`, al
 * final va la lista corta de lo que no entró (el remito de cada parte del ZIP).
 */
export async function pdfRemito(l: {
  lote: string; fotografo: string; laboratorio: string; filas: FilaDeRemito[]; noIncluidos?: string[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const total = Math.max(1, Math.ceil(l.filas.length / FILAS_POR_PAGINA));
  const texto = (page: PDFPage, t: string, x: number, y: number, f: PDFFont, size: number, max: number, color = rgb(0.1, 0.1, 0.1)) => {
    const a = ajustar(limpio(t), f, size, max);
    page.drawText(a.t, { x, y, size: a.size, font: f, color });
  };
  const encabezado = (page: PDFPage, n: number) => {
    texto(page, `Remito - ${l.lote}`, 40, 800, bold, 18, 515);
    texto(page, `${l.fotografo} - Laboratorio: ${l.laboratorio} - ${l.filas.length} ${l.filas.length === 1 ? "pedido" : "pedidos"}`, 40, 782, font, 10, 515, rgb(0.35, 0.35, 0.35));
    texto(page, `Hoja ${n} de ${total}`, 480, 818, font, 8, 80, rgb(0.5, 0.5, 0.5));
    page.drawLine({ start: { x: 40, y: 772 }, end: { x: 555, y: 772 }, thickness: 0.7, color: rgb(0.6, 0.6, 0.6) });
  };
  for (let n = 0; n < total; n++) {
    const page = doc.addPage([595, 842]);
    encabezado(page, n + 1);
    let y = 755;
    for (const f of l.filas.slice(n * FILAS_POR_PAGINA, (n + 1) * FILAS_POR_PAGINA)) {
      texto(page, `#${f.pedido}`, 40, y, bold, 9, 50);
      texto(page, f.nombre, 95, y, font, 9, 150);
      texto(page, f.retiraCliente ? `${f.contenido} - RETIRA EL CLIENTE` : f.contenido, 250, y, font, 9, 305);
      y -= 20;
    }
    if (n === total - 1 && l.noIncluidos?.length) {
      y -= 12;
      texto(page, "No incluidos", 40, y, bold, 11, 515);
      for (const t of l.noIncluidos.slice(0, 8)) {
        y -= 14;
        if (y < 30) break;
        texto(page, t, 40, y, font, 9, 515, rgb(0.5, 0.15, 0.15));
      }
    }
  }
  return doc.save();
}
