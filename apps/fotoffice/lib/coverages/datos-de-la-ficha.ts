import { fechaDelCalendario } from "./format";

/**
 * Qué datos de una solicitud se muestran en su ficha, y cuáles no ocupan lugar.
 *
 * La ficha de una solicitud no es el formulario público con las respuestas adentro: cada
 * institución pregunta lo que necesita —de los 26 campos del catálogo, FOTOPOSITIVA tiene diez
 * apagados— y lo que no se preguntó no tiene respuesta que leer. Una ficha que dibuja los 26
 * renglones igual le muestra a quien coordina una grilla mayormente de guiones, y el dato que sí
 * está se pierde entre los huecos.
 *
 * **La regla es una sola: un dato sin respuesta no se muestra.** Así la ficha se arma sola con lo
 * que esa organización escribió, sin que la pantalla tenga que saber qué campos apagó la
 * institución ni repetir esa configuración por su cuenta. Si mañana FOTOPOSITIVA vuelve a
 * preguntar el CUIT, el renglón aparece el día que llega la primera respuesta.
 *
 * **La excepción es `aunqueNoHayaRespuesta`, y son las tres preguntas de elección**
 * (`venueKind`, `otherCoverage`, `showcaseScope`). Ahí el guión no es un hueco: es la única forma
 * de distinguir "no se preguntó" —las solicitudes anteriores a esas preguntas, que no las tienen—
 * de una respuesta. Y la diferencia cambia lo que se puede hacer con el pedido: si
 * «¿Nos autorizan a compartir material?» desapareciera cuando está vacío, la ficha de una
 * solicitud vieja se leería igual que la de una organización que no pidió restricciones, y alguien
 * publicaría fotos que nadie autorizó. Lo mismo con «¿va a haber otro equipo cubriendo?», que es
 * criterio de priorización: no saberlo es distinto de que no haya otro.
 *
 * Módulo puro a propósito, con su test al lado: la regla de qué se ve no se puede verificar
 * mirando una pantalla, que muestra una sola solicitud de una sola institución.
 */

/** El guión que se dibuja cuando la ausencia de respuesta es ella misma el dato. */
export const SIN_RESPUESTA = "—";

/** Lo que puede haber guardado una columna de la solicitud. */
export type ValorGuardado = string | number | Date | null | undefined;

/** Un dato de la solicitud, como lo declara la pantalla. */
export type DatoDeLaFicha = {
  /** El nombre del dato, en las palabras de quien coordina. */
  label: string;
  /** Lo que guardó la solicitud. */
  valor: ValorGuardado;
  /** Ocupa las dos columnas de la grilla. */
  ancho?: boolean;
  /** Se muestra con un guión aunque no haya respuesta. Ver la excepción, arriba. */
  aunqueNoHayaRespuesta?: boolean;
};

/** Un dato que va a la pantalla, ya con su texto resuelto. */
export type DatoVisible = {
  label: string;
  valor: string;
  ancho: boolean;
};

/**
 * El texto de una respuesta guardada, o `null` si no hay nada que mostrar.
 *
 * Un texto de espacios cuenta como vacío; el **cero no**. «0 fotógrafos» y «no contestaron
 * cuántos» son dos cosas distintas, y la segunda no se puede escribir con un número.
 *
 * Una fecha se lee como día del calendario y no como instante: el único campo de fecha que
 * llega acá es «para cuándo las necesitan», que se elige en un selector sin hora y se guarda
 * como medianoche UTC. Leído en hora argentina ese día se corre uno para atrás, y la ficha
 * diría el 19 donde la organización pidió el 20 (ver `fechaDelCalendario`). El comienzo y el
 * final de la actividad no pasan por acá: son instantes y la pantalla los escribe con
 * `fechaHoraArgentina`.
 */
export function textoDeLaRespuesta(valor: ValorGuardado): string | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "string") return valor.trim() || null;
  if (typeof valor === "number") return Number.isFinite(valor) ? String(valor) : null;
  // Una fecha inválida no se muestra: `Intl` la formatearía como "Invalid Date".
  return Number.isNaN(valor.getTime()) ? null : fechaDelCalendario(valor);
}

/** Si un dato tiene algo que mostrar en la ficha. */
export function hayRespuesta(valor: ValorGuardado): boolean {
  return textoDeLaRespuesta(valor) !== null;
}

/**
 * De los datos que declara la pantalla, los que se dibujan.
 *
 * Conserva el orden en que llegaron: el orden de la ficha lo decide la pantalla, no esta regla.
 */
export function datosVisibles(datos: readonly DatoDeLaFicha[]): DatoVisible[] {
  const salida: DatoVisible[] = [];
  for (const dato of datos) {
    const texto = textoDeLaRespuesta(dato.valor);
    if (texto === null && !dato.aunqueNoHayaRespuesta) continue;
    salida.push({
      label: dato.label,
      valor: texto ?? SIN_RESPUESTA,
      ancho: dato.ancho ?? false,
    });
  }
  return salida;
}

/**
 * Los enlaces de documentación que se pueden abrir, de la lista que guardó la solicitud.
 *
 * `documentationLinks` es lo único que llega como lista y lo único que la ficha vuelve
 * apretable, así que el filtro va acá y no en la pantalla: son enlaces que escribió gente de
 * afuera, y sólo se abren los que apuntan a la web. `parseCoverageRequest` ya descarta el resto
 * al guardar; esto es la segunda vuelta, para las filas que se hayan cargado por otro camino.
 */
export function enlacesVisibles(valor: readonly string[] | null | undefined): string[] {
  if (!valor) return [];
  return valor.map((v) => v.trim()).filter((v) => /^https?:\/\//i.test(v));
}
