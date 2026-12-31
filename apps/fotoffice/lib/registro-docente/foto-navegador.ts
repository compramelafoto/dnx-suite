// Decisiones puras sobre la foto de un TP de fotografía, antes de subirla desde el navegador.
// Sin DOM: se prueba con vitest.

import { MAX_BYTES_FOTO } from "./tp";

const EXTENSIONES_RAW_O_HEIC = new Set(["nef", "cr2", "cr3", "arw", "raf", "orf", "rw2", "dng", "heic", "heif"]);
const TIPOS_HEIC = new Set(["image/heic", "image/heif"]);

/** RAW de cámara o HEIC/HEIF: el navegador no los puede achicar y el almacén no los acepta. */
export function esRawOHeic(nombre: string, tipo: string): boolean {
  if (TIPOS_HEIC.has(tipo.toLowerCase())) return true;
  const punto = nombre.lastIndexOf(".");
  if (punto < 0) return false;
  return EXTENSIONES_RAW_O_HEIC.has(nombre.slice(punto + 1).toLowerCase());
}

/** Una foto que pasa del máximo se achica; la que entra se sube tal cual, con sus datos de toma. */
export function hayQueAchicar(tamano: number): boolean {
  return tamano > MAX_BYTES_FOTO;
}
