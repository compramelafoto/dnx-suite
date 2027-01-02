import sharp from "sharp";

/**
 * Buscar a varias personas con una misma foto (Playa, 02/01/2027): se busca cada cara por
 * separado y se juntan los resultados. Aparecen las fotos donde esté CUALQUIERA de ellas,
 * solas o juntas; no hace falta que estén todas.
 */

/**
 * Una cara con menos de esta proporción del alto de la más grande es gente que pasaba atrás:
 * no se busca. Quien sostiene el celular sale hasta 2 o 3 veces más grande que el resto.
 */
const ALTO_MINIMO_RELATIVO = 0.25;

/** Aire alrededor de la cara, como proporción de su tamaño. */
const MARGEN = 0.4;

/** Lado mínimo del recorte: Amazon no reconoce caras demasiado chicas. */
const LADO_MINIMO_PX = 240;

/** Caja de una cara, en proporciones de la imagen (0 a 1), como la devuelve Amazon. */
export type CajaDeCara = { left: number; top: number; width: number; height: number };

export type Coincidencia = { rekognitionFaceId: string; similarity?: number | null };

/** Las caras de las personas de la foto, de mayor a menor, sin la gente del fondo. */
export function carasPrincipales(cajas: readonly CajaDeCara[]): CajaDeCara[] {
  const validas = cajas.filter((c) => c.width > 0 && c.height > 0);
  const masAlta = Math.max(0, ...validas.map((c) => c.height));
  return validas
    .filter((c) => c.height >= masAlta * ALTO_MINIMO_RELATIVO)
    .sort((a, b) => b.width * b.height - a.width * a.height);
}

type Rect = { left: number; top: number; width: number; height: number };

/** Pasa la caja a píxeles, con margen opcional y sin salirse de la imagen. */
function aPixeles(caja: CajaDeCara, ancho: number, alto: number, margen = 0): Rect {
  const left = Math.max(0, Math.floor((caja.left - caja.width * margen) * ancho));
  const top = Math.max(0, Math.floor((caja.top - caja.height * margen) * alto));
  const right = Math.min(ancho, Math.ceil((caja.left + caja.width * (1 + margen)) * ancho));
  const bottom = Math.min(alto, Math.ceil((caja.top + caja.height * (1 + margen)) * alto));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

/**
 * Recorta una cara. Amazon busca sólo la más grande de la imagen que recibe, así que las demás
 * se tapan: si no, en una foto cachete con cachete se buscaría dos veces a la misma persona.
 */
export async function recortarCara(
  imagen: Uint8Array,
  cara: CajaDeCara,
  todas: readonly CajaDeCara[]
): Promise<Uint8Array> {
  const { width: ancho, height: alto } = await sharp(imagen).metadata();
  if (!ancho || !alto) throw new Error("No se pudo leer el tamaño de la foto.");

  const propia = aPixeles(cara, ancho, alto);
  const otras = todas.filter((c) => c !== cara).map((c) => aPixeles(c, ancho, alto));
  const capas: sharp.OverlayOptions[] = otras.map((r) => ({
    input: { create: { width: r.width, height: r.height, channels: 3 as const, background: "#808080" } },
    left: r.left,
    top: r.top,
  }));
  // La cara buscada va arriba de todo, por si la caja de otra persona la pisaba.
  if (capas.length > 0) {
    capas.push({ input: await sharp(imagen).extract(propia).toBuffer(), left: propia.left, top: propia.top });
  }
  const tapada = capas.length > 0 ? await sharp(imagen).composite(capas).png().toBuffer() : Buffer.from(imagen);

  const zona = aPixeles(cara, ancho, alto, MARGEN);
  const menor = Math.min(zona.width, zona.height);
  let recorte = sharp(tapada).extract(zona);
  if (menor < LADO_MINIMO_PX) {
    recorte = recorte.resize({ width: Math.round((zona.width * LADO_MINIMO_PX) / menor) });
  }
  return new Uint8Array(await recorte.jpeg({ quality: 92 }).toBuffer());
}

/** Amazon contesta esto cuando en el recorte no llega a ver una cara. */
function esRecorteSinCara(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === "InvalidParameterException";
}

/**
 * Busca cada cara y junta las coincidencias sin repetir. Una cara que Amazon no puede leer no
 * frena a las demás; cualquier otra falla sí, para no mostrar un resultado incompleto.
 */
export async function buscarVariasCaras(
  imagen: Uint8Array,
  caras: readonly CajaDeCara[],
  todas: readonly CajaDeCara[],
  buscar: (recorte: Uint8Array) => Promise<Coincidencia[]>
): Promise<Coincidencia[]> {
  const porCara = await Promise.all(
    caras.map(async (cara) => {
      try {
        return await buscar(await recortarCara(imagen, cara, todas));
      } catch (err) {
        if (esRecorteSinCara(err)) return [];
        throw err;
      }
    })
  );
  const unidas = new Map<string, Coincidencia>();
  for (const c of porCara.flat()) {
    const previa = unidas.get(c.rekognitionFaceId);
    if (!previa || (c.similarity ?? 0) > (previa.similarity ?? 0)) unidas.set(c.rekognitionFaceId, c);
  }
  return [...unidas.values()];
}
