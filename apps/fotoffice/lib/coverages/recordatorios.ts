import { HORAS_DE_MARGEN, horasHastaElEvento } from "./baja-voluntario";
import { ASSIGNMENT_COVERED_STATUSES, COVERAGE_LIVE_STATUSES } from "./states";

/**
 * «El sábado nos vemos»: el recordatorio corto a quien va a cubrir una actividad.
 *
 * **Es la pieza que hace posible pedir 72 horas de aviso.** Pedirle a alguien que avise con tres
 * días de anticipación si no va a poder ir sólo funciona si tres días antes se acuerda de que se
 * anotó. Quien se ofreció hace cinco semanas para un sábado de diciembre no tiene el evento en la
 * cabeza; el recordatorio se lo pone ahí, y en el mismo correo le deja el botón para avisar.
 * Sin esto, la regla de las 72 horas es una cláusula que nadie puede cumplir.
 *
 * **Sale cuando se abre la ventana, no «a las 72 horas exactas».** La tarea corre una vez por día,
 * así que la pregunta no es «¿faltan exactamente tres días?» sino «¿está dentro de la ventana y
 * todavía no se le avisó?». La diferencia importa en el caso que más pasa: quien confirma
 * faltando veinte horas. Con una ventana angosta ése no recibiría nada; así recibe el
 * recordatorio en la pasada siguiente, que es cuando sirve.
 *
 * **Y la ventana mira un día más que el margen, a propósito.** Con 72 horas clavadas, a un evento
 * del sábado a las 15:00 la pasada del miércoles a las 10:00 (77 horas) lo dejaría afuera y lo
 * tomaría recién la del jueves, con 53: el recordatorio llegaría siempre con menos margen del que
 * se le está pidiendo a la persona. Mirando 96 horas, quien lo recibe todavía tiene los tres días
 * enteros, que es justo lo que el correo le ofrece.
 *
 * **La idempotencia vive en el historial de la asignación**, no en `SentEmailLog`: esa tabla
 * guarda la casilla y la clave de plantilla, pero no a qué cobertura pertenece el correo, así que
 * no puede contestar «¿a esta persona ya se le recordó ESTE evento?». El evento
 * `RECORDATORIO_ENVIADO` sobre la asignación sí, y de paso queda a la vista en la ficha.
 */
/**
 * Cuánto antes se mira. El margen que se le pide a la gente más una pasada de la tarea: ver la
 * cabecera. Si cambia `HORAS_DE_MARGEN`, esto se mueve solo.
 */
export const HORAS_DE_AVISO = HORAS_DE_MARGEN + 24;

export type EntradaDelRecordatorio = {
  assignmentStatus: string;
  coverageStatus: string;
  /** Hora de reloj: el horario del rol si lo tiene, si no el de la cobertura. */
  empieza: Date;
  ahora: Date;
  /** Si ya hay un `RECORDATORIO_ENVIADO` en el historial de esta asignación. */
  yaSeEnvio: boolean;
};

export function necesitaRecordatorio(input: EntradaDelRecordatorio): boolean {
  if (input.yaSeEnvio) return false;

  // Sólo a quien dijo que sí. A quien todavía no contestó la invitación le corresponde otro
  // aviso, el de la invitación, y a quien ya se dio de baja ninguno.
  if (!(ASSIGNMENT_COVERED_STATUSES as readonly string[]).includes(input.assignmentStatus)) {
    return false;
  }
  // `CUMPLIDA` está en esa lista y no puede llegar hasta acá —la actividad ya pasó— pero el
  // filtro de las horas lo deja afuera igual, sin depender de eso.

  if (!(COVERAGE_LIVE_STATUSES as readonly string[]).includes(input.coverageStatus)) return false;

  const horas = horasHastaElEvento(input.empieza, input.ahora);
  return horas > 0 && horas <= HORAS_DE_AVISO;
}
