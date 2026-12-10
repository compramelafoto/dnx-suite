/**
 * Agendar una cobertura: el archivo `.ics` y el enlace de Google Calendar. Módulo PURO.
 *
 * ── La trampa que resuelve este archivo ──
 *
 * Las columnas de horario del módulo guardan **hora de reloj argentina sin zona** (lo explica
 * `./hora-local.ts`). Un calendario, en cambio, quiere instantes de verdad. Si se le pasa el
 * `Date` guardado tal cual —que lleva el 9 en su campo UTC— el evento de las 9 de la mañana
 * queda agendado a las 6. Por eso todo horario pasa por `instanteDeHoraLocal` antes de
 * formatearse.
 *
 * `lib/turnos/ics.ts` sirve de referencia del formato, pero **no se importa**: su `fechaIcs`
 * usa `toISOString()` sobre la fecha cruda, que es justamente el error de arriba. Su `escapar`
 * además no escapa el punto y coma (`"\;"` en JavaScript es `";"` a secas, sin la barra).
 *
 * ── Qué se le cuenta a cada uno ──
 *
 * El `privateBriefing` de la asignación —teléfono de emergencia, contacto del día— **no sale
 * de acá**, ni en el archivo ni en el enlace. En cuanto el voluntario importa el evento, el
 * texto queda en los servidores de Google o de Apple, y son datos de terceros. En su lugar va
 * el enlace a la pantalla de la asignación, que está a un toque y sí controla quién mira.
 *
 * El archivo lleva el rol, el horario, qué hay que llevar y ese enlace. El enlace de Google
 * lleva sólo el título, las fechas y la dirección: lo que se manda por una URL a un tercero
 * queda en su registro, así que ahí va lo mínimo.
 */

import { horaArgentina } from "./format";
import { instanteDeHoraLocal } from "./hora-local";

export type EventoParaAgendar = {
  assignmentId: string;
  institucion: string;
  tituloCobertura: string;
  rol: string;
  /** Horas de reloj argentinas. El inicio y el fin ya resueltos: el del rol si lo tiene, si no el de la cobertura. */
  empieza: Date;
  termina: Date;
  direccion: string | null;
  ciudad: string | null;
  /** `CoverageRole.equipmentRequired`. */
  queLlevar: string | null;
  /** Dirección absoluta de la pantalla de la asignación. Cadena vacía si no hay `appUrl` configurada. */
  enlaceAsignacion: string;
};

/**
 * El horario que aplica a una persona: el del rol si lo tiene, si no el del evento.
 *
 * **No confundir con `horarioDelRol` de `convocatoria-en-palabras.ts`.** Esa contesta otra
 * pregunta —«¿hay algo que valga la pena DECIR del horario de este rol?»— y devuelve texto, o
 * `null` cuando el rol tiene el mismo horario que el evento, porque el formulario precarga esas
 * horas y repetirlas en un aviso sería ruido. Esta contesta «¿a qué hora va esta persona?» y
 * siempre devuelve dos fechas, porque un calendario necesita un inicio y un fin aunque coincidan
 * con los del evento. Callar no es lo mismo que no tener.
 *
 * **Cada punta se resuelve por su lado, y no es un detalle.** Las dos columnas de
 * `CoverageRole` son nulas por separado: un rol puede tener cargado el inicio y no el fin.
 * Resolverlas juntas —«si el rol tiene horario, uso los dos»— dejaría el evento sin hora de
 * fin, y un calendario sin `DTEND` lo dibuja como un bloque de un día entero.
 *
 * Está acá, en un solo lugar y con sus propias pruebas, porque la regla estaba escrita tres
 * veces —la ruta del archivo, «Lo que viene» y la pantalla de la asignación— y alcanzaba con
 * que alguien «simplificara» una para que el calendario agendara un horario y la pantalla
 * mostrara otro, sin que ninguna prueba se diera cuenta.
 */
export function horarioQueAplica(
  role: { startsAt: Date | null; endsAt: Date | null },
  coverage: { startsAt: Date; endsAt: Date },
): { empieza: Date; termina: Date } {
  return {
    empieza: role.startsAt ?? coverage.startsAt,
    termina: role.endsAt ?? coverage.endsAt,
  };
}

