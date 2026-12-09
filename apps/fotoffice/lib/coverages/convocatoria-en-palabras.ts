import { lugaresLibres } from "./cupos";
import { fechaArgentina, fechaHoraArgentina, horaArgentina } from "./format";
import { ASSIGNMENT_LIVE_STATUSES } from "./states";

/**
 * Una convocatoria, pasada a palabras.
 *
 * Acá vive lo que hay que decir de una convocatoria —cuándo, dónde, de qué se trata, qué roles
 * hacen falta— y vive una sola vez, porque lo usan dos formatos que tienen que contar lo mismo:
 * el correo que le llega a cada voluntario (`emails.ts`) y el texto que la coordinación copia
 * para pegar en el grupo de WhatsApp (`compartir.ts`).
 *
 * Estaba adentro de `emails.ts`, de donde salió sin cambiarle una coma. Se movió cuando apareció
 * el segundo formato: dejarlo donde estaba obligaba a copiar cinco funciones, y dos copias de
 * "cómo se escribe una dirección" se separan el día que alguien arregla una sola.
 *
 * Todo lo de este archivo es puro: no lee la base, no sabe de HTML y no manda nada.
 */

/**
 * Un rol de la convocatoria, como lo necesita ver quien está decidiendo si se anota.
 *
 * `lugaresLibres` lo calcula quien llama con la función del mismo nombre de `cupos.ts` —acá no
 * se cuentan asignaciones— y es "lo que quedaba cuando salió el correo", no una verdad eterna:
 * por eso el correo lo aclara al pie.
 *
 * Los tres campos de requisitos son los del rol (`CoverageRole`). Se cargan desde el panel, en
 * el bloque «Qué hace falta para este rol» de cada rol del equipo, y siguen siendo opcionales:
 * el armado tiene que salir prolijo sin ellos, no a pesar de ellos.
 */
export type RolDeConvocatoria = {
  name: string;
  /** Lugares libres al momento de armar el correo. Cero significa completo, no "no mostrar". */
  lugaresLibres: number;
  /** `CoverageRole.equipmentRequired`: flash, objetivo luminoso, trípode, lo que haga falta. */
  equipmentRequired: string | null;
  /** `CoverageRole.requirements`. */
  requirements: string | null;
  /** `CoverageRole.minExperience`. */
  minExperience: string | null;
  /**
   * El horario de ESTE rol, ya escrito, **sólo cuando no es el del evento entero**.
   *
   * «El de la apertura va de 8:30 a 9:30 y el del cierre de 12 a 14» es un dato que decide si
   * alguien puede ir o no. Pero repetir «de 08:30 a 09:30» en el único rol de una cobertura que
   * va de 08:30 a 09:30 es ruido que se lee tres veces en el mismo aviso, así que cuando
   * coincide con el del evento no viaja: ya está arriba, en el renglón CUÁNDO.
   */
  horario: string | null;
};

/**
 * Todo lo que el voluntario necesita para decidir, en un solo lugar.
 *
 * Son los datos que pidió la coordinación de Foto Positiva: hora de fin, dirección completa,
 * horario principal, de qué se trata y qué hace falta llevar. Están todos en la base y ninguno
 * necesitó columna nueva.
 *
 * **`CoverageCall.privateBriefing` no está acá y no puede estar.** Ese campo es para quien ya
 * quedó asignado y se ve en su pantalla, con la sesión iniciada; este correo sale a todo el
 * padrón de colaboradores. Dejarlo afuera del tipo es lo que hace que no se pueda colar por
 * descuido: quien llame no tiene dónde ponerlo.
 */
export type ConvocatoriaParaVoluntario = {
  /** `Coverage.startsAt`. Se formatea acá con los helpers de `format.ts`, nunca a mano. */
  startsAt: Date;
  /** `Coverage.endsAt`. Hasta qué hora hay que estar: sin esto nadie sabe si le da el día. */
  endsAt: Date;
  /** `Coverage.addressLine`. La dirección completa, no sólo la ciudad. */
  addressLine: string | null;
  /** `Coverage.city`. */
  city: string | null;
  /**
   * `CoverageCall.publicSummary`: el resumen que escribe quien coordina. Si está, es lo que se
   * cuenta del evento.
   */
  publicSummary: string | null;
  /**
   * `CoverageRequest.eventDescription`: la descripción tal como la escribió la organización.
   * Respaldo del resumen (ver `deQueSeTrata`).
   */
  eventDescription: string | null;
  /** `CoverageRequest.keyMoments`: qué momento es prioritario cuando la actividad es larga. */
  keyMoments: string | null;
  /** `CoverageCall.applicationsCloseAt`. `null` cuando la convocatoria no tiene plazo. */
  applicationsCloseAt: Date | null;
  roles: readonly RolDeConvocatoria[];
};

