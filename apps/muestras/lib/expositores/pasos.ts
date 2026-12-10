import { exhibitorWorkProblems, type ExhibitorWorkData } from "@repo/muestras";

/**
 * Los pasos de una obra de quien expone y el resumen de arriba de "Mis obras" (lógica pura: se usa
 * también en el navegador). No decide nada: lo que se puede o no hacer lo deciden las acciones del
 * servidor; esto sólo muestra qué está hecho y qué falta.
 */

export type ClavePaso = "foto" | "titulo" | "original" | "ficha" | "enviada";
export type Paso = { clave: ClavePaso; texto: string; hecho: boolean };

/** Lo que hace falta de una obra para calcular sus pasos. `original`: `undefined` = no se pudo averiguar. */
export type ObraParaPasos = ExhibitorWorkData & { status: string; original?: unknown };

const ENVIADA = new Set(["SUBMITTED", "APPROVED"]);
const SIN_ENVIAR = new Set(["DRAFT", "CHANGES_REQUESTED"]);

/**
 * ¿Están los datos que la organización pide para la ficha (año, técnica, medidas, edición y, si la
 * vende, el precio)? Son las mismas reglas que se exigen al enviar, sin contar foto y título, que
 * tienen su propio paso.
 */
export function fichaCompleta(w: ExhibitorWorkData, ahora?: Date): boolean {
  return exhibitorWorkProblems({ ...w, imageUrl: "foto", title: "título" }, { forSubmit: true, now: ahora }).length === 0;
}

/** Los cinco pasos de una obra, en orden, cada uno con su tilde. */
export function pasosDeObra(w: ObraParaPasos, ahora?: Date): Paso[] {
  return [
    { clave: "foto", texto: "La foto", hecho: !!w.imageUrl },
    { clave: "titulo", texto: "El título", hecho: w.title.trim().length > 0 },
    { clave: "original", texto: "El original para imprimir", hecho: w.original != null },
    { clave: "ficha", texto: "Los datos de la ficha", hecho: fichaCompleta(w, ahora) },
    { clave: "enviada", texto: "Enviarla a la organización", hecho: ENVIADA.has(w.status) },
  ];
}

export type ResumenDeObras = {
  /** Las que cuentan (no las que sacó la organización). */
  cargadas: number;
  enviadas: number;
  /** Guardadas pero todavía no enviadas (borrador o con cambios pedidos). */
  sinEnviar: number;
  /** Sin el archivo en alta. Las que no se pudo averiguar no se cuentan. */
  sinOriginal: number;
};

export function resumenDeObras(obras: { status: string; original?: unknown }[]): ResumenDeObras {
  const vivas = obras.filter((o) => o.status !== "REMOVED");
  return {
    cargadas: vivas.length,
    enviadas: vivas.filter((o) => ENVIADA.has(o.status)).length,
    sinEnviar: vivas.filter((o) => SIN_ENVIAR.has(o.status)).length,
    sinOriginal: vivas.filter((o) => o.original === null).length,
  };
}

const obras = (n: number) => `${n} ${n === 1 ? "obra" : "obras"}`;

/** "Cargaste 2 de 4", o "Cargaste 2 obras" si la muestra no tiene tope. */
export function textoCargadas(cargadas: number, tope: number | null): string {
  return tope != null ? `Cargaste ${cargadas} de ${tope}` : `Cargaste ${obras(cargadas)}`;
}

/** El aviso amable de lo que falta enviar, o `null` si no falta nada. */
export function textoFaltaEnviar(sinEnviar: number): string | null {
  if (sinEnviar === 0) return null;
  return `Te falta enviar ${obras(sinEnviar)} a la organización.`;
}
