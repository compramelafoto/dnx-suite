/**
 * Tareas modelo de una etapa: cuándo vence cada una (ancla) y quién la hace (rol). Módulo PURO
 * (sin base ni server-only): lo usan el catálogo de Configuración → Circuitos y su editor.
 *
 * Una tarea modelo vieja, sin los campos de «Mi día», vence al entrar a la etapa y es del
 * responsable del trabajo, como siempre.
 */
import { EVENTOS_DE_CIRCUITO, type Evento } from "./constantes";

export const MAX_TITULO_TAREA = 120;
export const MAX_DIAS = 365;
export const MAX_CLAVE_COMPARTIDA = 80;

export const ANCLAS = ["ETAPA", "EVENTO", "AL_CREAR", "HECHO", "SI_NO_HECHO", "ANUAL", "CITA"] as const;
export type AnclaTarea = (typeof ANCLAS)[number];
export const ETIQUETA_ANCLA: Record<AnclaTarea, string> = {
  ETAPA: "Al entrar a la etapa",
  EVENTO: "Días antes o después del evento",
  AL_CREAR: "Al crear el trabajo",
  HECHO: "Después de que pase algo",
  SI_NO_HECHO: "Si no pasó algo",
  ANUAL: "Cada año en la fecha del evento",
  CITA: "Días antes o después de la cita del trabajo",
};
/** Las únicas que aceptan días negativos (= antes de la fecha del evento o de la cita). */
export const ANCLAS_CON_DIAS_ANTES: readonly AnclaTarea[] = ["EVENTO", "SI_NO_HECHO", "CITA"];
/** Las que miran un hecho del recorrido. */
export const ANCLAS_CON_HECHO: readonly AnclaTarea[] = ["HECHO", "SI_NO_HECHO"];

export const ROLES_TAREA = ["VENDEDORA", "POSTVENTA", "ESTUDIO", "PUNTO", "PERSONA", "PARTICIPANTE"] as const;
export type RolTarea = (typeof ROLES_TAREA)[number];
/** Sin rol (null) la tarea es del responsable del trabajo. */
export const ETIQUETA_SIN_ROL = "Responsable del trabajo";
export const ETIQUETA_ROL: Record<RolTarea, string> = {
  VENDEDORA: "Quien vendió",
  POSTVENTA: "Postventa",
  ESTUDIO: "Estudio en turno",
  PUNTO: "Responsable del punto",
  PERSONA: "Una persona",
  PARTICIPANTE: "Un participante del trabajo",
};

export const MENSAJES_TAREA_MODELO = {
  tareas: `Revisá las tareas: cada una necesita un título de hasta ${MAX_TITULO_TAREA} caracteres y hasta ${MAX_DIAS} días.`,
  diasAntesDelEvento: "Los días antes del evento sólo valen si vence según el evento.",
  ancla: "Elegí cuándo vence cada tarea.",
  anclaSoloTrabajo: "En los circuitos de venta las tareas vencen al entrar a la etapa.",
  anclaSinMiDia: "Encendé «Mi día» en Equipo para usar este vencimiento.",
  hecho: "Elegí qué tiene que pasar para que venza la tarea.",
  rol: "Elegí quién hace cada tarea.",
  rolPersona: "Elegí la persona que hace la tarea.",
  rolPersonaNoEsDelEquipo: "La persona elegida para una tarea no es del equipo.",
  rolParticipante: "Elegí qué participante del trabajo hace la tarea.",
  rolParticipanteNoExiste: "No encontramos el participante elegido para una tarea.",
  claveCompartida: `La clave para no duplicar va en minúsculas, sin espacios, con «:» o «-» entre palabras y hasta ${MAX_CLAVE_COMPARTIDA} caracteres.`,
} as const;

/** Una tarea modelo como la guarda y la muestra Configuración → Circuitos. */
export type TareaModeloDatos = {
  title: string;
  days: number;
  required: boolean;
  ancla: AnclaTarea;
  hecho: Evento | null;
  rol: RolTarea | null;
  rolUserId: number | null;
  rolParticipanteId: string | null;
  claveCompartida: string | null;
};

