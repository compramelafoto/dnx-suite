import { diaYMinuto, minutosDesdeElDia } from "./fechas";

/**
 * La llegada de cada persona a FOTOFFICE. Módulo PURO.
 *
 * Tres horas, de la más temprana a la más tardía:
 * - Windows: cuándo entró a la computadora. La manda el acceso directo del arranque de Windows
 *   (ver `INSTRUCCION_ACCESO_DIRECTO`), así que la da el reloj de la computadora.
 * - Página: cuándo el navegador abrió FOTOFFICE desde ese acceso directo (reloj del servidor).
 * - Panel: la primera vez del día que entró al panel ya con su usuario (reloj del servidor).
 * La hora de inicio de sesión sale de la sesión que se crea al entrar con usuario y contraseña.
 *
 * El acceso directo abre `/api/equipo/encendido?w=<milisegundos>`. Esa ruta no sabe quién es
 * (puede que todavía no haya sesión), así que guarda las dos horas en una cookie y la primera
 * entrada al panel las anota a nombre de quien entró.
 */

export const COOKIE_ENCENDIDO = "fo_equipo_encendido";

/** La cookie dura lo que una jornada larga: después ya no dice nada del día. */
export const DURACION_COOKIE_SEGUNDOS = 16 * 60 * 60;

/** Margen para relojes corridos entre la computadora y el servidor. */
const MARGEN_RELOJ_MS = 10 * 60 * 1000;
const VENTANA_MS = DURACION_COOKIE_SEGUNDOS * 1000;

export type MarcaDeEncendido = { windowsAt: Date; paginaAt: Date };

/**
 * El valor de la cookie a partir de lo que manda el acceso directo. Null si la hora de Windows
 * no es creíble: futura, de hace más de una jornada o mal escrita.
 */
export function valorDeCookie(w: string | null, ahora: Date): string | null {
  if (!w || !/^\d{12,14}$/.test(w)) return null;
  const windows = Number(w);
  const t = ahora.getTime();
  if (windows > t + MARGEN_RELOJ_MS || windows < t - VENTANA_MS) return null;
  return `${windows}.${t}`;
}

/**
 * Lee la cookie. Sólo vale si las dos horas son de hoy (hora argentina) y tienen sentido:
 * Windows antes que la página, y la página antes de ahora.
 */
export function leerMarcaDeEncendido(valor: string | undefined, ahora: Date): MarcaDeEncendido | null {
  if (!valor) return null;
  const m = /^(\d{12,14})\.(\d{12,14})$/.exec(valor);
  if (!m) return null;
  const windows = Number(m[1]);
  const pagina = Number(m[2]);
  const t = ahora.getTime();
  if (pagina > t + MARGEN_RELOJ_MS || pagina < t - VENTANA_MS) return null;
  if (windows > pagina + MARGEN_RELOJ_MS || windows < pagina - VENTANA_MS) return null;
  const hoy = diaYMinuto(ahora).fecha;
  if (diaYMinuto(new Date(pagina)).fecha !== hoy || diaYMinuto(new Date(windows)).fecha !== hoy) return null;
  return { windowsAt: new Date(windows), paginaAt: new Date(pagina) };
}

/** Las horas de llegada de un día, en minutos desde la medianoche argentina. */
export type Llegada = {
  windowsMin: number | null;
  paginaMin: number | null;
  sesionMin: number | null;
  panelMin: number | null;
};

export const LLEGADA_VACIA: Llegada = { windowsMin: null, paginaMin: null, sesionMin: null, panelMin: null };

/** Arma la llegada de un día a partir de los instantes guardados. */
export function llegadaDelDia(
  fecha: string,
  p: { windowsAt?: Date | null; paginaAt?: Date | null; sesionAt?: Date | null; panelAt?: Date | null },
): Llegada {
  const min = (d: Date | null | undefined) => (d ? minutosDesdeElDia(fecha, d) : null);
  return { windowsMin: min(p.windowsAt), paginaMin: min(p.paginaAt), sesionMin: min(p.sesionAt), panelMin: min(p.panelAt) };
}

/** La hora más temprana en que se sabe que estaba frente a la computadora. */
export function primeraSenal(l: Llegada): number | null {
  const horas = [l.windowsMin, l.paginaMin, l.sesionMin, l.panelMin].filter((v): v is number => v !== null);
  return horas.length === 0 ? null : Math.min(...horas);
}

/** Minutos después de la hora de entrada del horario fijo (0 si llegó a horario o antes). */
export function demoraFrenteAlHorario(l: Llegada, inicioMin: number | null): number | null {
  const primera = primeraSenal(l);
  if (primera === null || inicioMin === null) return null;
  return Math.max(0, primera - inicioMin);
}

/**
 * Lo que se pega como "ubicación" de un acceso directo nuevo en la carpeta de inicio de Windows
 * (`shell:startup`). Abre FOTOFFICE con la hora de la computadora, sin mostrar ninguna ventana negra.
 */
export function instruccionAccesoDirecto(origen: string): string {
  const base = origen.replace(/\/+$/, "");
  return `powershell -NoProfile -WindowStyle Hidden -Command "Start-Process ('${base}/api/equipo/encendido?w=' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"`;
}
