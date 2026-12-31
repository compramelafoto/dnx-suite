/**
 * Práctica de un material de Capacitaciones: tareas que corrige el dueño y una mini evaluación
 * de opción múltiple que se corrige sola. Módulo PURO (lo usan la ruta, la pantalla y las pruebas).
 *
 * Sin tabla, igual que el resto de Capacitaciones. En el R2 privado:
 *   capacitaciones/<ws>/<slug>/practica.json                → la definición (la sube el dueño con la página)
 *   capacitaciones/<ws>/_respuestas/<slug>/<userId>.json    → lo que respondió cada persona
 *   capacitaciones/<ws>/_correcciones/<slug>/<userId>.json  → lo que corrigió el dueño
 * Las respuestas y correcciones van fuera de la carpeta del material para que la ruta que sirve
 * sus archivos (`/capacitaciones/ver/<slug>/…`) nunca las entregue: un slug no empieza con «_».
 */
import { esSlugValido, prefijoDelEspacio } from "./catalogo";

export type Tarea =
  | { id: string; tipo: "texto"; consigna: string; ayuda?: string }
  | { id: string; tipo: "opcion"; consigna: string; ayuda?: string; opciones: string[] };

export type Pregunta = { pregunta: string; opciones: string[]; correcta: number; explicacion?: string };

export type ModuloPractica = { titulo: string; tareas: Tarea[]; evaluacion: Pregunta[] };

/** Módulos en el orden del archivo (m1…m8, f, dnx). */
export type Practica = { orden: string[]; modulos: Record<string, ModuloPractica> };

export type RespuestaTarea = { valor: string; en: string };
export type ResultadoEvaluacion = { elegidas: number[]; aciertos: number; total: number; mejor: number; intentos: number; en: string };
export type EstadoAlumno = {
  tareas: Record<string, RespuestaTarea>;
  evaluaciones: Record<string, ResultadoEvaluacion>;
};

export type EstadoCorreccion = "bien" | "mejorar";
export type Correccion = { estado: EstadoCorreccion; comentario: string; en: string };
export type Correcciones = Record<string, Correccion>;

export const MAX_TEXTO = 6000;
export const MAX_COMENTARIO = 2000;
const ID_MODULO = /^[a-z0-9][a-z0-9-]{0,19}$/;
const ID_TAREA = /^[a-z0-9][a-z0-9-]{0,39}$/;

// --- Claves -----------------------------------------------------------------

export function claveDePractica(workspaceId: string, slug: string): string | null {
  return esSlugValido(slug) ? `${prefijoDelEspacio(workspaceId)}${slug}/practica.json` : null;
}

export function claveDeRespuestas(workspaceId: string, slug: string, userId: number): string | null {
  if (!esSlugValido(slug) || !Number.isInteger(userId) || userId <= 0) return null;
  return `${prefijoDelEspacio(workspaceId)}_respuestas/${slug}/${userId}.json`;
}

export function claveDeCorrecciones(workspaceId: string, slug: string, userId: number): string | null {
  if (!esSlugValido(slug) || !Number.isInteger(userId) || userId <= 0) return null;
  return `${prefijoDelEspacio(workspaceId)}_correcciones/${slug}/${userId}.json`;
}

// --- Lectura tolerante --------------------------------------------------------

