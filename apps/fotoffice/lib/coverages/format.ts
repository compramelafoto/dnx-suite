import { COVERAGES_TIME_ZONE } from "./constants";
import { partesDeHoraLocal } from "./hora-local";

/**
 * Cómo se escribe una fecha y una hora en este módulo: `26.09.2026, 14:30`.
 *
 * El formato no es decorativo. Una fecha leída al revés —26 de septiembre contra 9 de junio—
 * manda a un fotógrafo el día equivocado a una actividad que no se repite. Y una hora corrida
 * lo manda el día correcto a la hora equivocada, que es igual de grave.
 *
 * ── Dos familias de fechas, dos lecturas ──
 *
 * **Horarios cargados en un formulario** (`startsAt`, `endsAt`, `applicationsCloseAt`,
 * `expectedDeliveryAt`, `respondBy`): la columna guarda la hora de reloj argentina tal cual,
 * sin zona. Se muestran con `fechaArgentina`, `horaArgentina` y `fechaHoraArgentina`, que
 * **leen los números y no convierten nada**. La regla completa, con la evidencia de
 * producción que la sostiene, está en `./hora-local.ts`.
 *
 * **Instantes que estampó el sistema** (`createdAt`, `updatedAt`, `respondedAt`,
 * `confirmedAt`): los escribe Prisma con `new Date()` y son momentos de verdad, guardados en
 * UTC. Se muestran con `fechaDeInstante` y `fechaHoraDeInstante`, que sí convierten a la zona
 * de Argentina y no a la del servidor: Vercel corre en UTC, y una postulación de las 22 h
 * aparecería al día siguiente.
 *
 * Mezclar las dos corre la hora tres horas. Es lo que pasaba hasta este arreglo: los horarios
 * cargados se mostraban convertidos, como si fueran instantes, y una cobertura de las 17:30
 * aparecía en pantalla y en el correo a las 14:30.
 */

function dos(n: number): string {
  return n.toString().padStart(2, "0");
}

// ─────────────────────── Horarios cargados en un formulario ───────────────────────

export function fechaArgentina(date: Date): string {
  const p = partesDeHoraLocal(date);
  return `${dos(p.dia)}.${dos(p.mes)}.${p.anio}`;
}

export function horaArgentina(date: Date): string {
  const p = partesDeHoraLocal(date);
  return `${dos(p.hora)}:${dos(p.minuto)}`;
}

export function fechaHoraArgentina(date: Date): string {
  return `${fechaArgentina(date)}, ${horaArgentina(date)}`;
}

// ──────────────────── Instantes que estampó el sistema (UTC → AR) ────────────────────

const FECHA_DE_INSTANTE = new Intl.DateTimeFormat("es-AR", {
  timeZone: COVERAGES_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const HORA_DE_INSTANTE = new Intl.DateTimeFormat("es-AR", {
  timeZone: COVERAGES_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/**
 * La fecha corta para meter en medio de una frase: `9 dic`.
 *
 * Es el formato que quiere una oración («Te anotaste el 9 dic»), no una columna de tabla, que
 * es lo que da `fechaDeInstante`. Va acá y no en el módulo que la usa para que **todas** las
 * conversiones de instante a hora argentina pasen por el mismo lugar: la base de zonas del
 * sistema, no una constante. Si la Argentina volviera al horario de verano, este camino se
 * adapta solo.
 */
const FECHA_CORTA_DE_INSTANTE = new Intl.DateTimeFormat("es-AR", {
  timeZone: COVERAGES_TIME_ZONE,
  day: "numeric",
  month: "short",
});

export function fechaCortaDeInstante(date: Date): string {
  return FECHA_CORTA_DE_INSTANTE.format(date);
}

export function fechaDeInstante(date: Date): string {
  // `Intl` para es-AR devuelve "26/09/2026"; el diseño pide puntos.
  return FECHA_DE_INSTANTE.format(date).replace(/\//g, ".");
}

export function horaDeInstante(date: Date): string {
  // Algunos motores devuelven "24:00" para la medianoche con `hour12: false`.
  return HORA_DE_INSTANTE.format(date).replace(/^24:/, "00:");
}

export function fechaHoraDeInstante(date: Date): string {
  return `${fechaDeInstante(date)}, ${horaDeInstante(date)}`;
}
