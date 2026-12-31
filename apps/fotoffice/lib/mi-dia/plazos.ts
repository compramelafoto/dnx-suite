/**
 * Cuándo vence cada tarea de «Mi día» según su ancla. Módulo PURO.
 * Todas las fechas son "AAAA-MM-DD" en hora argentina.
 */
import { diaDeSemana, diaYMinuto, esFechaValida, sumarDias } from "../equipo/fechas";

/**
 * CITA cuenta desde la cita agendada del trabajo (la primera no anulada): sirve cuando el trabajo
 * tiene su propia fecha, como la sesión previa de un XV, cuyo pedido lleva la fecha de la fiesta.
 * Sin cita todavía, la tarea espera.
 */
export type Ancla = "ETAPA" | "EVENTO" | "AL_CREAR" | "HECHO" | "SI_NO_HECHO" | "ANUAL" | "CITA";

/** Con cuántos días de anticipación aparece una tarea anual. */
const DIAS_DE_AVISO_ANUAL = 7;

export function fechaAnclada(
  m: { ancla: Ancla; days: number },
  c: { eventDate: string | null; creadoEn: string; hechoEn: string | null; hoy: string; citaEn?: string | null },
): { fecha: string; anio?: number } | null {
  switch (m.ancla) {
    case "ETAPA":
      return null; // las sigue creando `crearTareasDeEtapa`
    case "EVENTO":
      return c.eventDate ? { fecha: sumarDias(c.eventDate, m.days) } : null;
    case "AL_CREAR":
      return { fecha: sumarDias(c.creadoEn, m.days) };
    case "HECHO":
      return c.hechoEn ? { fecha: sumarDias(c.hechoEn, m.days) } : null;
    case "SI_NO_HECHO": {
      if (!c.eventDate || c.hechoEn !== null) return null;
      const fecha = sumarDias(c.eventDate, m.days);
      return c.hoy >= fecha ? { fecha } : null;
    }
    case "ANUAL":
      return c.eventDate ? aniversarioProximo(c.eventDate, c.hoy) : null;
    case "CITA":
      return c.citaEn ? { fecha: sumarDias(c.citaEn, m.days) } : null;
  }
}

/** El aniversario que cae entre hoy y el fin del aviso, nunca en el año del evento. */
function aniversarioProximo(eventDate: string, hoy: string): { fecha: string; anio: number } | null {
  const mesDia = eventDate.slice(5);
  const limite = sumarDias(hoy, DIAS_DE_AVISO_ANUAL);
  const anioDeHoy = Number(hoy.slice(0, 4));
  // El año siguiente hace falta cuando la semana de aviso cruza el fin de año.
  for (const anio of [anioDeHoy, anioDeHoy + 1]) {
    if (anio <= Number(eventDate.slice(0, 4))) continue;
    const exacta = `${anio}-${mesDia}`;
    const fecha = esFechaValida(exacta) ? exacta : `${anio}-02-28`; // sólo falla el 29/02
    if (fecha >= hoy && fecha <= limite) return { fecha, anio };
  }
  return null;
}

/** La clave que impide crear dos veces la misma tarea. */
export function origenKey(p: {
  templateId: string;
  journeyId: string;
  claveCompartida: string | null;
  pedidoId: string | null;
  anio?: number;
}): string {
  const clave = p.claveCompartida
    ? `clave:${p.pedidoId ?? p.journeyId}:${p.claveCompartida}`
    : `tpl:${p.templateId}:${p.journeyId}`;
  return p.anio === undefined ? clave : `${clave}:${p.anio}`;
}

/** A los recorridos anteriores al encendido no se les crean tareas ya vencidas. */
export function debeCrearse(p: { fecha: string; hoy: string; recorridoCreadoEn: string; encendidoDesde: string }): boolean {
  return p.recorridoCreadoEn < p.encendidoDesde ? p.fecha >= p.hoy : true;
}

/** La ocurrencia de hoy de una tarea fija semanal, si ya es la hora. */
export function ocurrenciaSemanal(
  t: { diaSemana: number; horaMin: number; desde: string },
  ahora: Date,
): { fecha: string; origenKey: (id: string) => string } | null {
  const { fecha, minuto } = diaYMinuto(ahora);
  if (diaDeSemana(fecha) !== t.diaSemana || fecha < t.desde || minuto < t.horaMin) return null;
  return { fecha, origenKey: (id) => `fija:${id}:${fecha}` };
}
