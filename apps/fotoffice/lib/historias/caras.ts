import "server-only";
import sharp from "sharp";
import { DetectFacesCommand, RekognitionClient } from "@aws-sdk/client-rekognition";
import type { CajaCara } from "./collages/encuadre";

/**
 * Caras de una foto con Amazon Rekognition `DetectFaces` (spec 12), para recortar los collages
 * llenos sin cortar a nadie. La foto se manda derecha (EXIF aplicado) y achicada a 1600 px, así
 * las cajas quedan en fracciones de la foto derecha, que es como las usa ../collages/encuadre.ts.
 *
 * Variables (las mismas que usa CompraMeLaFoto): `AWS_REGION`, `AWS_ACCESS_KEY_ID`,
 * `AWS_SECRET_ACCESS_KEY`. Sin ellas, `detectorDeCaras()` devuelve `null` y la historia usa una
 * plantilla de fotos enteras: nunca se recorta a ciegas.
 */

const LADO_MAXIMO = 1600;
const CONFIANZA_MINIMA = 80;

export type DetectorDeCaras = (bytes: Buffer) => Promise<CajaCara[]>;

let cliente: RekognitionClient | null = null;

export function detectorDeCaras(): DetectorDeCaras | null {
  const region = process.env.AWS_REGION?.trim();
  const id = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secreto = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  if (!region || !id || !secreto) return null;
  cliente ??= new RekognitionClient({ region, credentials: { accessKeyId: id, secretAccessKey: secreto } });
  const c = cliente;
  return async (bytes) => {
    const derecha = await sharp(bytes)
      .rotate()
      .resize({ width: LADO_MAXIMO, height: LADO_MAXIMO, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    const r = await c.send(new DetectFacesCommand({ Image: { Bytes: derecha }, Attributes: ["DEFAULT"] }));
    return (r.FaceDetails ?? []).flatMap((f) => {
      const b = f.BoundingBox;
      if (!b || (f.Confidence ?? 0) < CONFIANZA_MINIMA) return [];
      if (b.Left == null || b.Top == null || b.Width == null || b.Height == null) return [];
      return [{ left: b.Left, top: b.Top, width: b.Width, height: b.Height }];
    });
  };
}
