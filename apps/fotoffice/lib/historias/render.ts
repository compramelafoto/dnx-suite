import "server-only";
import sharp from "sharp";
import { renderSocialPiece } from "@repo/social-pieces";
import { STORY_H, STORY_W, leerRecursoHistoria, refLogo, type PlantillaHistoria } from "./collages/plantillas";
import type { Recorte } from "./collages/encuadre";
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
 * En las plantillas llenas (spec 12) llega `recortes`: la parte de cada foto (en fracciones de
 * la foto derecha) que eligió ./collages/encuadre.ts cuidando las caras; se corta eso y se lleva
 * al tamaño del hueco.
 *
 * `titulo` sólo lo usan las plantillas de dedicatoria («Felices 16», «Feliz aniversario»).
 */
export async function dibujarCollage(input: {
  plantilla: PlantillaHistoria;
  fotos: Buffer[];
  nombre: string | null;
  titulo?: string | null;
  cuenta: Cuenta;
  recortes?: Recorte[];
}): Promise<Buffer> {
  const { plantilla, fotos, nombre, titulo, cuenta, recortes } = input;
  if (fotos.length < plantilla.fotos) throw new Error(`La plantilla ${plantilla.id} necesita ${plantilla.fotos} fotos y llegaron ${fotos.length}`);

  const bloques = plantilla.document.sides.flatMap((s) => s.blocks);
  const recortadas = new Map<string, Uint8Array>();
  const values: Record<string, string> = {};

  for (let n = 1; n <= plantilla.fotos; n++) {
    const clave = `foto${n}`;
    const hueco = bloques.find((b) => b.type === "image" && b.variableKey === clave);
    if (!hueco) throw new Error(`La plantilla ${plantilla.id} no tiene hueco ${clave}`);
    const recorte = recortes?.[n - 1];
    const jpeg = recorte
      ? await recortarFoto(fotos[n - 1]!, recorte, Math.round(hueco.width), Math.round(hueco.height))
      : await sharp(fotos[n - 1]!)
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

/** Corta la parte elegida de la foto (ya derecha) y la lleva al tamaño exacto del hueco. */
async function recortarFoto(bytes: Buffer, r: Recorte, ancho: number, alto: number): Promise<Buffer> {
  const derecha = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = derecha.info;
  const left = Math.min(Math.max(0, Math.round(r.left * W)), W - 1);
  const top = Math.min(Math.max(0, Math.round(r.top * H)), H - 1);
  const width = Math.max(1, Math.min(Math.round(r.width * W), W - left));
  const height = Math.max(1, Math.min(Math.round(r.height * H), H - top));
  return sharp(derecha.data)
    .extract({ left, top, width, height })
    .resize({ width: Math.max(1, ancho), height: Math.max(1, alto), fit: "fill" })
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** Por dónde se recorta lo que sobra: una vertical se ancla arriba (la cabeza), una horizontal al centro. */
export function posicionDeRecorte(aspecto: "VERTICAL" | "HORIZONTAL"): "north" | "centre" {
  return aspecto === "VERTICAL" ? "north" : "centre";
}
