import { instanteDeHoraLocal } from "./hora-local";
import { COVERAGE_LIVE_STATUSES, isCoverageStatus } from "./states";
import { canTransitionAssignment } from "./transitions";

/**
 * El voluntario avisa que esta vez no va a poder ir. Módulo PURO.
 *
 * ── Qué problema resuelve ──
 *
 * Hasta acá, quien decía «sí, cuenten conmigo» no tenía ninguna salida en el portal: la
 * invitación admite «esta vez no puedo» sólo mientras está sin contestar, y después la única
 * forma de salir del equipo era que la coordinación lo sacara a mano. Quien no podía ir tenía
 * que escribir por WhatsApp y esperar que alguien lo leyera.
 *
 * ── Por qué las 72 horas NO son un candado ──
 *
 * La regla que pidió la institución es «avisá con al menos 72 horas». Implementada como un
 * candado —el botón desaparece dentro de ese plazo— el resultado no es que la persona vaya
 * igual: es que no avisa y no aparece. Se cambiaría una baja avisada con 20 horas, que todavía
 * deja margen para buscar a alguien, por un ausente sorpresa el día del evento, que es el único
 * caso que de verdad duele.
 *
 * Por eso acá las 72 horas no habilitan ni deshabilitan nada: sólo dicen **con qué tono** se
 * habla y con cuánta urgencia se avisa a quien gestiona el evento. El botón está siempre,
 * mientras la actividad no haya empezado.
 *
 * ── El tono ──
 *
 * Es trabajo voluntario. Nadie se comprometió a nada, nadie incumple y nadie tiene que dar
 * explicaciones: el motivo es opcional incluso sobre la hora. Los textos de este archivo tienen
 * una prueba que los revisa palabra por palabra (ver `baja-voluntario.test.ts`), justamente
 * porque la primera versión de todo esto sonaba a reglamento de trabajo.
 */

/**
 * Las horas de anticipación que la institución considera cómodas.
 *
 * Es el número que la ONG eligió y el que usan los textos. No es un plazo que se incumpla: ver
 * la cabecera.
 */
export const HORAS_DE_MARGEN = 72;

/** Un milisegundo convertido a horas, para no repetir el número mágico. */
const MS_POR_HORA = 60 * 60 * 1000;

/**
 * Cuántas horas faltan para que la actividad empiece. Negativo si ya empezó.
 *
 * **El primer argumento es hora de reloj, el segundo es un instante.** Las columnas de horario
 * del módulo guardan la hora que una persona tipeó, sin zona (ver `hora-local.ts`), así que
 * compararlas crudo contra `new Date()` da tres horas de diferencia — y en una computadora de
 * Rosario da distinto que en el servidor, que corre en UTC. Justo en el borde de las 72 horas
 * eso cambiaría el aviso que recibe quien gestiona el evento.
 */
export function horasHastaElEvento(empiezaHoraDeReloj: Date, ahoraInstante: Date): number {
  const empieza = instanteDeHoraLocal(empiezaHoraDeReloj);
  return (empieza.getTime() - ahoraInstante.getTime()) / MS_POR_HORA;
}

export type EstadoDeLaBaja =
  | { puede: false; motivo: string }
  | {
      puede: true;
      /** Si faltan menos de `HORAS_DE_MARGEN`: cambia el texto y la urgencia del aviso. */
      sobreLaHora: boolean;
      horasQueFaltan: number;
    };

/**
 * Si a esta persona le corresponde el botón de «esta vez no voy a poder», y con qué texto.
 *
 * El orden de los controles es el de la causa real, igual que en `equipo.ts`: primero si esta
 * persona está en el equipo, después si la actividad sigue en pie, y recién al final el
 * horario. Así el mensaje que se lee es el del motivo verdadero y no el del último control.
 *
 * **La máquina de estados decide quién puede, no una lista escrita acá.** `BAJA` sale de
 * `ACEPTADA` y de `CONFIRMADA` y de ningún otro lado, y eso vive en `transitions.ts`: repetirlo
 * acá sería tener dos verdades que se van a separar con el tiempo.
 */
