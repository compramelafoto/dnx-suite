import { textoDatosToma, type DatosToma, type DatosTomaAlumno } from "./exif";

// Lógica de la ficha de cada foto (alumno y docente), sin pantalla: qué datos básicos de toma
// faltan en el archivo, cuáles escribió el alumno y si no hay nada para mostrar. Sirve en el
// servidor y en el navegador.

/** Los tres datos que el alumno puede escribir a mano si el archivo no los trae. */
export const DATOS_BASICOS = [
  { clave: "tiempo", etiqueta: "Tiempo de exposición" },
  { clave: "diafragma", etiqueta: "Diafragma" },
  { clave: "iso", etiqueta: "ISO" },
] as const;

export type DatoBasico = (typeof DATOS_BASICOS)[number]["clave"];

/** Cuáles de tiempo, diafragma e ISO no trae el archivo (en ese orden). */
export function datosQueFaltan(d: DatosToma | null): DatoBasico[] {
  return DATOS_BASICOS.filter(({ clave }) => {
    const v = d?.[clave];
    return v === undefined || v === null || v === "";
  }).map(({ clave }) => clave);
}

/** Lo que escribió el alumno, sólo de los datos que el archivo no trae y sin los vacíos. */
export function escritosQueValen(
  d: DatosToma | null,
  alumno: DatosTomaAlumno | null,
): { clave: DatoBasico; etiqueta: string; valor: string }[] {
  const faltan = new Set(datosQueFaltan(d));
  return DATOS_BASICOS.flatMap(({ clave, etiqueta }) => {
    const valor = (alumno?.[clave] ?? "").trim();
    return faltan.has(clave) && valor !== "" ? [{ clave, etiqueta, valor }] : [];
  });
}

/** No hay ni un renglón de datos de toma del archivo ni un dato escrito por el alumno que valga. */
export function sinDatosDeToma(d: DatosToma | null, alumno: DatosTomaAlumno | null): boolean {
  return textoDatosToma(d ?? {}).length === 0 && escritosQueValen(d, alumno).length === 0;
}

const CON_ARTICULO: Record<DatoBasico, string> = {
  tiempo: "el tiempo de exposición",
  diafragma: "el diafragma",
  iso: "el ISO",
};

/** Aviso para el alumno según qué datos faltan; null si no falta ninguno. */
export function avisoDatosQueFaltan(faltan: readonly DatoBasico[]): string | null {
  if (faltan.length === 0) return null;
  if (faltan.length === DATOS_BASICOS.length) return "Esta foto no tiene los datos de toma. Si la consigna los pide, escribilos.";
  const nombres = faltan.map((k) => CON_ARTICULO[k]);
  if (nombres.length === 1) return `Al archivo le falta ${nombres[0]}. Si la consigna lo pide, escribilo.`;
  return `Al archivo le faltan ${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}. Si la consigna los pide, escribilos.`;
}
