/**
 * La cobertura, dicha como un evento de Google Calendar. Módulo PURO: no habla con Google ni
 * con la base, y no decide quién ve qué. Sólo convierte filas YA LEÍDAS en el cuerpo del evento.
 *
 * ── Qué lleva el evento y qué no ──
 *
 * Lleva lo que sirve para ir: título, horario, dirección, qué roles hay, quién va y en qué anda
 * cada uno, quién gestiona el evento, quién lo pidió, y el enlace a la cobertura en el sistema.
 *
 * **No lleva el briefing privado** (`CoverageCall.privateBriefing`): el teléfono de emergencia y
 * el contacto del día son para quien va. Un calendario de Google se comparte con un clic y queda
 * en los teléfonos de quien lo acepte, así que ese texto no entra — ni como dato de entrada de
 * este módulo, que es la forma de que no se cuele por descuido más adelante.
 *
 * ── La trampa de la hora ──
 *
 * `Coverage.startsAt` y `endsAt` son hora de reloj argentina sin zona (ver `./hora-local.ts`).
 * Google acepta un `dateTime` SIN desfasaje siempre que venga con `timeZone`, y es por ahí que
 * hay que pasar: con `toISOString()` —como sí corresponde en la Agenda, donde las citas guardan
 * instantes— un evento de las 08:30 caería en el calendario a las 05:30.
 *
 * ── La descripción se reescribe en cada pasada ──
 *
 * No es una foto del momento en que se creó el evento: el cron la vuelve a armar, así que cuando
 * alguien acepta o confirma, el renglón de esa persona cambia solo. Por eso el texto se arma
 * entero acá y se compara con el que está en Google antes de escribir (ver el reconciliador).
 */
import type { CuerpoEventoGoogle } from "@/lib/agenda/sync-decisiones";
import { COVERAGES_TIME_ZONE } from "./constants";
import { escribirHoraLocal } from "./hora-local";
import { coverageStatusLabel } from "./states";

/** La marca que deja reconocer, en el calendario, los eventos que puso este módulo. */
export const CLAVE_TIPO_EVENTO = "foKind";
export const VALOR_EVENTO_COBERTURA = "cobertura";
/** Se lee «Falta equipo · Apertura Gondolazo» en la vista de mes, sin abrir el evento. */
export const PREFIJO_FALTA_EQUIPO = "Falta equipo · ";

/** Una persona asignada a un rol, con el estado de su asignación (`./states.ts`). */
export type PersonaDeRol = { nombre: string; estado: string };

export type RolParaCalendario = {
  nombre: string;
  vacantes: number;
  /** El horario propio del rol, ya resuelto por `horarioDelRol`, o null si es el del evento. */
  horario: string | null;
  personas: PersonaDeRol[];
};

export type CoberturaParaCalendario = {
  id: string;
  titulo: string;
  /** Un `CoverageStatus` (`./states.ts`). */
  estado: string;
  /** Hora de reloj argentina, como la guarda la base. */
  inicio: Date;
  fin: Date;
  direccion: string | null;
  ciudad: string | null;
  /** Quién pidió la cobertura (`CoverageRequest.orgName`). */
  organizacion: string | null;
  /** Quien gestiona el evento, ya nombrado por `nombreDeCoordinador`. */
  gestor: string | null;
  roles: RolParaCalendario[];
  /** El enlace a la ficha, o null si no hay `appUrl()` configurada. */
  url: string | null;
};

/**
 * En qué anda cada persona, en palabras que no suponen el género de nadie.
 *
 * «Invitada, sin responder» obligaría a saber si quien lee tiene delante a una mujer o a un
 * varón, y acá sólo se tiene un nombre: se dice lo que pasó, no cómo es la persona.
 */
const EN_QUE_ANDA: Record<string, string> = {
  PROPUESTA: "sin invitar todavía",
  INVITADA: "sin responder",
  ACEPTADA: "dijo que sí",
  CONFIRMADA: "confirmó",
  CUMPLIDA: "cumplió",
};

/** Los estados que ocupan un lugar en el rol. Quien rechazó, canceló o fue reemplazado, no. */
const ESTADOS_QUE_VAN = Object.keys(EN_QUE_ANDA);

/** Los que ya dijeron que sí: son los que cuentan como lugar cubierto. */
const ESTADOS_QUE_ACEPTARON = ["ACEPTADA", "CONFIRMADA", "CUMPLIDA"];

/** Estados en los que la cobertura ya pasó: no tiene sentido avisar que le falta equipo. */
const ESTADOS_YA_PASO = ["REALIZADA", "ENTREGADA", "CERRADA"];

/**
 * Id determinístico del evento, para que dos pasadas a la vez no creen dos eventos: el segundo
 * `insert` da 409 y quien lo ejecuta pasa a `patch`.
 *
 * Google admite ids de 5 a 1024 caracteres con las letras a–v y los dígitos, y un `cuid` trae w,
 * x, y o z: por eso se codifica en hexadecimal, igual que `idEventoCita` en la Agenda.
 */