function json(texto: string | null): unknown {
  if (!texto) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

function objeto(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function textos(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];
}

/** La definición de la práctica; lo que no tiene forma se descarta. Sin nada usable: null. */
export function leerPractica(texto: string | null): Practica | null {
  const raiz = objeto(json(texto));
  if (!raiz) return null;
  const orden: string[] = [];
  const modulos: Record<string, ModuloPractica> = {};
  const idsVistos = new Set<string>();
  for (const [modId, valor] of Object.entries(raiz)) {
    const m = objeto(valor);
    if (!ID_MODULO.test(modId) || !m) continue;
    const tareas: Tarea[] = [];
    for (const t of Array.isArray(m.tareas) ? m.tareas : []) {
      const r = objeto(t);
      if (!r) continue;
      const id = typeof r.id === "string" ? r.id : "";
      const consigna = typeof r.consigna === "string" ? r.consigna.trim() : "";
      if (!ID_TAREA.test(id) || !consigna || idsVistos.has(id)) continue;
      const ayuda = typeof r.ayuda === "string" && r.ayuda.trim() ? r.ayuda.trim() : undefined;
      if (r.tipo === "opcion") {
        const opciones = textos(r.opciones);
        if (opciones.length < 2) continue;
        tareas.push({ id, tipo: "opcion", consigna, ayuda, opciones });
      } else {
        tareas.push({ id, tipo: "texto", consigna, ayuda });
      }
      idsVistos.add(id);
    }
    const evaluacion: Pregunta[] = [];
    for (const p of Array.isArray(m.evaluacion) ? m.evaluacion : []) {
      const r = objeto(p);
      if (!r) continue;
      const pregunta = typeof r.pregunta === "string" ? r.pregunta.trim() : "";
      const opciones = textos(r.opciones);
      const correcta = typeof r.correcta === "number" ? r.correcta : -1;
      if (!pregunta || opciones.length < 2 || !Number.isInteger(correcta) || correcta < 0 || correcta >= opciones.length) continue;
      const explicacion = typeof r.explicacion === "string" && r.explicacion.trim() ? r.explicacion.trim() : undefined;
      evaluacion.push({ pregunta, opciones, correcta, explicacion });
    }
    if (tareas.length === 0 && evaluacion.length === 0) continue;
    orden.push(modId);
    const titulo = typeof m.titulo === "string" && m.titulo.trim() ? m.titulo.trim() : modId;
    modulos[modId] = { titulo, tareas, evaluacion };
  }
  return orden.length ? { orden, modulos } : null;
}

export function estadoVacio(): EstadoAlumno {
  return { tareas: {}, evaluaciones: {} };
}

export function leerEstado(texto: string | null): EstadoAlumno {
  const raiz = objeto(json(texto));
  const out = estadoVacio();
  if (!raiz) return out;
  for (const [id, v] of Object.entries(objeto(raiz.tareas) ?? {})) {
    const r = objeto(v);
    if (r && typeof r.valor === "string" && typeof r.en === "string") out.tareas[id] = { valor: r.valor, en: r.en };
  }
  for (const [id, v] of Object.entries(objeto(raiz.evaluaciones) ?? {})) {
    const r = objeto(v);
    if (!r) continue;
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
    const elegidas = Array.isArray(r.elegidas) ? r.elegidas.filter((x): x is number => Number.isInteger(x)) : [];
    out.evaluaciones[id] = {
      elegidas,
      aciertos: n(r.aciertos),
      total: n(r.total),
      mejor: n(r.mejor),
      intentos: n(r.intentos),
      en: typeof r.en === "string" ? r.en : "",
    };
  }
  return out;
}

export function leerCorrecciones(texto: string | null): Correcciones {
  const raiz = objeto(json(texto));
  const out: Correcciones = {};
  for (const [id, v] of Object.entries(raiz ?? {})) {
    const r = objeto(v);
    if (!r || (r.estado !== "bien" && r.estado !== "mejorar")) continue;
    out[id] = { estado: r.estado, comentario: typeof r.comentario === "string" ? r.comentario : "", en: typeof r.en === "string" ? r.en : "" };
  }
  return out;
}

// --- Escritura ----------------------------------------------------------------

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string };

/**
 * Guarda las respuestas a las tareas de un módulo. Solo acepta tareas de ese módulo; una opción
 * tiene que ser una de las ofrecidas; un texto vacío borra la respuesta.
 */
export function guardarTareas(
  estado: EstadoAlumno,
  practica: Practica,
  modulo: string,
  entrada: unknown,
  ahora: Date,
): Resultado<EstadoAlumno> {
  const mod = practica.modulos[modulo];
  if (!mod) return { ok: false, error: "Ese módulo no tiene práctica." };
  const valores = objeto(entrada);
  if (!valores) return { ok: false, error: "Faltan las respuestas." };
  const tareas = { ...estado.tareas };
  for (const t of mod.tareas) {
    if (!(t.id in valores)) continue;
    const v = valores[t.id];
    if (typeof v !== "string") return { ok: false, error: "Hay una respuesta con un formato raro." };
    const valor = v.trim();
    if (valor === "") {
      delete tareas[t.id];
      continue;
    }
    if (valor.length > MAX_TEXTO) return { ok: false, error: `Una respuesta pasa los ${MAX_TEXTO} caracteres.` };
    if (t.tipo === "opcion" && !t.opciones.includes(valor)) return { ok: false, error: "Elegiste una opción que no existe." };
    if (tareas[t.id]?.valor === valor) continue;
    tareas[t.id] = { valor, en: ahora.toISOString() };
  }
  return { ok: true, valor: { ...estado, tareas } };
}