const esAncla = (v: unknown): v is AnclaTarea => typeof v === "string" && (ANCLAS as readonly string[]).includes(v);
const esRol = (v: unknown): v is RolTarea => typeof v === "string" && (ROLES_TAREA as readonly string[]).includes(v);
const esHecho = (v: unknown): v is Evento => typeof v === "string" && (EVENTOS_DE_CIRCUITO as readonly string[]).includes(v);
const vacio = (v: unknown) => v === undefined || v === null || v === "";

/** Una fila guardada (quizás vieja, sin los campos nuevos) leída con sus valores por omisión. */
export function leerTareaModelo(f: {
  title: string;
  days: number;
  required: boolean;
  ancla?: string | null;
  hecho?: string | null;
  rol?: string | null;
  rolUserId?: number | null;
  rolParticipanteId?: string | null;
  claveCompartida?: string | null;
}): TareaModeloDatos {
  return {
    title: f.title,
    days: f.days,
    required: f.required,
    ancla: esAncla(f.ancla) ? f.ancla : "ETAPA",
    hecho: esHecho(f.hecho) ? f.hecho : null,
    rol: esRol(f.rol) ? f.rol : null,
    rolUserId: f.rolUserId ?? null,
    rolParticipanteId: f.rolParticipanteId ?? null,
    claveCompartida: f.claveCompartida ?? null,
  };
}

/** Palabras en minúsculas (letras o números) separadas por un «:» o un «-». */
const CLAVE = /^[a-z0-9áéíóúüñ]+(?:[:-][a-z0-9áéíóúüñ]+)*$/;

function limpiarTitulo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const limpio = raw.replace(/\s+/g, " ").trim();
  return limpio.length < 1 || limpio.length > MAX_TITULO_TAREA ? null : limpio;
}

function idDeUsuario(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,10}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Valida una tarea modelo tal como llega del editor. Sólo mira la forma: que la persona sea del
 * equipo y el participante del workspace lo revisa el catálogo. Lo que no corresponde al ancla o
 * al rol elegidos (un hecho con ancla EVENTO, una persona con rol VENDEDORA) se descarta.
 */
export function validarTareaModelo(raw: unknown): { ok: true; tarea: TareaModeloDatos } | { ok: false; error: string } {
  const M = MENSAJES_TAREA_MODELO;
  const t = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const title = limpiarTitulo(t.title);
  const days = t.days;
  if (!title || typeof days !== "number" || !Number.isInteger(days) || Math.abs(days) > MAX_DIAS) return { ok: false, error: M.tareas };

  const ancla = vacio(t.ancla) ? "ETAPA" : t.ancla;
  if (!esAncla(ancla)) return { ok: false, error: M.ancla };
  if (days < 0 && !ANCLAS_CON_DIAS_ANTES.includes(ancla)) return { ok: false, error: M.diasAntesDelEvento };

  let hecho: Evento | null = null;
  if (ANCLAS_CON_HECHO.includes(ancla)) {
    if (!esHecho(t.hecho)) return { ok: false, error: M.hecho };
    hecho = t.hecho;
  }

  const rol = vacio(t.rol) ? null : t.rol;
  if (rol !== null && !esRol(rol)) return { ok: false, error: M.rol };
  let rolUserId: number | null = null;
  let rolParticipanteId: string | null = null;
  if (rol === "PERSONA") {
    rolUserId = idDeUsuario(t.rolUserId);
    if (rolUserId === null) return { ok: false, error: M.rolPersona };
  }
  if (rol === "PARTICIPANTE") {
    const p = typeof t.rolParticipanteId === "string" ? t.rolParticipanteId.trim() : "";
    if (p.length === 0 || p.length > 100) return { ok: false, error: M.rolParticipante };
    rolParticipanteId = p;
  }

  let claveCompartida: string | null = null;
  if (!vacio(t.claveCompartida)) {
    if (typeof t.claveCompartida !== "string") return { ok: false, error: M.claveCompartida };
    const clave = t.claveCompartida.trim();
    if (clave.length > MAX_CLAVE_COMPARTIDA || (clave.length > 0 && !CLAVE.test(clave))) return { ok: false, error: M.claveCompartida };
    claveCompartida = clave.length > 0 ? clave : null;
  }

  return {
    ok: true,
    tarea: { title, days, required: t.required === true, ancla, hecho, rol: rol as RolTarea | null, rolUserId, rolParticipanteId, claveCompartida },
  };
}
