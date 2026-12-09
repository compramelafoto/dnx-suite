/**
 * Lo que se le dice al voluntario mientras espera. Módulo PURO.
 *
 * ── Por qué esto no vive en `states.ts` ──
 *
 * Ahí viven **etiquetas**: palabras cortas para una lista de veinte filas («Recibida»,
 * «Preseleccionada»). Acá viven **explicaciones**: frases para la persona que se ofreció un
 * sábado y abre el portal a preguntarse qué pasó con eso. «Recibida» no contesta esa pregunta;
 * «Cuando se arme el equipo te avisamos por correo» sí.
 *
 * Las dos cosas conviven: un estado que no necesita explicación cae en la etiqueta del portal,
 * y un estado nuevo que nadie agregó acá también. La pantalla nunca queda en blanco.
 */

import { horaLocalDeAhora, partesDeHoraLocal } from "./hora-local";
import { applicationStatusPortalLabel } from "./states";

const MESES_CORTOS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

/**
 * Un instante → «9 dic», la fecha corta para meter en medio de una frase.
 *
 * `anotadaEl` es `createdAt`: un instante que estampó el sistema, no una hora que tipeó una
 * persona. Por eso pasa por `horaLocalDeAhora` antes de leerse: a la 01:00 UTC del 10 en la
 * Argentina son las 22 del 9, y la postulación se hizo el 9.
 *
 * No se usa `fechaDeInstante` de `format.ts` porque esa devuelve `09.12.2026`, que es lo que
 * quiere una columna de tabla y no lo que quiere una oración.
 */
function fechaCortaDeInstante(instante: Date): string {
  const p = partesDeHoraLocal(horaLocalDeAhora(instante));
  return `${p.dia} ${MESES_CORTOS[p.mes - 1]}`;
}

/** El día de calendario argentino de una hora de reloj, con la hora descartada. */
function diaDeCalendario(horaDeReloj: Date): number {
  const p = partesDeHoraLocal(horaDeReloj);
  return Date.UTC(p.anio, p.mes - 1, p.dia) / 86_400_000;
}

/**
 * Qué sigue después de anotarse, contado como se lo contaría una persona.
 *
 * Un estado que este archivo no conoce —porque alguien agregó uno nuevo— cae en la etiqueta
 * del portal en lugar de dejar el bloque vacío.
 */
export function queEsperarDeLaPostulacion(
  status: string,
  anotadaEl: Date,
): string {
  switch (status) {
    case "RECIBIDA":
    case "EN_REVISION":
      return `Te anotaste el ${fechaCortaDeInstante(anotadaEl)}. Cuando se arme el equipo te avisamos por correo.`;
    case "PRESELECCIONADA":
      return "Te tienen en cuenta. Cuando se arme el equipo te avisamos por correo.";
    case "SELECCIONADA":
      return "Quedaste. Los detalles están arriba, en «Lo que viene».";
    case "RETIRADA":
      return "Te bajaste de esta convocatoria.";
    case "VENCIDA":
      return "La convocatoria se cerró sin que se armara el equipo.";
    default:
      return applicationStatusPortalLabel(status);
  }
}

/**
 * Cuánto falta para un evento, en días de calendario argentinos.
 *
 * Se cuentan **días de calendario**, no horas corridas: por milisegundos, un evento que empieza
 * en 25 horas sería «mañana» y uno que empieza en 23 sería «hoy», que no es como habla nadie.
 * Un evento que ya arrancó pero no terminó dice «hoy», no «en 0 días».
 *
 * `empiezaHoraDeReloj` es una columna del módulo (hora de reloj argentina) y `ahoraInstante` es
 * un instante real, así que sólo el segundo se convierte.
 */
export function cuantoFalta(
  empiezaHoraDeReloj: Date,
  ahoraInstante: Date,
): string {
  const dias =
    diaDeCalendario(empiezaHoraDeReloj) -
    diaDeCalendario(horaLocalDeAhora(ahoraInstante));
  if (dias === 0) return "hoy";
  if (dias === 1) return "mañana";
  if (dias > 1) return `en ${dias} días`;
  if (dias === -1) return "pasó ayer";
  return `pasó hace ${-dias} días`;
}