/** Corrige la mini evaluación de un módulo en el servidor y guarda el intento (y el mejor puntaje). */
export function guardarEvaluacion(
  estado: EstadoAlumno,
  practica: Practica,
  modulo: string,
  elegidas: unknown,
  ahora: Date,
): Resultado<EstadoAlumno> {
  const mod = practica.modulos[modulo];
  if (!mod || mod.evaluacion.length === 0) return { ok: false, error: "Ese módulo no tiene evaluación." };
  if (!Array.isArray(elegidas) || elegidas.length !== mod.evaluacion.length) return { ok: false, error: "Respondé todas las preguntas." };
  const lista: number[] = [];
  for (let i = 0; i < mod.evaluacion.length; i++) {
    const e = elegidas[i];
    if (!Number.isInteger(e) || e < 0 || e >= mod.evaluacion[i].opciones.length) return { ok: false, error: "Respondé todas las preguntas." };
    lista.push(e as number);
  }
  const aciertos = lista.filter((e, i) => e === mod.evaluacion[i].correcta).length;
  const previo = estado.evaluaciones[modulo];
  const resultado: ResultadoEvaluacion = {
    elegidas: lista,
    aciertos,
    total: lista.length,
    mejor: Math.max(aciertos, previo && previo.total === lista.length ? previo.mejor : 0),
    intentos: (previo?.intentos ?? 0) + 1,
    en: ahora.toISOString(),
  };
  return { ok: true, valor: { ...estado, evaluaciones: { ...estado.evaluaciones, [modulo]: resultado } } };
}

/** La corrección del dueño a una tarea. Sin estado ni comentario, la borra. */
export function corregirTarea(
  correcciones: Correcciones,
  practica: Practica,
  tareaId: string,
  estado: string,
  comentario: string,
  ahora: Date,
): Resultado<Correcciones> {
  const existe = practica.orden.some((m) => practica.modulos[m].tareas.some((t) => t.id === tareaId));
  if (!existe) return { ok: false, error: "Esa tarea no existe." };
  const c = comentario.trim();
  if (c.length > MAX_COMENTARIO) return { ok: false, error: `El comentario pasa los ${MAX_COMENTARIO} caracteres.` };
  const out = { ...correcciones };
  if (estado !== "bien" && estado !== "mejorar") {
    if (estado !== "" || c) return { ok: false, error: "Elegí «Bien» o «A mejorar»." };
    delete out[tareaId];
    return { ok: true, valor: out };
  }
  out[tareaId] = { estado, comentario: c, en: ahora.toISOString() };
  return { ok: true, valor: out };
}

// --- Resúmenes ------------------------------------------------------------------

export type ResumenModulo = {
  modulo: string;
  tareas: number;
  respondidas: number;
  corregidas: number;
  /** Respondidas después de la última corrección o sin corregir: lo que espera al dueño. */
  porCorregir: number;
  evaluacion: { aciertos: number; mejor: number; total: number; intentos: number } | null;
  preguntas: number;
};

export function resumenPorModulo(practica: Practica, estado: EstadoAlumno, correcciones: Correcciones): ResumenModulo[] {
  return practica.orden.map((modulo) => {
    const mod = practica.modulos[modulo];
    let respondidas = 0;
    let corregidas = 0;
    let porCorregir = 0;
    for (const t of mod.tareas) {
      const r = estado.tareas[t.id];
      if (!r) continue;
      respondidas++;
      const c = correcciones[t.id];
      if (c) corregidas++;
      if (!c || c.en < r.en) porCorregir++;
    }
    const ev = estado.evaluaciones[modulo];
    return {
      modulo,
      tareas: mod.tareas.length,
      respondidas,
      corregidas,
      porCorregir,
      evaluacion: ev && ev.total === mod.evaluacion.length ? { aciertos: ev.aciertos, mejor: ev.mejor, total: ev.total, intentos: ev.intentos } : null,
      preguntas: mod.evaluacion.length,
    };
  });
}

/** Lo que el cuaderno necesita de una persona: sus respuestas y las correcciones del dueño. */
export function vistaDelAlumno(estado: EstadoAlumno, correcciones: Correcciones) {
  return { tareas: estado.tareas, evaluaciones: estado.evaluaciones, correcciones };
}