/** Un instante de verdad → `AAAAMMDDTHHMMSSZ`, el formato de fecha del calendario. */
function fechaIcsDeInstante(instante: Date): string {
  return instante
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** Una hora de reloj del módulo → el mismo formato, pasando por el instante real. */
function fechaIcsDeHoraLocal(horaDeReloj: Date): string {
  return fechaIcsDeInstante(instanteDeHoraLocal(horaDeReloj));
}

/**
 * El escapado que pide el formato: barra, punto y coma, coma y salto de línea.
 *
 * La barra va primera, porque si no se escaparían las barras que agregan las demás.
 *
 * **Las cuatro llevan DOS barras en el código y no es decorativo.** `"\\;"` es la barra más el
 * punto y coma; `"\;"` —con una— es el punto y coma a secas, porque JavaScript descarta la barra
 * de una secuencia que no conoce y no avisa. La línea queda ahí, parece escapar y no escapa.
 * Es el error que tiene `lib/turnos/ics.ts` y el que tuvo este archivo: la prueba que lo cubría
 * se escribió con la misma barra de menos, así que afirmaba lo contrario de lo que verificaba.
 */
function escapar(texto: string): string {
  return texto
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Dirección y ciudad en una línea, sin repetir la ciudad si la dirección ya la nombra. */
function dondeEs(evento: EventoParaAgendar): string | null {
  const direccion = evento.direccion?.trim() || null;
  const ciudad = evento.ciudad?.trim() || null;
  if (!direccion) return ciudad;
  if (!ciudad) return direccion;
  return direccion.toLowerCase().includes(ciudad.toLowerCase())
    ? direccion
    : `${direccion}, ${ciudad}`;
}

/** El título tal como lo ve el voluntario en un calendario lleno de cosas. */
function tituloConInstitucion(evento: EventoParaAgendar): string {
  return `${evento.tituloCobertura} — ${evento.institucion}`;
}

/**
 * El archivo que se baja y se importa al calendario del teléfono.
 *
 * `ahora` es un instante de verdad (el momento de la descarga) y por eso **no** pasa por la
 * conversión: va directo a `DTSTAMP`.
 *
 * El `UID` sale de la asignación, así que bajar el archivo dos veces —desde «Lo que viene» y
 * desde la pantalla de la asignación— actualiza el mismo evento en lugar de duplicarlo.
 */
export function armarIcsDeCobertura(
  evento: EventoParaAgendar,
  ahora: Date,
): string {
  const lugar = dondeEs(evento);
  const descripcion = [
    `Tu rol: ${evento.rol}`,
    `Horario: de ${horaArgentina(evento.empieza)} a ${horaArgentina(evento.termina)}`,
    evento.queLlevar?.trim() ? `Qué llevar: ${evento.queLlevar.trim()}` : null,
    evento.enlaceAsignacion
      ? `Todos los detalles: ${evento.enlaceAsignacion}`
      : null,
  ]
    .filter((linea): linea is string => linea !== null)
    .join("\n");

  const lineas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FOTOFFICE//Coberturas//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:cobertura-${evento.assignmentId}@fotoffice.com`,
    "SEQUENCE:0",
    `DTSTAMP:${fechaIcsDeInstante(ahora)}`,
    `DTSTART:${fechaIcsDeHoraLocal(evento.empieza)}`,
    `DTEND:${fechaIcsDeHoraLocal(evento.termina)}`,
    `SUMMARY:${escapar(tituloConInstitucion(evento))}`,
    `DESCRIPTION:${escapar(descripcion)}`,
    ...(lugar ? [`LOCATION:${escapar(lugar)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lineas.join("\r\n") + "\r\n";
}

/**
 * El enlace que abre Google Calendar con el evento ya cargado, para quien usa el calendario de
 * Google y no quiere bajar un archivo.
 *
 * Sin `details` a propósito: ahí es donde iría lo que no le queremos mandar a Google.
 */
export function enlaceGoogleCalendar(evento: EventoParaAgendar): string {
  const parametros = new URLSearchParams({
    action: "TEMPLATE",
    text: tituloConInstitucion(evento),
    dates: `${fechaIcsDeHoraLocal(evento.empieza)}/${fechaIcsDeHoraLocal(evento.termina)}`,
  });
  const lugar = dondeEs(evento);
  if (lugar) parametros.set("location", lugar);
  return `https://calendar.google.com/calendar/render?${parametros.toString()}`;
}
