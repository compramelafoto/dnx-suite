import { medidasReducidas } from "@/lib/trabajos/reglas";

/** Lado más largo de la foto de un TP: alcanza para leer una hoja escrita a mano. */
export const LADO_MAX_FOTO_TP = 2000;
const CALIDAD_JPEG_TP = 0.85;

/**
 * Achicado de la foto del TP en el navegador (como `components/eventos/achicar-foto.ts`): JPEG
 * con el lado más largo en 2000 px. Una foto de celular de 5 a 10 MB queda en menos de 1 MB y
 * sube rápido con datos móviles. Si el navegador no puede abrirla (por ejemplo, un HEIC que no
 * sabe leer), va la original y el servidor decide si la acepta.
 */
export async function achicarFotoTp(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const { ancho, alto } = medidasReducidas(bitmap.width, bitmap.height, LADO_MAX_FOTO_TP);
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, ancho, alto);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, ancho, alto);
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/jpeg", CALIDAD_JPEG_TP));
    return blob && blob.type === "image/jpeg" ? blob : file;
  } finally {
    bitmap.close();
  }
}