/** Un valor de texto libre que vino de la base, listo para usar, o `null` si no hay nada. */
export function texto(valor: string | null | undefined): string | null {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
}

/**
 * Cuándo es, de punta a punta.
 *
 * Misma forma que la pantalla de la convocatoria (`app/portal/coberturas/[callId]/page.tsx`):
 * fecha y hora de inicio, y la hora de fin. Cuando la actividad termina otro día la hora sola
 * mentiría —"de 22:00 hasta las 02:00" parece un viaje al pasado—, así que ahí se repite la
 * fecha.
 *
 * Las dos fechas salen de los helpers de `format.ts`. Acá no se escribe ninguna hora a mano ni se
 * arma ningún formato propio: la zona horaria del módulo se arregla en un solo lugar.
 */
export function cuandoLabel(startsAt: Date, endsAt: Date): string {
  const inicio = fechaHoraArgentina(startsAt);
  return fechaArgentina(startsAt) === fechaArgentina(endsAt)
    ? `${inicio} hasta las ${horaArgentina(endsAt)} hs`
    : `${inicio} hasta el ${fechaHoraArgentina(endsAt)} hs`;
}

/**
 * De qué se trata la actividad.
 *
 * **El resumen de quien coordina tiene prioridad; la descripción de la organización es el
 * respaldo.** Es la opción menos destructiva mientras la institución defina su criterio: con el
 * resumen escrito viaja el resumen, y dejándolo vacío viaja lo que escribió la organización, de
 * modo que quien coordina elige sin que haya que tocar el código. Ninguno de los dos textos se
 * pierde: los dos se siguen viendo en el panel.
 *
 * Queda pendiente de confirmación de la organización (ver el PR): si prefieren que la
 * descripción de la ONG no salga nunca sin pasar por una revisión, se saca el respaldo y listo.
 */
export function deQueSeTrata(input: ConvocatoriaParaVoluntario): string | null {
  return texto(input.publicSummary) ?? texto(input.eventDescription);
}

/** La dirección como se lee: "Ricchieri 426, Rosario". Sin dirección, la ciudad sola. */
export function dondeLabel(input: ConvocatoriaParaVoluntario): string | null {
  const partes = [texto(input.addressLine), texto(input.city)].filter(Boolean);
  return partes.length > 0 ? partes.join(", ") : null;
}

/**
 * Un rol en un renglón.
 *
 * Un rol completo se muestra igual, con la invitación a anotarse de suplente: es lo mismo que
 * ofrece la pantalla, y esconderlo haría que una convocatoria con todo ocupado llegue sin un solo
 * rol, como si no hiciera falta nadie.
 *
 * Los requisitos que no están, no dejan renglón: sin `equipmentRequired` no hay "Hace falta: —",
 * simplemente no se escribe.
 */
export function renglonDeRol(rol: RolDeConvocatoria): string {
  const partes = [
    rol.lugaresLibres > 0
      ? `${rol.name.trim()} — ${rol.lugaresLibres} ${rol.lugaresLibres === 1 ? "lugar libre" : "lugares libres"}`
      : `${rol.name.trim()} — completo, pero podés anotarte como suplente`,
  ];
  // El horario va primero: es lo que decide si la persona puede ir, antes que lo que lleva.
  if (rol.horario) partes.push(`Horario: ${rol.horario}`);
  const equipo = texto(rol.equipmentRequired);
  if (equipo) partes.push(`Hace falta llevar: ${equipo}`);
  const experiencia = texto(rol.minExperience);
  if (experiencia) partes.push(`Experiencia: ${experiencia}`);
  const requisitos = texto(rol.requirements);
  if (requisitos) partes.push(`Además: ${requisitos}`);
  return `• ${partes.join(" · ")}`;
}

