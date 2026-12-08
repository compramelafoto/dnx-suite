import { COVERAGES_TIME_ZONE } from "./constants";

/**
 * Las fechas como se escriben acá: `26.09.2026`.
 *
 * El formato no es decorativo. Una fecha leída al revés —26 de septiembre contra 9 de junio—
 * manda a un fotógrafo el día equivocado a una actividad que no se repite.
 *
 * La zona se fija siempre y no se toma la del servidor: Vercel corre en UTC, y una cobertura
 * de las 21 h aparecería al día siguiente.
 */
const FECHA = new Intl.DateTimeFormat("es-AR", {
  timeZone: COVERAGES_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const HORA = new Intl.DateTimeFormat("es-AR", {
  timeZone: COVERAGES_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function fechaArgentina(date: Date): string {
  // `Intl` para es-AR devuelve "26/09/2026"; el diseño pide puntos.
  return FECHA.format(date).replace(/\//g, ".");
}

export function horaArgentina(date: Date): string {
  return HORA.format(date).replace(/^24:/, "00:");
}

export function fechaHoraArgentina(date: Date): string {
  return `${fechaArgentina(date)}, ${horaArgentina(date)}`;
}

const FECHA_UTC = new Intl.DateTimeFormat("es-AR", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/**
 * Un día del calendario, de los que se eligen en un campo de fecha sin hora.
 *
 * **Se lee en UTC, y eso no contradice la regla de arriba: la respeta.** Un campo `date` manda
 * `2026-04-20`, y `new Date("2026-04-20")` es la medianoche **UTC** de ese día (ver `fecha()` en
 * `request-form.ts`, que es por donde entra `expectedDeliveryAt`). Leída en hora argentina, esa
 * medianoche cae a las 21 del día anterior: la ficha diría que las fotos se necesitan el 19
 * cuando la organización pidió el 20. No hay ninguna hora que convertir —nadie eligió una hora—
 * así que el día se lee en la misma zona en la que se guardó.
 *
 * Para un instante de verdad —el comienzo de una actividad, un evento del historial— va
 * `fechaArgentina`, que sí tiene que mover la zona.
 */
export function fechaDelCalendario(date: Date): string {
  return FECHA_UTC.format(date).replace(/\//g, ".");
}
