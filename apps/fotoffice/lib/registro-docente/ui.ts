// Lógica pura del design system docente «Cuaderno cálido».
// Sin React ni acceso a datos: la usan los componentes de components/docente/.

import { leerCelda, redondear2 } from "./notas";
import type { Reglas } from "./reglas";

export type TipoClase = "CLASE" | "TAREA" | "TP";

/** El tipo se deduce de los campos que ya tiene la clase. El TP gana sobre la tarea. */
export function tipoDeClase(c: { tieneTp: boolean; tieneTarea: boolean }): TipoClase {
  if (c.tieneTp) return "TP";
  if (c.tieneTarea) return "TAREA";
  return "CLASE";
}

/**
 * Iniciales para el avatar.
 * - «APELLIDO1 APELLIDO2, NOMBRE1 NOMBRE2» -> primera letra de la primera
 *   palabra antes de la coma + primera letra de la primera palabra después.
 * - Sin coma: primera letra de la primera y de la última palabra.
 * - Vacío o en blanco: «?».
 */
export function iniciales(nombre: string): string {
  const limpio = nombre.trim();
  if (!limpio) return "?";
  const primera = (texto: string) => texto.trim().split(/\s+/)[0]?.charAt(0) ?? "";

  let letras: string;
  const coma = limpio.indexOf(",");
  if (coma >= 0) {
    const apellido = primera(limpio.slice(0, coma));
    const nombres = primera(limpio.slice(coma + 1));
    letras = apellido + nombres;
  } else {
    const palabras = limpio.split(/\s+/);
    letras =
      palabras.length === 1
        ? palabras[0].charAt(0)
        : palabras[0].charAt(0) + palabras[palabras.length - 1].charAt(0);
  }
  return letras ? letras.toUpperCase() : "?";
}

// Paleta fija de 5 pares: verde agua, coral, ámbar, celeste y piedra.
const PALETA_AVATAR: ReadonlyArray<{ fondo: string; texto: string }> = [
  { fondo: "#ccfbf1", texto: "#0f766e" },
  { fondo: "#ffe4e6", texto: "#be123c" },
  { fondo: "#fef3c7", texto: "#b45309" },
  { fondo: "#e0f2fe", texto: "#0369a1" },
  { fondo: "#f5f5f4", texto: "#57534e" },
];

/** Color del avatar: siempre el mismo para el mismo nombre (hash simple sobre el nombre normalizado). */
export function colorAvatar(nombre: string): { fondo: string; texto: string } {
  const normalizado = nombre.trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < normalizado.length; i++) {
    hash = (hash * 31 + normalizado.charCodeAt(i)) >>> 0;
  }
  return PALETA_AVATAR[hash % PALETA_AVATAR.length];
}

/** Verdadero si las faltas llegaron al 80 % del límite. Sin límite, nunca. */
export function cercaDelLimite(faltas: number, limite: number | null): boolean {
  if (limite === null || limite <= 0) return false;
  return faltas >= limite * 0.8;
}

/**
 * Posición 0-based a la que hay que mover el elemento `desde` al soltarlo sobre
 * `hasta` (la que esperan moverClaseAction y moverUnidadAction). Devuelve null
 * si no hay que hacer nada: se soltó fuera de la lista, en el mismo lugar o
 * algún id no está en la lista.
 */
export function posicionDestino(
  ids: readonly string[],
  desde: string,
  hasta: string | null,
): number | null {
  if (hasta === null || hasta === desde) return null;
  const origen = ids.indexOf(desde);
  const destino = ids.indexOf(hasta);
  if (origen < 0 || destino < 0) return null;
  return destino;
}

/**
 * Lo que pasa al soltar un ítem arrastrado: la lista de ids ya reordenada y la posición final del ítem.
 * Devuelve null si no hay nada que hacer (mismo lugar, fuera de la lista o ids desconocidos).
 */
export function reordenar(
  ids: readonly string[],
  desde: string,
  hasta: string | null,
): { ids: string[]; posicion: number } | null {
  const posicion = posicionDestino(ids, desde, hasta);
  if (posicion === null) return null;
  const nuevos = ids.filter((id) => id !== desde);
  nuevos.splice(posicion, 0, desde);
  return { ids: nuevos, posicion };
}

export type EstadoNota = "aprobada" | "desaprobada" | null;

/**
 * Cómo está una nota según la nota de aprobación del curso (o del estudiante).
 * Las reglas sólo definen aprobar o no: no hay una franja «en riesgo», así que no se inventa.
 * Sin nota (o no numérica) devuelve null.
 */
export function estadoDeNota(nota: number | null | undefined, aprobacion: number): EstadoNota {
  if (nota === null || nota === undefined || !Number.isFinite(nota)) return null;
  // Se compara la nota como se muestra (dos decimales): 5,999 se ve «6» y aprueba con 6.
  return redondear2(nota) >= aprobacion ? "aprobada" : "desaprobada";
}

// Texto en el tono oscuro de cada color sobre su fondo suave (contraste mayor a 4,5:1).
const CLASE_NOTA: Record<Exclude<EstadoNota, null>, string> = {
  aprobada: "bg-[var(--doc-primario-suave)] text-[var(--doc-primario)]",
  desaprobada: "bg-[var(--doc-peligro-suave)] text-[var(--doc-tp)]",
};

/** Clases de color de una nota: verde agua si aprobó, coral si no. Sin estado, nada. */
export function claseDeNota(estado: EstadoNota): string {
  return estado ? CLASE_NOTA[estado] : "";
}

/**
 * Estado de lo escrito en una celda de la planilla. La nota se lleva de la escala de la evaluación
 * (`notaMaxima`) a la del curso antes de compararla. Ausente, no entregó, exceptuado, vacío o inválido: null.
 */
export function estadoDeCelda(
  texto: string,
  notaMaxima: number,
  reglas: Pick<Reglas, "notaAprobacion" | "notaMaxima">,
): EstadoNota {
  const leida = leerCelda(texto, notaMaxima);
  if (!leida.ok || leida.vacia || leida.valor === null) return null;
  const enEscalaDelCurso = notaMaxima > 0 ? (leida.valor / notaMaxima) * reglas.notaMaxima : leida.valor;
  return estadoDeNota(enEscalaDelCurso, reglas.notaAprobacion);
}
