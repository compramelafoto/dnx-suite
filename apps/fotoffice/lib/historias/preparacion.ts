/**
 * Reglas puras de la preparación diaria de historias (las usa `preparar.ts`).
 * Sin base, sin red y sin reloj propio: todo depende de lo que se pasa.
 */
import type { RespuestaGuardada } from "@/lib/cuestionarios/tipos";
import type { Aspecto } from "./collages/plantillas";
import { dedicatoriasEntre, nacimientoValido, tituloCumple, tituloDedicatoria, type GaleriaFestejo } from "./dedicatorias";
import { esFiesta } from "./fechas";
import { HORIZONTE_DIAS, SEPARACION_DIAS, instanteART, type AjustesHistorias, type Cuenta } from "./plan";
import { etiquetasDeHistoria, TRAMOS_RESERVADOS } from "./proveedores";
import { nombreDelEvento, nombresDePila, type TipoEvento } from "./tipo-evento";

const DIA_MS = 24 * 60 * 60 * 1000;
const ART_MS = 3 * 60 * 60 * 1000;

/** Una historia que debía salir hace más de esto (interruptor apagado, cron caído) no sale tarde: se reprograma. */
export const HORAS_ATRASO_MAX = 12;
/** Se dibujan las historias que salen en las próximas 48 h (y las atrasadas de menos de 12 h). */
export const HORAS_VENTANA_DIBUJO = 48;

function fechaART(d: Date): string {
  return new Date(d.getTime() - ART_MS).toISOString().slice(0, 10);
}

function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DIA_MS);
}

function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);
}

