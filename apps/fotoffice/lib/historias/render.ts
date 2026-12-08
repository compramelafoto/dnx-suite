import "server-only";
import sharp from "sharp";
import { renderSocialPiece } from "@repo/social-pieces";
import { LOGO_REF, STORY_H, STORY_W, leerRecursoHistoria, type PlantillaHistoria } from "./collages/plantillas";
import type { Cuenta } from "./plan";

const REF_FOTO = /^historia-foto:(\d)$/;

/**
 * Dibuja la historia: recorta cada foto a la proporción de su hueco (con atención al sujeto),
 * la pasa por el renderizador del Designer a 96 dpi (1080×1920) y devuelve un JPEG calidad 88.
 */
export async function dibujarCollage(input: {
  plantilla: PlantillaHistoria;
  fotos: Buffer[];
  nombre: string | null;
  frase: string;
  cuenta: Cuenta;
}): Promise<Buffer> {
  const { plantilla, fotos, nombre, frase, cuenta } = input;
  if (fotos.length < plantilla.fotos) throw new Error(`La plantilla ${plantilla.id} necesita ${plantilla.fotos} fotos y llegaron ${fotos.length}`);

  const bloques = plantilla.document.sides.flatMap((s) => s.blocks);
  const recortadas = new Map<string, Uint8Array>();
  const values: Record<string, string> = {};

  for (let n = 1; n <= plantilla.fotos; n++) {
    const clave = `foto${n}`;
    const hueco = bloques.find((b) => b.type === "image" && b.variableKey === clave);
    if (!hueco) throw new Error(`La plantilla ${plantilla.id} no tiene hueco ${clave}`);
    const jpeg = await sharp(fotos[n - 1]!)
      .rotate()
      .resize({ width: Math.max(1, Math.round(hueco.width)), height: Math.max(1, Math.round(hueco.height)), fit: "cover", position: sharp.strategy.attention })
      .jpeg({ quality: 92 })
      .toBuffer();
    const ref = `historia-foto:${n}`;
    recortadas.set(ref, new Uint8Array(jpeg));
    values[clave] = ref;
  }
  values.frase = frase;
  values.nombre = nombre ?? "";
  values.logo = LOGO_REF[cuenta];

  const pieza = await renderSocialPiece({
    pieceId: plantilla.id,
    format: "STORY" as never,
    document: plantilla.document,
    contract: plantilla.contract,
    values,
    resources: {
      read: async (ref: string) => {
        const fijo = leerRecursoHistoria(ref);
        if (fijo) return fijo;
        const foto = REF_FOTO.test(ref) ? recortadas.get(ref) : undefined;
        return foto ?? null;
      },
    },
    dpi: 96,
  });
  const imagen = pieza.images[0];
  if (!imagen) throw new Error("El renderizador no devolvió imagen");

  return sharp(Buffer.from(imagen.bytes))
    .resize({ width: STORY_W, height: STORY_H, fit: "fill" })
    .flatten({ background: "#000000" })
    .jpeg({ quality: 88 })
    .toBuffer();
}
