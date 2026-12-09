/**
 * La regla de horas del módulo Solicitudes y Coberturas. Módulo PURO: sin Prisma, sin `Intl`
 * y sin leer la zona de la máquina.
 *
 * ── Qué guardan de verdad las columnas de horario ──
 *
 * `Coverage.startsAt`, `Coverage.endsAt`, `CoverageRequest.startsAt`, `CoverageRequest.endsAt`,
 * `CoverageRequest.expectedDeliveryAt`, `CoverageRole.startsAt`, `CoverageRole.endsAt`,
 * `CoverageCall.applicationsCloseAt` y `CoverageAssignment.respondBy` son `timestamp without
 * time zone` en Postgres: **números sin zona**. Lo que hay ahí es la hora de reloj argentina
 * tal como la escribió una persona en un `<input type="datetime-local">`, que es un campo que
 * tampoco dice con qué huso se completó.
 *
 * Esto NO es una decisión nueva: es lo que hay en producción. La cobertura SC-2026-0002 tiene
 * `2026-12-22 17:30` y la organización escribió a mano «Lo más imp es de 18 a 20» —una franja
 * que sólo cabe dentro de 17:30 a 21:30—. Y las 51 coberturas de 2015-2017 importadas desde la
 * planilla de Foto Positiva guardan exactamente la hora que la planilla anotaba: la nota de
 * importación de SC-2016-0001 dice «17.45hs» y la columna dice `17:45`.
 *
 * ── Por qué hace falta este módulo ──
 *
 * `new Date("2026-12-22T17:30")` —un texto de `datetime-local`, sin zona— lo interpreta el
 * motor en la hora de la máquina. En una computadora de Rosario da las 20:30 UTC; en Vercel,
 * que corre en UTC, da las 17:30 UTC. O sea: **la misma carga guardaba horas distintas según
 * dónde corriera el servidor**. Acá los números se arman y se leen siempre con los campos UTC
 * del `Date`, así que el resultado es el mismo en cualquier máquina.
 *
 * ── Lo que este módulo NO sirve para leer ──
 *
 * Los instantes que estampa el sistema: `createdAt`, `updatedAt`, `respondedAt`,
 * `confirmedAt`. Esos los escribe Prisma con `new Date()`, son momentos de verdad y se guardan
 * en UTC. Para mostrarlos hay que convertir de UTC a hora argentina, que es lo que hacen
 * `fechaDeInstante` y `fechaHoraDeInstante` en `./format.ts`.
 *
 * La línea entre las dos familias es simple: **lo que una persona tipeó en un formulario es
 * hora de reloj; lo que el sistema estampó es un instante.**
 */

/** `AAAA-MM-DD` o `AAAA-MM-DDTHH:MM`, con segundos opcionales. Nada más. */
const PATRON = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

export type PartesHoraLocal = {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
};

/**
 * El texto de un `<input type="datetime-local">` o `<input type="date">` → el `Date` que se
 * guarda, con esos mismos números en sus campos UTC.
 *
 * Devuelve `null` para cualquier cosa que no sea una fecha real, y ahí está la diferencia con
 * `Date.UTC` a secas: `Date.UTC(2026, 1, 31)` no falla, se corre al 3 de marzo. Un 31 de
 * febrero tiene que ser un error visible —«Falta cuándo empieza la actividad»— y no una
 * cobertura agendada tres días después en silencio. Por eso se comprueba que los componentes
 * del resultado sean los que entraron.
 *
 * Un campo `date` sin hora queda a las 00:00, igual que antes de este módulo.
 */
export function leerHoraLocal(texto: string | null | undefined): Date | null {
  const t = texto?.trim();
  if (!t) return null;

  const m = PATRON.exec(t);
  if (!m) return null;

  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const hora = m[4] === undefined ? 0 : Number(m[4]);
  const minuto = m[5] === undefined ? 0 : Number(m[5]);
  const segundo = m[6] === undefined ? 0 : Number(m[6]);

  const d = new Date(Date.UTC(anio, mes - 1, dia, hora, minuto, segundo));
  if (Number.isNaN(d.getTime())) return null;

  // El 31 de febrero no existe: si el calendario corrió la fecha, el texto no era una fecha.
  const mismo =
    d.getUTCFullYear() === anio &&
    d.getUTCMonth() === mes - 1 &&
    d.getUTCDate() === dia &&
    d.getUTCHours() === hora &&
    d.getUTCMinutes() === minuto &&
    d.getUTCSeconds() === segundo;

  return mismo ? d : null;
}

/** Los números de reloj que lleva guardados ese `Date`. */
export function partesDeHoraLocal(date: Date): PartesHoraLocal {
  return {
    anio: date.getUTCFullYear(),
    mes: date.getUTCMonth() + 1,
    dia: date.getUTCDate(),
    hora: date.getUTCHours(),
    minuto: date.getUTCMinutes(),
  };
}

/**
 * El `Date` guardado → el valor de un `<input type="datetime-local">`: `AAAA-MM-DDTHH:MM`.
 *
 * Es la vuelta exacta de `leerHoraLocal`: abrir el formulario y guardarlo sin tocar nada deja
 * la misma hora que había. Sin esa simetría, cada edición de una cobertura le correría el
 * horario un rato.
 */
export function escribirHoraLocal(date: Date): string {
  const p = partesDeHoraLocal(date);
  return `${p.anio.toString().padStart(4, "0")}-${dos(p.mes)}-${dos(p.dia)}T${dos(p.hora)}:${dos(p.minuto)}`;
}

function dos(n: number): string {
  return n.toString().padStart(2, "0");
}

/**
 * Cuánto hay que sumarle a una hora de reloj argentina para llegar al instante real.
 *
 * Son tres horas porque la Argentina está fija en UTC−03:00 y no usa horario de verano desde
 * 2009. Si algún día volviera a usarlo, **este es el único lugar que cambia**: habría que
 * reemplazar la constante por un cálculo que mire la fecha, y las dos funciones de abajo
 * seguirían sirviendo.
 *
 * No se usa `Intl` ni la zona de la máquina a propósito: este módulo es puro (lo dice la
 * cabecera del archivo) y tiene que dar el mismo resultado en una computadora de Rosario y en
 * un servidor que corre en UTC.
 */
export const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

/**
 * Una hora de reloj argentina → el instante real en que ocurre.
 *
 * Sirve para armar un archivo de calendario o un enlace de Google: ahí las horas van en UTC de
 * verdad, así que las 9:00 de reloj tienen que salir como las 12:00 UTC. Pasar el `Date`
 * guardado tal cual —que lleva el 9 en su campo UTC— agendaría el evento a las 6 de la mañana.
 */
export function instanteDeHoraLocal(horaDeReloj: Date): Date {
  return new Date(horaDeReloj.getTime() + DESFASE_ARGENTINA_MS);
}

/**
 * Un instante real → un `Date` con la hora de reloj argentina de ese momento en sus campos UTC.
 *
 * Es lo que hace falta para comparar «ahora» contra las columnas de horario del módulo, que
 * guardan hora de reloj: a la 01:00 UTC del 15 en la Argentina son las 22:00 del 14, y un
 * evento que termina a las 23:00 del 14 todavía no pasó.
 */
export function horaLocalDeAhora(instante: Date): Date {
  return new Date(instante.getTime() - DESFASE_ARGENTINA_MS);
}
