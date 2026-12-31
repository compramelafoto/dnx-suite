import "server-only";
import sharp from "sharp";
import { medirTexto, textoATrazos, type FontId } from "@repo/design-studio";
import { ubicarFoto } from "@/lib/fotolibro/modo/caras";
import { textoDeTarjeta, type Encuadre } from "./reglas";

/**
 * Dibuja una hoja de 13x18 con dos tarjetas souvenir. La misma función hace la vista previa (chica, con las
 * vistas de la galería) y el archivo para el laboratorio (con los originales): lo que se aprueba es lo que
 * se imprime. Las medidas son las de la hoja aprobada, en píxeles a 300 ppp.
 */
export const HOJA = {
  ancho: 1535, alto: 2126, ppp: 300,
  fotoX: 153, fotoAncho: 1228, fotoAlto: 749, fotoY: [109, 1158] as const,
  corteY: 1061, corteAlto: 3,
  /** La segunda tarjeta es igual a la primera, corrida hacia abajo. */
  pasoTexto: 1048,
  nombreX: 158, nombreBase: 967, nombreTamano: 63, nombreEspaciado: 14, nombreFin: 770,
  iconoX: 812, iconoY: 909, icono: 75,
  marca: "DNXFOTOGRAFIA", marcaFin: 1384, marcaBase: 959, marcaTamano: 53,
} as const;

const FUENTE_POR_OMISION: FontId = "google:Montserrat";
const TINTA = "#111111";
/** Un original de cámara entra de sobra; más que esto es un archivo raro. */
const MAX_PIXELES = 200_000_000;

export type FotoDeHoja = { imagen: Buffer; encuadre: Encuadre };

async function recortar(f: FotoDeHoja, ancho: number, alto: number): Promise<Buffer> {
  const { data, info } = await sharp(f.imagen, { limitInputPixels: MAX_PIXELES })
    .rotate().toColourspace("srgb").flatten({ background: "#ffffff" }).jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
    .toBuffer({ resolveWithObject: true });
  const u = ubicarFoto(ancho, alto, info.width / info.height, f.encuadre);
  const escala = info.width / u.width;
  const w = Math.min(info.width, Math.max(1, Math.round(ancho * escala)));
  const h = Math.min(info.height, Math.max(1, Math.round(alto * escala)));
  const left = Math.min(info.width - w, Math.max(0, Math.round(-u.x * escala)));
  const top = Math.min(info.height - h, Math.max(0, Math.round(-u.y * escala)));
  return sharp(data).extract({ left, top, width: w, height: h }).resize(ancho, alto, { fit: "fill" }).png({ compressionLevel: 1 }).toBuffer();
}

async function pie(texto: string, fontId: FontId): Promise<string> {
  const marcaAncho = await medirTexto({ texto: HOJA.marca, fontId, slot: "normal", tamano: HOJA.marcaTamano });
  const marca = await textoATrazos({ texto: HOJA.marca, fontId, slot: "normal", tamano: HOJA.marcaTamano, x: HOJA.marcaFin - marcaAncho, y: HOJA.marcaBase, color: TINTA });
  let nombre = "";
  if (texto) {
    const ancho = await medirTexto({ texto, fontId, slot: "normal", tamano: HOJA.nombreTamano, espaciado: HOJA.nombreEspaciado });
    const k = Math.min(1, (HOJA.nombreFin - HOJA.nombreX) / ancho);
    nombre = (await textoATrazos({ texto, fontId, slot: "normal", tamano: HOJA.nombreTamano * k, espaciado: HOJA.nombreEspaciado * k, x: HOJA.nombreX, y: HOJA.nombreBase, color: TINTA })).svg;
  }
  const { iconoX: x, iconoY: y, icono: l } = HOJA;
  const icono =
    `<g fill="none" stroke="${TINTA}" stroke-width="3.5"><rect x="${x + 2}" y="${y + 2}" width="${l - 4}" height="${l - 4}" rx="19"/>` +
    `<circle cx="${x + l / 2}" cy="${y + l / 2}" r="17"/></g><circle cx="${x + l - 17}" cy="${y + 17}" r="4" fill="${TINTA}"/>`;
  return `${nombre}${icono}${marca.svg}`;
}

export async function dibujarHoja(p: { fotos: readonly [FotoDeHoja, FotoDeHoja]; nombre: string; escala?: number; fuente?: FontId }): Promise<Buffer> {
  const k = p.escala ?? 1;
  const px = (n: number) => Math.round(n * k);
  const ancho = px(HOJA.ancho);
  const alto = px(HOJA.alto);
  const texto = await pie(textoDeTarjeta(p.nombre), p.fuente ?? FUENTE_POR_OMISION);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}" viewBox="0 0 ${HOJA.ancho} ${HOJA.alto}">` +
    `<rect x="0" y="${HOJA.corteY}" width="${HOJA.ancho}" height="${HOJA.corteAlto}" fill="#000000"/>` +
    `${texto}<g transform="translate(0 ${HOJA.pasoTexto})">${texto}</g></svg>`;
  // De a una: dos originales de cámara abiertos a la vez ocupan mucha memoria.
  const capas: sharp.OverlayOptions[] = [];
  for (const i of [0, 1] as const) {
    capas.push({ input: await recortar(p.fotos[i], px(HOJA.fotoAncho), px(HOJA.fotoAlto)), left: px(HOJA.fotoX), top: px(HOJA.fotoY[i]) });
  }
  capas.push({ input: Buffer.from(svg), left: 0, top: 0 });
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: "#ffffff" } })
    .composite(capas)
    .toColourspace("srgb")
    .jpeg({ quality: k === 1 ? 95 : 82, chromaSubsampling: "4:4:4" })
    .withMetadata({ density: HOJA.ppp })
    .toBuffer();
}
