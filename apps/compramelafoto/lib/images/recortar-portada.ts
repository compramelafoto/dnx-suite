import sharp from "sharp";

/** Zona elegida por el fotógrafo, en porcentajes de la foto tal como se ve en pantalla. */
export type ZonaDeRecorte = { x: number; y: number; width: number; height: number };

/**
 * Medidas de la foto ya derecha. `metadata()` devuelve siempre las del archivo guardado, aunque
 * se le haya pedido `rotate()`: en una foto vertical de cámara o celular vienen intercambiadas.
 */
export async function medidasYaDerecha(raw: Buffer): Promise<{ width: number; height: number }> {
  const meta = await sharp(raw).metadata();
  const width = meta.width || 0;
  const height = meta.height || 0;
  const guardadaDeCostado = (meta.orientation ?? 1) >= 5;
  return guardadaDeCostado ? { width: height, height: width } : { width, height };
}

/** Endereza la foto, recorta la zona elegida (o el centro) y devuelve un JPG cuadrado. */
export async function recortarPortada(
  raw: Buffer,
  zona: ZonaDeRecorte | null,
  lado: number
): Promise<Buffer> {
  let pipeline = sharp(raw).rotate();

  if (zona && zona.width > 0 && zona.height > 0) {
    const { width, height } = await medidasYaDerecha(raw);
    if (width > 0 && height > 0) {
      const left = Math.min(width - 1, Math.max(0, Math.round((zona.x * width) / 100)));
      const top = Math.min(height - 1, Math.max(0, Math.round((zona.y * height) / 100)));
      const anchoPedido = Math.max(1, Math.round((zona.width * width) / 100));
      const altoPedido = Math.max(1, Math.round((zona.height * height) / 100));
      pipeline = pipeline.extract({
        left,
        top,
        width: Math.min(anchoPedido, width - left),
        height: Math.min(altoPedido, height - top),
      });
    }
  }

  return pipeline
    .resize(lado, lado, { fit: "cover", position: "centre" })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}