/** Entero estable (FNV-1a de 32 bits) a partir de un texto: la semilla de cada historia. */
export function semillaDe(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function aspectoDe(m: { ancho: number; alto: number }): Aspecto {
  return m.alto > m.ancho ? "VERTICAL" : "HORIZONTAL";
}

/**
 * `n` elementos repartidos a lo largo de `xs`, en orden, uno por tramo. La semilla corre el punto
 * dentro de cada tramo: cada historia de la misma galería mira fotos distintas.
 */
export function muestraDeFotos<T>(xs: readonly T[], n: number, semilla: number): T[] {
  if (n <= 0) return [];
  if (n >= xs.length) return [...xs];
  // Multiplicativo de Knuth: semillas seguidas (ordinal 1, 2, 3) dan fases bien distintas.
  const fase = (Math.imul(semilla >>> 0, 2654435761) >>> 0) / 2 ** 32;
  const paso = xs.length / n;
  const salida: T[] = [];
  for (let i = 0; i < n; i++) salida.push(xs[Math.min(xs.length - 1, Math.floor((i + fase) * paso))]!);
  return salida;
}

// ---------------------------------------------------------------------------
// Etiquetas y protagonistas
// ---------------------------------------------------------------------------

/** «@Jazmin.P » → «jazmin.p». null si no tiene forma de cuenta de Instagram. */
export function normalizarHandle(texto: string | null | undefined): string | null {
  const h = (texto ?? "").trim().replace(/^@+/, "").replace(/\.+$/, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : null;
}

/**
 * Etiquetas de una historia: la otra cuenta DNX, los protagonistas y los proveedores, en ese orden,
 * sin la cuenta que publica, sin repetidos (sin importar mayúsculas ni @) y hasta 20.
 * Para una dedicatoria (siempre en FOTOGRAFIA) se pasa `proveedores = []`: queda @dnxestudio + protagonistas.
 */
export function etiquetasParaHistoria(
  cuenta: Cuenta,
  protagonistas: readonly string[],
  proveedores: readonly { instagram: string | null }[],
): string[] {
  return etiquetasDeHistoria(cuenta, [
    ...protagonistas.map((p) => ({ instagram: normalizarHandle(p) })),
    ...proveedores.map((p) => ({ instagram: normalizarHandle(p.instagram) })),
  ]);
}

/** Preguntas del cuestionario que traen la cuenta de la quinceañera o de los novios. */
export const PREGUNTAS_PROTAGONISTAS = ["instagram", "novia_instagram", "novio_instagram"] as const;

const URL_INSTAGRAM = /instagram\.com\/([^/?#\s]*)/i;

/**
 * Cuenta de Instagram de una pregunta que pide justamente eso (`instagram`, `novia_instagram`,
 * `novio_instagram`): ahí una palabra suelta («sofi.gomez») sí es la cuenta. También acepta
 * «@cuenta» y «instagram.com/cuenta». Rechaza lo que tenga espacios o no parezca una cuenta
 * («no tiene», «-»). Para el texto libre de los proveedores sigue `extraerInstagram`, más estricta.
 */
export function handleDeCampo(texto: string | null | undefined): string | null {
  const valor = (texto ?? "").trim();
  if (!valor) return null;
  const url = URL_INSTAGRAM.exec(valor);
  if (url) {
    const tramo = url[1]!.toLowerCase();
    return TRAMOS_RESERVADOS.has(tramo) ? null : normalizarHandle(tramo);
  }
  return normalizarHandle(valor);
}

/** Cuentas de los protagonistas según el cuestionario (ver `handleDeCampo`). */
export function protagonistasDesdeRespuestas(respuestas: readonly RespuestaGuardada[]): string[] {
  const salida: string[] = [];
  for (const id of PREGUNTAS_PROTAGONISTAS) {
    const r = respuestas.find((x) => x.preguntaId === id);
    const h = r ? handleDeCampo(r.valor) : null;
    if (h && !salida.includes(h)) salida.push(h);
  }
  return salida;
}

/** Fecha de nacimiento de la quinceañera del cuestionario (pregunta `fecha_nacimiento`), o null. */
export function nacimientoDesdeRespuestas(respuestas: readonly RespuestaGuardada[]): string | null {
  const valor = respuestas.find((r) => r.preguntaId === "fecha_nacimiento")?.valor.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const d = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor ? valor : null;
}

const valorDe = (respuestas: readonly RespuestaGuardada[], id: string) =>
  respuestas.find((r) => r.preguntaId === id)?.valor.replace(/\s+/g, " ").trim() ?? "";

/** Primer nombre de pila, con mayúscula inicial: «sofía belén» → «Sofía». Nunca apellidos. */
export function primerNombre(texto: string): string | null {
  const palabra = texto.trim().split(/[\s/,;(]+/)[0]?.replace(/[^\p{L}'-]/gu, "") ?? "";
  if (palabra.length < 2) return null;
  return palabra.charAt(0).toLocaleUpperCase("es") + palabra.slice(1).toLocaleLowerCase("es");
}

/**
 * Nombre para las historias según el cuestionario: «XV Sofi» (el apodo o, si no, el nombre) o
 * «Boda de Natali y David» (los dos nombres de pila). Sólo nombres, nunca apellidos. Null si
 * falta algo.
 */
export function nombreHistoriaDesdeRespuestas(respuestas: readonly RespuestaGuardada[], tipo: TipoEvento): string | null {
  if (tipo === "XV") {
    const nombre = primerNombre(valorDe(respuestas, "apodo")) ?? primerNombre(valorDe(respuestas, "nombre"));
    return nombre ? `XV ${nombre}` : null;
  }
  if (tipo === "BODA") {
    const novia = primerNombre(valorDe(respuestas, "novia_nombre"));
    const novio = primerNombre(valorDe(respuestas, "novio_nombre"));
    return novia && novio ? `Boda de ${novia} y ${novio}` : null;
  }
  return null;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** La primera fecha que aparezca en un texto libre («Sábado 12/10/2025, 21 h, salón…», «12 de octubre de 2025»). */
export function fechaEnTexto(texto: string): string | null {
  const armar = (a: number, m: number, d: number) => {
    const anio = a < 100 ? 2000 + a : a; // «18/10/25» o «18/10/0025» → 2025
    if (anio < 2000 || anio > 2100) return null;
    const iso = `${anio}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const f = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(f.getTime()) && f.toISOString().slice(0, 10) === iso ? iso : null;
  };
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(texto);
  if (iso) return armar(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const num = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(texto);
  if (num) return armar(Number(num[3]), Number(num[2]), Number(num[1]));
  const larga = new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${MESES.join("|")}|setiembre)\\s+(?:de(?:l)?\\s+)?(\\d{4})\\b`, "i").exec(texto);
  if (larga) {
    const mes = larga[2]!.toLowerCase() === "setiembre" ? 9 : MESES.indexOf(larga[2]!.toLowerCase()) + 1;
    return armar(Number(larga[3]), mes, Number(larga[1]));
  }
  return null;
}

/**
 * Fecha de la fiesta según el cuestionario: XV, la pregunta `fecha_fiesta`; bodas, la primera
 * fecha que se encuentre en «fiesta», «ceremonia» o «civil» (son texto libre). Null si no hay.
 */
export function fechaFiestaDesdeRespuestas(respuestas: readonly RespuestaGuardada[], tipo: TipoEvento): string | null {
  if (tipo === "XV") return fechaEnTexto(valorDe(respuestas, "fecha_fiesta"));
  if (tipo === "BODA") {
    for (const id of ["fiesta", "ceremonia", "civil"]) {
      const f = fechaEnTexto(valorDe(respuestas, id));
      if (f) return f;
    }
  }
  return null;
}

/**
 * Protagonistas a guardar desde el cuestionario: sólo si la galería todavía no tiene ninguno. Si
 * ya hay (cargados o editados a mano, aunque sea para sacar alguno), no se toca nada.
 * Devuelve null cuando no hay que cambiar.
 */
export function protagonistasACompletar(actuales: readonly string[], delCuestionario: readonly string[]): string[] | null {
  if (actuales.length > 0) return null;
  const lista = [...new Set(delCuestionario.map((h) => normalizarHandle(h)).filter((h): h is string => !!h))];
  return lista.length > 0 ? lista : null;
}

/** Palabra del tipo al principio de un nombre cargado a mano («XV », «Boda de », «Cumple »…). */
const TIPO_AL_PRINCIPIO =
  /^\s*(?:xv|quince|boda|casamiento|civil|cumple(?:años|anos)?|sesi[oó]n|book|bautismo|bautizo|comuni[oó]n)(?:\s+(?:de|del))?\s+/i;

/**
 * Nombre de la dedicatoria («Felices 16, Mora»). Si la galería tiene `nombreHistoria` cargado a
 * mano, los nombres de pila salen de ahí (nunca del nombre de la galería, que puede ser otro: «XV
 * Kalber» con nombre a mano «XV Mora» → «Mora»). Si en ese nombre no se reconocen nombres de pila,
 * se le quita la palabra del tipo y queda el resto, tal como lo escribieron.
 */
export function nombreParaDedicatoria(nombreHistoria: string | null | undefined, nombreGaleria: string, tipo: TipoEvento): string | null {
  const manual = (nombreHistoria ?? "").replace(/\s+/g, " ").trim();
  if (!manual) return nombresDePila(nombreGaleria, tipo);
  const pila = nombresDePila(manual, tipo);
  if (pila) return pila;
  return manual.replace(TIPO_AL_PRINCIPIO, "").trim() || null;
}

/** Texto de la pieza: el nombre cargado a mano o el nombre del evento. Sin ninguno, null (nunca una frase). */
export function nombreParaPieza(nombreHistoria: string | null | undefined, nombreGaleria: string, tipo: TipoEvento): string | null {
  const manual = (nombreHistoria ?? "").trim();
  return manual || nombreDelEvento(nombreGaleria, tipo);
}

// ---------------------------------------------------------------------------
// Atrasadas
// ---------------------------------------------------------------------------

const PENDIENTES = new Set(["PREPARANDO", "PROGRAMADA"]);

/**
 * Historias pendientes que debían salir hace más de 12 h. Las del evento se reprograman; las
 * dedicatorias se sacan (un «Felices 16» días después no tiene sentido).
 */
export function clasificarAtrasadas(
  historias: readonly { id: string; motivo: string; estado: string; scheduleAt: Date }[],
  ahora: Date,
): { reprogramar: string[]; cancelar: string[] } {
  const corte = ahora.getTime() - HORAS_ATRASO_MAX * 3600_000;
  const reprogramar: string[] = [];
  const cancelar: string[] = [];
  for (const h of historias) {
    if (!PENDIENTES.has(h.estado) || h.scheduleAt.getTime() >= corte) continue;
    (h.motivo === "EVENTO" ? reprogramar : cancelar).push(h.id);
  }
  return { reprogramar, cancelar };
}

/**
 * Nuevo horario para cada atrasada, en orden: el primer lugar de los próximos 7 días posterior a
 * `ahora` en el que su cuenta no tenga otra historia a esa hora, no haya llegado al cupo del día y
 * quede a 2 días o más de todas las demás historias del evento de su galería (las que siguen en
 * pie y las que se acaban de reprogramar). `ocupadas` = las que siguen en pie (no SACADA ni
 * FALLIDA, sin las atrasadas), dedicatorias incluidas: ocupan lugar y cupo, pero no cuentan para
 * la separación (`motivo` distinto de EVENTO). La que no encuentra lugar no aparece (se intenta al
 * otro día).
 */
export function reprogramarAtrasadas(input: {
  ahora: Date;
  ajustes: AjustesHistorias;
  atrasadas: readonly { id: string; galeriaId: string; cuenta: Cuenta }[];
  ocupadas: readonly { cuenta: Cuenta; galeriaId: string; scheduleAt: Date; motivo?: string }[];
}): { id: string; scheduleAt: Date }[] {
  const { ahora, ajustes } = input;
  const limite = ahora.getTime() + HORIZONTE_DIAS * DIA_MS;
  const horarios = [...ajustes.horarios].sort();
  const lugares: { instante: Date; dia: string }[] = [];
  const hoy = fechaART(ahora);
  for (let d = 0; d <= HORIZONTE_DIAS + 1; d++) {
    const dia = sumarDias(hoy, d);
    for (const hhmm of horarios) {
      const instante = instanteART(dia, hhmm);
      if (instante.getTime() > ahora.getTime() && instante.getTime() <= limite) lugares.push({ instante, dia });
    }
  }

  const enHora = new Set<string>();
  const porDia = new Map<string, number>();
  const diasDelEvento = new Map<string, string[]>(); // galería → días con historias del evento
  const ocupar = (cuenta: Cuenta, galeriaId: string, instante: Date, motivo: string) => {
    const dia = fechaART(instante);
    enHora.add(`${cuenta}|${instante.getTime()}`);
    porDia.set(`${cuenta}|${dia}`, (porDia.get(`${cuenta}|${dia}`) ?? 0) + 1);
    if (motivo === "EVENTO") diasDelEvento.set(galeriaId, [...(diasDelEvento.get(galeriaId) ?? []), dia]);
  };
  for (const o of input.ocupadas) ocupar(o.cuenta, o.galeriaId, o.scheduleAt, o.motivo ?? "EVENTO");

  const separada = (galeriaId: string, dia: string) =>
    (diasDelEvento.get(galeriaId) ?? []).every((otro) => Math.abs(diasEntre(otro, dia)) >= SEPARACION_DIAS);

  const salida: { id: string; scheduleAt: Date }[] = [];
  for (const a of input.atrasadas) {
    const lugar = lugares.find(
      (l) =>
        !enHora.has(`${a.cuenta}|${l.instante.getTime()}`) &&
        (porDia.get(`${a.cuenta}|${l.dia}`) ?? 0) < ajustes.porDiaPorCuenta &&
        separada(a.galeriaId, l.dia),
    );
    if (!lugar) continue;
    ocupar(a.cuenta, a.galeriaId, lugar.instante, "EVENTO");
    salida.push({ id: a.id, scheduleAt: lugar.instante });
  }
  return salida;
}

// ---------------------------------------------------------------------------
// Fechas reales y dedicatorias
// ---------------------------------------------------------------------------

export type GaleriaConFechas = {
  id: string;
  name: string;
  tipo: TipoEvento;
  historiasActivas: boolean;
  fechasLeidasEn: Date | null;
  fechaFestejo: Date | null;
  fechaEvento: Date | null;
  fechasRevisar: boolean;
  eventDate: Date | null;
  fechaNacimiento?: Date | null;
};

/** Tope de galerías a las que se les lee el EXIF por corrida (cada una: 24 lecturas parciales). */
export const MAX_LECTURAS_FECHAS = 15;

/**
 * Galerías de fiesta a las que todavía no se les leyó la fecha de las fotos (ni se les cargó a
 * mano), las de evento más nuevo primero, hasta `max`.
 */
export function galeriasParaLeerFechas(gs: readonly GaleriaConFechas[], max: number = MAX_LECTURAS_FECHAS): string[] {
  return gs
    .filter((g) => g.fechasLeidasEn === null && g.fechaFestejo === null && esFiesta(g.name, g.tipo))
    .sort((a, b) => (b.eventDate?.getTime() ?? -Infinity) - (a.eventDate?.getTime() ?? -Infinity) || (a.id < b.id ? -1 : 1))
    .slice(0, Math.max(0, max))
    .map((g) => g.id);
}

const dia = (d: Date) => d.toISOString().slice(0, 10);

/** Las fiestas (XV/BODA) con fecha de festejo, listas para `dedicatoriasEntre`. */
export function festejosDe(gs: readonly GaleriaConFechas[]): GaleriaFestejo[] {
  const salida: GaleriaFestejo[] = [];
  for (const g of gs) {
    if ((g.tipo !== "XV" && g.tipo !== "BODA") || !g.fechaFestejo || !esFiesta(g.name, g.tipo)) continue;
    salida.push({
      id: g.id,
      tipo: g.tipo,
      fechaEvento: dia(g.fechaEvento ?? g.fechaFestejo),
      fechaFestejo: dia(g.fechaFestejo),
      nombres: nombresDePila(g.name, g.tipo),
      revisar: g.fechasRevisar,
      historiasActivas: g.historiasActivas,
      fechaNacimiento: g.fechaNacimiento ? dia(g.fechaNacimiento) : null,
    });
  }
  return salida;
}

/** Dedicatorias de los próximos 7 días (hora argentina), a las 00:00 y sólo si ese momento no pasó. */
export function dedicatoriasAProgramar(
  festejos: readonly GaleriaFestejo[],
  ahora: Date,
): { galeriaId: string; motivo: "ANIVERSARIO" | "CUMPLE"; ordinal: number; scheduleAt: Date }[] {
  const hoy = fechaART(ahora);
  return dedicatoriasEntre([...festejos], hoy, sumarDias(hoy, HORIZONTE_DIAS))
    .map((d) => ({ galeriaId: d.galeriaId, motivo: d.motivo, ordinal: d.anio, scheduleAt: instanteART(d.fecha, "00:00") }))
    .filter((d) => d.scheduleAt.getTime() > ahora.getTime());
}

/** «Felices 16» / «Feliz aniversario» de una dedicatoria ya creada (ordinal = año). */
export function tituloParaDedicatoria(motivo: string, anio: number, fechaFestejo: Date, fechaNacimiento?: Date | null): string {
  if (motivo === "CUMPLE" && fechaNacimiento) {
    const nac = dia(fechaNacimiento);
    if (nacimientoValido(nac, dia(fechaFestejo))) return tituloCumple(anio - Number(nac.slice(0, 4)));
  }
  return tituloDedicatoria(motivo === "ANIVERSARIO" ? "BODA" : "XV", anio - fechaFestejo.getUTCFullYear());
}
