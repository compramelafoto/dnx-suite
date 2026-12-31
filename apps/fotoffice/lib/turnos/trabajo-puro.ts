/**
 * El enlace de Turnos de un trabajo (la sesión previa de un XV, por ejemplo). Módulo PURO.
 *
 * - **Token** = `<proyectoId>.<HMAC-SHA256 en base64url>`, firmado con la clave de los enlaces y un
 *   propósito propio (`fotoffice-turno-trabajo:v1:`): no se adivina ni sirve para otra cosa, y el
 *   servidor lo rearma cuando la ficha lo pide, sin guardarlo.
 * - **Tope de fecha**: el último día en que puede caer la cita para que todas las tareas que cuentan
 *   desde ella («CITA», de su circuito) entren antes del evento. Con una tarea a E+12 y la fiesta el
 *   20/03, la sesión puede ser hasta el 07/03 (la tarea vence el 19). Las tareas de días negativos no
 *   corren el tope: igual la cita tiene que ser antes del día del evento.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { localMoment, type Interval } from "@/lib/bookings/time";
import { sumarDias } from "@/lib/equipo/fechas";
import { ZONA_TURNOS } from "./constantes";

const PROPOSITO = "fotoffice-turno-trabajo:v1:";
const FORMA_ID = /^[A-Za-z0-9_-]{1,64}$/;

function firma(proyectoId: string, clave: string): string {
  return createHmac("sha256", clave).update(`${PROPOSITO}${proyectoId}`).digest("base64url");
}

export function tokenDelTrabajo(proyectoId: string, clave: string): string {
  return `${proyectoId}.${firma(proyectoId, clave)}`;
}

/** El trabajo del token, o null si no tiene forma o la firma no coincide. */
export function proyectoDelToken(token: unknown, clave: string): string | null {
  if (typeof token !== "string" || token.length > 140) return null;
  const punto = token.lastIndexOf(".");
  if (punto <= 0) return null;
  const id = token.slice(0, punto);
  const recibida = Buffer.from(token.slice(punto + 1));
  if (!FORMA_ID.test(id)) return null;
  const esperada = Buffer.from(firma(id, clave));
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return null;
  return id;
}

/** Último día ("AAAA-MM-DD") para la cita, o null si el trabajo no tiene fecha de evento (sin tope). */
export function ultimoDiaParaLaCita(eventDate: string | null, diasDeLasTareas: readonly number[]): string | null {
  if (!eventDate) return null;
  const mayor = Math.max(0, ...diasDeLasTareas);
  return sumarDias(eventDate, -(mayor + 1));
}

/** ¿El comienzo cae, en hora argentina, hasta el último día permitido? */
export function entraEnElTope(inicio: Date, tope: string | null): boolean {
  return tope === null || localMoment(inicio, ZONA_TURNOS).ymd <= tope;
}

const FORMATO_TOPE = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

/** "sábado 7 de marzo" */
export function textoDelTope(tope: string): string {
  return FORMATO_TOPE.format(new Date(`${tope}T12:00:00.000Z`));
}

export function horariosHastaElTope(horarios: Interval[], tope: string | null): Interval[] {
  return tope === null ? horarios : horarios.filter((h) => entraEnElTope(h.startAt, tope));
}