export function idEventoDeCobertura(coverageId: string): string {
  let hex = "";
  for (const b of new TextEncoder().encode(coverageId)) hex += b.toString(16).padStart(2, "0");
  return `focobertura${hex}`;
}

function personasQueVan(rol: RolParaCalendario): PersonaDeRol[] {
  return rol.personas.filter((p) => ESTADOS_QUE_VAN.includes(p.estado));
}

function cuantosAceptaron(rol: RolParaCalendario): number {
  return rol.personas.filter((p) => ESTADOS_QUE_ACEPTARON.includes(p.estado)).length;
}

/**
 * Si a la cobertura todavía le falta gente que haya dicho que sí.
 *
 * Mira las aceptadas y no las invitadas, igual que `equipoConfirmado` en `./cupos.ts`: haber
 * invitado a todo el mundo y que nadie haya contestado no es tener equipo. Una cobertura sin
 * roles no cuenta como completa.
 */
export function faltaEquipo(c: CoberturaParaCalendario): boolean {
  if (c.roles.length === 0) return true;
  return c.roles.some((r) => cuantosAceptaron(r) < r.vacantes);
}

export function tituloDeCobertura(c: CoberturaParaCalendario): string {
  const avisar = !ESTADOS_YA_PASO.includes(c.estado) && faltaEquipo(c);
  return avisar ? `${PREFIJO_FALTA_EQUIPO}${c.titulo}` : c.titulo;
}

function renglonDeRol(rol: RolParaCalendario): string {
  const cubiertos = cuantosAceptaron(rol);
  const entre = rol.horario
    ? `${cubiertos} de ${rol.vacantes}, ${rol.horario}`
    : `${cubiertos} de ${rol.vacantes}`;
  const van = personasQueVan(rol);
  const quienes = van.length
    ? van.map((p) => `${p.nombre}: ${EN_QUE_ANDA[p.estado]}`).join(" · ")
    : "falta cubrir";
  return `• ${rol.nombre} (${entre}) — ${quienes}`;
}

export function descripcionDeCobertura(c: CoberturaParaCalendario): string {
  const vacantes = c.roles.reduce((suma, r) => suma + r.vacantes, 0);
  const cubiertos = c.roles.reduce((suma, r) => suma + cuantosAceptaron(r), 0);

  const bloques: string[] = [
    `${coverageStatusLabel(c.estado)} · ${cubiertos} de ${vacantes} lugares cubiertos`,
  ];

  bloques.push(
    c.roles.length
      ? ["Equipo:", ...c.roles.map(renglonDeRol)].join("\n")
      : "Todavía no se armaron los roles de esta cobertura.",
  );

  const quienes: string[] = [];
  if (c.gestor) quienes.push(`Gestiona el evento: ${c.gestor}`);
  if (c.organizacion) quienes.push(`Pidió: ${c.organizacion}`);
  if (quienes.length) bloques.push(quienes.join("\n"));

  if (c.url) bloques.push(`Ver en FOTOFFICE: ${c.url}`);

  return bloques.join("\n\n");
}

/** La hora de reloj guardada → el `dateTime` de Google, que la lee en el huso que se le indica. */
function momento(d: Date): { dateTime: string; timeZone: string } {
  return { dateTime: `${escribirHoraLocal(d)}:00`, timeZone: COVERAGES_TIME_ZONE };
}

function lugar(c: CoberturaParaCalendario): string {
  return [c.direccion?.trim(), c.ciudad?.trim()].filter(Boolean).join(", ");
}

/**
 * El cuerpo del evento.
 *
 * `location` y `description` van siempre, aunque estén vacíos: en un `patch` omitir un campo es
 * «no lo toques», así que una dirección borrada en el sistema tiene que viajar como `""` para
 * que también se borre en el calendario.
 */
export function cuerpoDeCobertura(c: CoberturaParaCalendario): CuerpoEventoGoogle {
  return {
    summary: tituloDeCobertura(c),
    status: "confirmed",
    location: lugar(c),
    description: descripcionDeCobertura(c),
    start: momento(c.inicio),
    end: momento(c.fin),
    extendedProperties: {
      private: { [CLAVE_TIPO_EVENTO]: VALOR_EVENTO_COBERTURA, foCoberturaId: c.id },
    },
  };
}

export type DecisionDeCobertura =
  | { accion: "upsert"; eventId: string; cuerpo: CuerpoEventoGoogle }
  | { accion: "delete"; eventId: string };

/**
 * Qué hacer con el evento de esta cobertura.
 *
 * Se borra la cancelada y la que tiene el horario al revés (un `endsAt` anterior al `startsAt`
 * haría que Google rechace el evento con un 400 en cada pasada, para siempre). Las que ya
 * pasaron se dejan: el calendario de la institución es también el registro de lo que se hizo.
 */
export function decideCobertura(c: CoberturaParaCalendario): DecisionDeCobertura {
  const eventId = idEventoDeCobertura(c.id);
  if (c.estado === "CANCELADA") return { accion: "delete", eventId };
  if (c.fin.getTime() <= c.inicio.getTime()) return { accion: "delete", eventId };
  return { accion: "upsert", eventId, cuerpo: cuerpoDeCobertura(c) };
}
