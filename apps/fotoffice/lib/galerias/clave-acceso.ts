import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Clave de acceso de las galerías (Configuración → Galería): una sola por organización, la misma para todos
 * los clientes. Se suma al enlace, no lo reemplaza: sin el token no se llega a ninguna galería. El cliente la
 * escribe una vez y el navegador guarda una marca (cookie) atada a la organización y a la clave: si la
 * clave cambia, la marca deja de servir y se vuelve a pedir. Sin base ni sesión: se prueba suelto.
 */
import { LARGO_MAX_CLAVE, LARGO_MIN_CLAVE } from "./clave-acceso-constantes";

export { LARGO_MAX_CLAVE, LARGO_MIN_CLAVE };

export const MENSAJE_CLAVE_INVALIDA = `La clave tiene que tener entre ${LARGO_MIN_CLAVE} y ${LARGO_MAX_CLAVE} caracteres, sin espacios.`;

/** Lo que se guarda: null (vacío = sin clave) o una clave válida. Cualquier otra cosa no se acepta. */
export function normalizarClave(v: unknown): { ok: true; clave: string | null } | { ok: false } {
  if (v === null || v === undefined) return { ok: true, clave: null };
  if (typeof v !== "string") return { ok: false };
  const t = v.trim();
  if (t === "") return { ok: true, clave: null };
  if (t.length < LARGO_MIN_CLAVE || t.length > LARGO_MAX_CLAVE || /\s/.test(t)) return { ok: false };
  return { ok: true, clave: t };
}

const huella = (texto: string): Buffer => createHash("sha256").update(texto, "utf8").digest();

/** ¿Lo que escribió el cliente es la clave? Ignora espacios al principio y al final. Comparación en tiempo constante. */
export function claveCoincide(ingresada: unknown, clave: string): boolean {
  if (typeof ingresada !== "string" || ingresada.length > 200) return false;
  return timingSafeEqual(huella(ingresada.trim()), huella(clave));
}

/** Nombre de la marca en el navegador, por organización (el id es un cuid: letras y números). */
export function nombreCookieClave(workspaceId: string): string {
  return `fo_galeria_clave_${workspaceId.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

/** Valor de la marca: depende de la organización y de la clave, así cambiar la clave vuelve a pedirla. */
export function valorCookieClave(workspaceId: string, clave: string): string {
  return huella(`fotoffice-galeria-clave:v1:${workspaceId}:${clave}`).toString("hex");
}

export function cookieCoincide(valor: string | undefined, workspaceId: string, clave: string): boolean {
  if (typeof valor !== "string" || !/^[0-9a-f]{64}$/.test(valor)) return false;
  return timingSafeEqual(Buffer.from(valor, "hex"), Buffer.from(valorCookieClave(workspaceId, clave), "hex"));
}
