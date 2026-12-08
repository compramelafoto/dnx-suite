import "server-only";
import sharp from "sharp";
import { renderSocialPiece } from "@repo/social-pieces";
import { STORY_H, STORY_W, leerRecursoHistoria, refLogo, type PlantillaHistoria } from "./collages/plantillas";
import type { Cuenta } from "./plan";

const REF_FOTO = /^historia-foto:(\d)$/;

/**
 * Dibuja la historia: encaja cada foto en su hueco, la pasa por el renderizador del Designer a
 * 96 dpi (1080×1920) y devuelve un JPEG calidad 88.
 *
 * Los huecos tienen la proporción de la cámara (2:3 o 3:2), así que una foto sin recortar entra
 * entera. Si llega una foto recortada a otra proporción, se recorta lo mínimo: una vertical
 * desde arriba (nunca se pierde la cabeza) y una horizontal desde el centro.
 *
 * `titulo` sólo lo usan las plantillas de dedicatoria («Felices 16», «Feliz aniversario»).
 */
export async function dibujarCollage(input: {
  plantilla: PlantillaHistoria;
  fotos: Buffer[];
  nombre: string | null;
  titulo?: string | null;
  cuenta: Cuenta;
}): Promise<Buffer> {
  const { plantilla, fotos, nombre, titulo, cuenta } = input;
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
      .resize({
        width: Math.max(1, Math.round(hueco.width)),
        height: Math.max(1, Math.round(hueco.height)),
        fit: "cover",
        position: posicionDeRecorte(plantilla.huecos[n - 1] ?? "HORIZONTAL"),
      })
      .jpeg({ quality: 92 })
      .toBuffer();
    const ref = `historia-foto:${n}`;
    recortadas.set(ref, new Uint8Array(jpeg));
    values[clave] = ref;
  }
  values.nombre = nombre ?? "";
  if (plantilla.uso === "DEDICATORIA") values.titulo = titulo ?? "";
  values.logo = refLogo(plantilla, cuenta);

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

/** Por dónde se recorta lo que sobra: una vertical se ancla arriba (la cabeza), una horizontal al centro. */
export function posicionDeRecorte(aspecto: "VERTICAL" | "HORIZONTAL"): "north" | "centre" {
  return aspecto === "VERTICAL" ? "north" : "centre";
}