/**
 * El horario propio de un rol, o `null` si no tiene uno distinto del evento.
 *
 * **Vacío y "igual al del evento" dan lo mismo acá, y es a propósito.** El formulario del panel
 * precarga estas dos horas con las de la cobertura, para que quien gestiona el evento sólo
 * tenga que corregirlas cuando ese rol va en otro tramo. El efecto es que la mayoría de los
 * roles quedan guardados con el horario del evento: si eso se imprimiera, cada aviso diría dos
 * veces la misma hora. Se compara y se calla.
 *
 * La comparación es por `getTime()` porque estas columnas son hora de reloj sin zona (ver
 * `hora-local.ts`): dos `Date` con los mismos números UTC son la misma hora cargada.
 */
export function horarioDelRol(input: {
  roleStartsAt: Date | null;
  roleEndsAt: Date | null;
  coverageStartsAt: Date;
  coverageEndsAt: Date;
}): string | null {
  const { roleStartsAt, roleEndsAt, coverageStartsAt, coverageEndsAt } = input;
  if (!roleStartsAt && !roleEndsAt) return null;

  const mismoInicio = roleStartsAt?.getTime() === coverageStartsAt.getTime();
  const mismoFin = roleEndsAt?.getTime() === coverageEndsAt.getTime();
  if (mismoInicio && mismoFin) return null;

  // Sólo una de las dos cargada: se dice lo que se sabe y no se inventa la otra punta.
  if (!roleEndsAt) return `desde las ${horaArgentina(roleStartsAt!)} hs`;
  if (!roleStartsAt) return `hasta las ${horaArgentina(roleEndsAt)} hs`;

  // Dentro del mismo día del evento la fecha ya se dijo arriba: alcanzan las horas.
  return fechaArgentina(roleStartsAt) === fechaArgentina(coverageStartsAt) &&
    fechaArgentina(roleEndsAt) === fechaArgentina(roleStartsAt)
    ? `de ${horaArgentina(roleStartsAt)} a ${horaArgentina(roleEndsAt)} hs`
    : cuandoLabel(roleStartsAt, roleEndsAt);
}

/**
 * Los roles de la cobertura, como los muestra el correo a los voluntarios.
 *
 * Los lugares libres se cuentan acá, en el momento de armar el aviso, con la misma función que
 * usa la pantalla de la convocatoria (`lugaresLibres` de `cupos.ts`): las asignaciones vivas
 * ocupan lugar aunque la persona todavía no haya contestado. Un rol completo no se esconde —el
 * correo ofrece anotarse de suplente, igual que la pantalla—, así que la lista sale entera.
 */
export function rolesParaElAviso(
  roles: readonly {
    name: string;
    vacancies: number;
    requirements: string | null;
    minExperience: string | null;
    equipmentRequired: string | null;
    startsAt: Date | null;
    endsAt: Date | null;
    assignments: readonly { status: string }[];
  }[],
  /**
   * El horario de la cobertura, para saber qué rol tiene uno DISTINTO.
   *
   * Es obligatorio y no tiene valor por omisión a propósito: sin él no se puede decidir si el
   * horario del rol aporta algo, y un parámetro opcional haría que quien llame se olvide y el
   * aviso repita la hora sin que nadie se entere.
   */
  evento: { startsAt: Date; endsAt: Date },
): RolDeConvocatoria[] {
  return roles.map((r) => ({
    name: r.name,
    lugaresLibres: lugaresLibres({
      vacancies: r.vacancies,
      asignadasVivas: r.assignments.filter((a) =>
        (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(a.status),
      ).length,
      // `lugaresLibres` no la usa; se completa igual porque el tipo la pide.
      asignadasAceptadas: 0,
    }),
    equipmentRequired: r.equipmentRequired,
    requirements: r.requirements,
    minExperience: r.minExperience,
    horario: horarioDelRol({
      roleStartsAt: r.startsAt,
      roleEndsAt: r.endsAt,
      coverageStartsAt: evento.startsAt,
      coverageEndsAt: evento.endsAt,
    }),
  }));
}