export function estadoDeLaBaja(input: {
  assignmentStatus: string;
  coverageStatus: string;
  /** `Coverage.startsAt` o el del rol si lo tiene: hora de reloj argentina. */
  empieza: Date;
  /** Un instante real, normalmente `new Date()`. */
  ahora: Date;
}): EstadoDeLaBaja {
  if (!canTransitionAssignment(input.assignmentStatus, "BAJA")) {
    return { puede: false, motivo: "Ya no estás en el equipo de esta actividad." };
  }

  if (
    !isCoverageStatus(input.coverageStatus) ||
    !(COVERAGE_LIVE_STATUSES as readonly string[]).includes(input.coverageStatus)
  ) {
    return { puede: false, motivo: "Esta actividad ya está cerrada." };
  }

  const horasQueFaltan = horasHastaElEvento(input.empieza, input.ahora);
  if (horasQueFaltan <= 0) {
    return {
      puede: false,
      motivo: "Esta actividad ya empezó. Si no pudiste ir, escribile a quien la gestiona.",
    };
  }

  return { puede: true, sobreLaHora: horasQueFaltan < HORAS_DE_MARGEN, horasQueFaltan };
}

export type TextosDeLaBaja = {
  /** El renglón que acompaña al botón en la pantalla de la actividad. */
  invitacion: string;
  etiquetaBoton: string;
  /** El encabezado de la pantalla donde se avisa. */
  titulo: string;
  explicacion: string;
  ayudaDelCampo: string;
  /** Lo que se lee cuando ya quedó avisado. */
  confirmacion: string;
};

/**
 * Lo que se le dice a la persona, según si tiene tiempo de sobra o está sobre la hora.
 *
 * Ninguno de los dos juegos reclama, agradece al final y deja el motivo como opcional. Sobre la
 * hora lo único que cambia es que se le pide un favor concreto —un mensaje al grupo— en lugar
 * de hacerle notar que avisó tarde.
 *
 * Estas frases no nombran al voluntario ni a la institución, así que sirven igual para una ONG
 * que llama «voluntarios» a su gente y para un club que les dice «socios»: la terminología
 * configurable del módulo (`terminology.ts`) no hace falta acá.
 */
export function textosDeLaBaja(sobreLaHora: boolean): TextosDeLaBaja {
  if (sobreLaHora) {
    return {
      invitacion: "¿Se te complicó? Avisanos igual, aunque sea sobre la hora: siempre es mejor saberlo.",
      etiquetaBoton: "Esta vez no voy a poder",
      titulo: "Avisanos que esta vez no podés",
      explicacion:
        "Falta poco para la actividad, así que además de avisarnos acá te pedimos un favor: " +
        "tirá un mensaje al grupo, por si alguien puede dar una mano. Nada más que eso.",
      ayudaDelCampo: "Si querés contarnos algo, acá abajo (opcional)",
      confirmacion:
        "Listo. Gracias por avisar — en serio, nos sirve muchísimo. Te esperamos en la próxima.",
    };
  }

  return {
    invitacion: "¿Se te complicó? Avisanos y listo.",
    etiquetaBoton: "Esta vez no voy a poder",
    titulo: "Avisanos que esta vez no podés",
    explicacion:
      "Liberamos tu lugar y lo volvemos a ofrecer. No hace falta que des explicaciones.",
    ayudaDelCampo: "Si querés contarnos algo, acá abajo (opcional)",
    confirmacion:
      "Listo. Gracias por avisar — en serio, nos sirve muchísimo. Te esperamos en la próxima.",
  };
}

/**
 * Cuánto falta, para quien gestiona el evento y va a salir a buscar reemplazo.
 *
 * **Los días se redondean para abajo, a propósito.** 95 horas son casi cuatro días, pero quien
 * lee esto está por decidir si le alcanza el tiempo: decirle «4 días» cuando le quedan 3 días y
 * 23 horas lo hace contar con un día que no tiene. Para abajo, el número nunca promete más
 * margen del que hay.
 *
 * No es `cuantoFalta` de `que-esperar.ts`: aquella cuenta días de calendario y habla en
 * «mañana» y «pasado», que es como se le cuenta a quien va a ir. Acá hace falta el número.
 */
export function anticipacionEnPalabras(horas: number): string {
  if (horas < 1) return "menos de una hora";
  if (horas < 24) {
    const enteras = Math.floor(horas);
    return enteras === 1 ? "1 hora" : `${enteras} horas`;
  }
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "1 día" : `${dias} días`;
}
