/**
 * Mudanza: lista de tareas y gastos. Se guardan juntos en una fila de SystemSettings (`mudanza_extras`).
 * Los cambios llegan de a uno (guardar o borrar una tarea o un gasto) para que dos celulares a la vez
 * no se pisen la lista entera.
 */

export const MUDANZA_EXTRAS_KEY = "mudanza_extras";

export type MudanzaTarea = { id: string; texto: string; fecha: string | null; hecha: boolean };
export type MudanzaGasto = { id: string; concepto: string; monto: number; fecha: string | null };
export type MudanzaExtras = { tareas: MudanzaTarea[]; gastos: MudanzaGasto[] };

export type OperacionExtras =
  | { op: "guardarTarea"; tarea: MudanzaTarea }
  | { op: "borrarTarea"; id: string }
  | { op: "guardarGasto"; gasto: MudanzaGasto }
  | { op: "borrarGasto"; id: string };

/** Lo que trae la lista la primera vez. */
export const TAREAS_SUGERIDAS = [
  "Pedir presupuestos y reservar el flete",
  "Conseguir cajas, cinta y fibrón",
  "Pedir la baja o el traslado de luz, gas, agua e internet",
  "Cambiar el domicilio del DNI",
  "Avisar al colegio de los chicos",
  "Cambiar el domicilio en el banco, las tarjetas, la obra social y ARCA",
  "Imprimir y pegar las etiquetas de las cajas",
  "Armar las cajas de los primeros días",
  "Vaciar y desenchufar la heladera 24 h antes",
  "Sacar foto de los medidores al irse y al llegar",
  "Revisar que no quede nada: placares, alacenas, baulera",
  "Entregar las llaves de la casa vieja",
];

const MAX_TAREAS = 300;
const MAX_GASTOS = 500;

function extrasPorDefecto(): MudanzaExtras {
  return { tareas: TAREAS_SUGERIDAS.map((texto, i) => ({ id: `s${i + 1}`, texto, fecha: null, hecha: false })), gastos: [] };
}

const ID = /^[a-z0-9-]{1,40}$/i;

function fechaValida(x: unknown): string | null {
  return typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null;
}

function tareaValida(x: unknown): MudanzaTarea | null {
  if (!x || typeof x !== "object") return null;
  const t = x as Record<string, unknown>;
  const texto = typeof t.texto === "string" ? t.texto.trim().slice(0, 300) : "";
  if (typeof t.id !== "string" || !ID.test(t.id) || !texto) return null;
  return { id: t.id, texto, fecha: fechaValida(t.fecha), hecha: t.hecha === true };
}

function gastoValido(x: unknown): MudanzaGasto | null {
  if (!x || typeof x !== "object") return null;
  const g = x as Record<string, unknown>;
  const concepto = typeof g.concepto === "string" ? g.concepto.trim().slice(0, 200) : "";
  const monto = typeof g.monto === "number" ? g.monto : typeof g.monto === "string" ? Number(g.monto.replace(/\D/g, "")) : NaN;
  if (typeof g.id !== "string" || !ID.test(g.id) || !concepto) return null;
  if (!Number.isFinite(monto) || monto < 0 || monto > 1_000_000_000) return null;
  return { id: g.id, concepto, monto: Math.round(monto), fecha: fechaValida(g.fecha) };
}

/** Lee la fila guardada. Sin fila, arranca con las tareas sugeridas. */
export function extrasDesdeValor(valor: string | null | undefined): MudanzaExtras {
  if (valor == null) return extrasPorDefecto();
  try {
    const raw = JSON.parse(valor) as Record<string, unknown>;
    return {
      tareas: (Array.isArray(raw.tareas) ? raw.tareas : []).map(tareaValida).filter((t): t is MudanzaTarea => t !== null),
      gastos: (Array.isArray(raw.gastos) ? raw.gastos : []).map(gastoValido).filter((g): g is MudanzaGasto => g !== null),
    };
  } catch {
    return extrasPorDefecto();
  }
}

/** Aplica un cambio. Devuelve el resultado o un error para mostrar. */
export function aplicarOperacion(extras: MudanzaExtras, body: unknown): MudanzaExtras | { error: string } {
  if (!body || typeof body !== "object") return { error: "Pedido inválido" };
  const b = body as Record<string, unknown>;
  switch (b.op) {
    case "guardarTarea": {
      const t = tareaValida(b.tarea);
      if (!t) return { error: "Escribí la tarea" };
      const i = extras.tareas.findIndex((x) => x.id === t.id);
      if (i < 0 && extras.tareas.length >= MAX_TAREAS) return { error: "Hay demasiadas tareas" };
      const tareas = i < 0 ? [...extras.tareas, t] : extras.tareas.map((x) => (x.id === t.id ? t : x));
      return { ...extras, tareas };
    }
    case "borrarTarea":
      return { ...extras, tareas: extras.tareas.filter((x) => x.id !== b.id) };
    case "guardarGasto": {
      const g = gastoValido(b.gasto);
      if (!g) return { error: "Poné qué fue y cuánto salió" };
      const i = extras.gastos.findIndex((x) => x.id === g.id);
      if (i < 0 && extras.gastos.length >= MAX_GASTOS) return { error: "Hay demasiados gastos" };
      const gastos = i < 0 ? [...extras.gastos, g] : extras.gastos.map((x) => (x.id === g.id ? g : x));
      return { ...extras, gastos };
    }
    case "borrarGasto":
      return { ...extras, gastos: extras.gastos.filter((x) => x.id !== b.id) };
    default:
      return { error: "Pedido inválido" };
  }
}

/** Pendientes primero, por fecha (las sin fecha al final); hechas al fondo. */
export function ordenarTareas(tareas: MudanzaTarea[]): MudanzaTarea[] {
  return tareas
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      if (a.t.hecha !== b.t.hecha) return a.t.hecha ? 1 : -1;
      const fa = a.t.fecha ?? "9999";
      const fb = b.t.fecha ?? "9999";
      return fa === fb ? a.i - b.i : fa < fb ? -1 : 1;
    })
    .map((x) => x.t);
}

export function totalGastos(gastos: MudanzaGasto[]): number {
  return gastos.reduce((s, g) => s + g.monto, 0);
}

/** Id corto para una tarea o gasto nuevo, creado en el celular. */
export function nuevoIdExtra(): string {
  return `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
