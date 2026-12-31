/**
 * Reglas puras de la corrección automática de TP (etapa 3): topes, tiempos,
 * criterios y funciones sin base de datos ni red.
 */

import type { TipoTp } from "./tp";

// ── Topes ────────────────────────────────────────────────────────────────
export const MAX_MATERIALES_TP = 5;
export const MAX_BYTES_MATERIAL = 15 * 1024 * 1024;
/** Suma de las páginas de los PDF de material de un TP. */
export const MAX_PAGINAS_MATERIALES = 100;
export const TIPOS_MATERIAL = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
/** Bytes en MB enteros, para los textos de los topes. */
export const megas = (bytes: number) => Math.round(bytes / (1024 * 1024));
/** La ayuda del material para la docente, armada con los topes (no con números escritos a mano). */
export function textoTopesMaterial(): string {
  return `Hasta ${MAX_MATERIALES_TP} archivos y ${MAX_PAGINAS_MATERIALES} páginas en total. Cada archivo puede pesar hasta ${megas(MAX_BYTES_MATERIAL)} MB y todo junto, hasta ${megas(MAX_BYTES_MATERIALES_TP)} MB.`;
}
/** Las imágenes (fotos y material) se achican a este lado y se mandan en JPEG. */
export const LADO_MAX_IMAGEN_IA = 1568;
export const CALIDAD_JPEG_IA = 85;
/** Bytes crudos de todo lo adjunto, antes de base64 (queda debajo de los 32 MB de la API). */
export const MAX_BYTES_PEDIDO_IA = 20 * 1024 * 1024;
/** Bytes de todo el material de un TP (deja lugar en el pedido para las fotos achicadas). */
export const MAX_BYTES_MATERIALES_TP = 14 * 1024 * 1024;
export const MAX_EJEMPLOS = 8;
export const MAX_EJEMPLOS_POR_CONSIGNA = 2;
export const MAX_CARACTERES_RESPUESTA_EJEMPLO = 600;
export const MAX_CARACTERES_COMENTARIO_EJEMPLO = 300;
export const MAX_REGLAS = 30;
export const MAX_CARACTERES_REGLA = 300;
/** Búsquedas fuera del material; sólo con el criterio de fuentes externas prendido. */
export const MAX_BUSQUEDAS_IA = 3;
/**
 * Lo más que gasta la corrección automática en una entrega sin que nadie lo pida (USD). Los
 * estudiantes pueden tocar «Entregar» muchas veces; pasado el tope, sólo «Volver a corregir» de la
 * docente (que no tiene tope).
 */
export const TOPE_COSTO_AUTOMATICO_USD = 0.5;

// ── Tiempos ──────────────────────────────────────────────────────────────
export const HASTA_CORRECCION_MS = 240_000;
export const HASTA_SUGERIR_MS = 120_000;
/** Un turno en CORRIGIENDO se retoma después de este tiempo. */
export const TURNO_VENCE_MS = 6 * 60_000;
export const MAX_INTENTOS_IA = 3;
/** Un ERROR se reintenta solo si pasó este tiempo. */
export const REINTENTO_ERROR_MS = 5 * 60_000;

// ── Estados ──────────────────────────────────────────────────────────────
export const ESTADOS_IA = ["PENDIENTE", "CORRIGIENDO", "PROPUESTA", "ERROR"] as const;
export type EstadoIa = (typeof ESTADOS_IA)[number];

// ── Criterios ────────────────────────────────────────────────────────────
export const CRITERIOS_TP = [
  {
    clave: "ortografiaBaja",
    pregunta: "¿La ortografía baja puntaje?",
    porDefecto: false,
    textoSi: "La ortografía baja el puntaje.",
    textoNo: "La ortografía no baja el puntaje.",
  },
  {
    clave: "exigeVocabulario",
    pregunta: "¿Se exige el vocabulario de la materia?",
    porDefecto: true,
    textoSi: "Se exige el vocabulario propio de la materia.",
    textoNo: "No se exige el vocabulario propio de la materia.",
  },
  {
    clave: "cuentaPresentacion",
    pregunta: "¿Cuenta la prolijidad y la presentación?",
    porDefecto: false,
    textoSi: "La prolijidad y la presentación cuentan para el puntaje.",
    textoNo: "La prolijidad y la presentación no cuentan para el puntaje.",
  },
  {
    clave: "parcialConPuntaje",
    pregunta: "¿Una respuesta parcial tiene puntaje parcial?",
    porDefecto: true,
    textoSi: "Una respuesta parcial recibe puntaje parcial.",
    textoNo: "Una respuesta parcial no recibe puntaje: está bien o está mal.",
  },
  {
    clave: "fuentesExternas",
    pregunta:
      "¿La corrección puede consultar fuentes fuera del material para verificar lo que agregó el estudiante?",
    porDefecto: false,
    textoSi: "Se pueden consultar fuentes fuera del material para verificar lo que agregó el estudiante.",
    textoNo: "Sólo se corrige con el material del curso; no se consultan otras fuentes.",
  },
] as const;

export type ClaveCriterio = (typeof CRITERIOS_TP)[number]["clave"];

/** Criterios del modo fotografía: misma forma que `CRITERIOS_TP`, otras claves. */
export const CRITERIOS_FOTO = [
  {
    clave: "tecnica",
    pregunta: "¿Cuenta la exposición y el foco?",
    porDefecto: true,
    textoSi: "La exposición y el foco cuentan para el puntaje.",
    textoNo: "La exposición y el foco no cuentan para el puntaje.",
  },
  {
    clave: "composicion",
    pregunta: "¿Cuenta la composición (encuadre, orden de los elementos, uso de la luz)?",
    porDefecto: true,
    textoSi: "La composición cuenta para el puntaje.",
    textoNo: "La composición no cuenta para el puntaje.",
  },
  {
    clave: "datosTomaVisibles",
    pregunta: "¿Se exige que se vean los datos de toma pedidos?",
    porDefecto: true,
    textoSi: "Se exige que se vean los datos de toma pedidos en la consigna.",
    textoNo: "No se exige que se vean los datos de toma: si faltan, no se descuenta.",
  },
  {
    clave: "edicion",
    pregunta: "¿Cuenta la edición y el revelado?",
    porDefecto: false,
    textoSi: "La edición y el revelado cuentan para el puntaje.",
    textoNo: "La edición y el revelado no cuentan para el puntaje.",
  },
  {
    clave: "creatividad",
    pregunta: "¿Cuenta la creatividad y la mirada personal?",
    porDefecto: false,
    textoSi: "La creatividad y la mirada personal cuentan para el puntaje.",
    textoNo: "La creatividad y la mirada personal no cuentan para el puntaje.",
  },
] as const;

export type ClaveCriterioFoto = (typeof CRITERIOS_FOTO)[number]["clave"];

type CriterioDef = { readonly clave: string; readonly porDefecto: boolean };

/** La lista de criterios que corresponde al tipo de TP. */
export function criteriosDelTipo(tipo: TipoTp): typeof CRITERIOS_TP | typeof CRITERIOS_FOTO {
  return tipo === "FOTOGRAFIA" ? CRITERIOS_FOTO : CRITERIOS_TP;
}

function leerBooleanosDe(lista: readonly CriterioDef[], v: unknown): Record<string, boolean> {
  const salida: Record<string, boolean> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return salida;
  const obj = v as Record<string, unknown>;
  for (const c of lista) {
    if (typeof obj[c.clave] === "boolean") salida[c.clave] = obj[c.clave] as boolean;
  }
  return salida;
}

/** Sólo las claves y los booleanos de los criterios de ese tipo de TP. */
export function leerCriteriosDelTipo(tipo: TipoTp, v: unknown): Record<string, boolean> {
  return leerBooleanosDe(criteriosDelTipo(tipo), v);
}

/** Sistema ← docente ← TP. Ignora claves desconocidas y valores que no son booleanos. */
export function resolverCriterios(docente: unknown, tp: unknown): Record<ClaveCriterio, boolean> {
  return resolverCriteriosDe("ESCRITO", docente, tp) as Record<ClaveCriterio, boolean>;
}

/** Lo mismo que `resolverCriterios`, con los criterios del tipo de TP. */
export function resolverCriteriosDe(tipo: TipoTp, docente: unknown, tp: unknown): Record<string, boolean> {
  const lista = criteriosDelTipo(tipo);
  const base = Object.fromEntries(lista.map((c) => [c.clave, c.porDefecto])) as Record<string, boolean>;
  return { ...base, ...leerBooleanosDe(lista, docente), ...leerBooleanosDe(lista, tp) };
}

export const CRITERIOS_GENERALES_POR_DEFECTO = [
  "Se corrige con una escala de 1 a 10 y se aprueba desde 7.",
  "No se suman puntos sueltos ni se buscan palabras clave: se lee cada respuesta completa.",
  "Se valora que el estudiante comprenda el tema, que explique causas y consecuencias, que use el vocabulario de la materia, que aproveche el material del curso y que se vea su proceso de aprendizaje.",
].join("\n");

export const CRITERIOS_GENERALES_FOTO_POR_DEFECTO = [
  "Se corrige con una escala de 1 a 10 y se aprueba desde 7.",
  "Se mira cada foto entera: qué se pidió, qué se ve y si los datos de toma explican el resultado.",
  "La devolución es la de un profesor de taller para adultos: concreta, con un logro y una cosa para mejorar, y dice qué ajuste probar (por ejemplo, abrir el diafragma o subir el tiempo de exposición).",
  "Si una foto no tiene datos de toma y la consigna no los pide, no se descuenta nada.",
].join("\n");

// ── Fallas comunes ───────────────────────────────────────────────────────
export type EstadoConsigna = "BIEN" | "INCOMPLETA" | "MAL" | "SIN_RESPUESTA";

/**
 * Ids de consigna en las que, con al menos `minimo` propuestas, la parte con
 * `MAL` es de `proporcion` o más.
 */
export function consignasConFallaComun(
  propuestas: Record<string, EstadoConsigna>[],
  minimo = 5,
  proporcion = 0.7,
): string[] {
  if (propuestas.length < minimo) return [];
  const mal = new Map<string, number>();
  for (const p of propuestas) {
    for (const [id, estado] of Object.entries(p)) {
      if (estado === "MAL") mal.set(id, (mal.get(id) ?? 0) + 1);
      else if (!mal.has(id)) mal.set(id, 0);
    }
  }
  return [...mal.entries()]
    .filter(([, n]) => n / propuestas.length >= proporcion)
    .map(([id]) => id);
}

// ── Decisiones sobre lo que está fuera del apunte ────────────────────────
export type Decision = "SUMA" | "NO_CUENTA" | "RESTA";
const DECISIONES: readonly string[] = ["SUMA", "NO_CUENTA", "RESTA"];

export function leerDecisiones(v: unknown): Record<string, Decision> {
  const salida: Record<string, Decision> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return salida;
  for (const [k, d] of Object.entries(v as Record<string, unknown>)) {
    if (typeof d === "string" && DECISIONES.includes(d)) salida[k] = d as Decision;
  }
  return salida;
}

// ── Turnos ───────────────────────────────────────────────────────────────
/** La corrección automática de la entrega se detuvo: llegó al tope y la docente no la volvió a pedir. */
export function detenidaPorTope(costoUsd: number | null, pedidaPorDocente: boolean): boolean {
  return !pedidaPorDocente && (costoUsd ?? 0) >= TOPE_COSTO_AUTOMATICO_USD;
}

export function turnoVencido(iniciadaAt: Date | null, ahora: Date): boolean {
  if (!iniciadaAt) return true;
  return ahora.getTime() - iniciadaAt.getTime() > TURNO_VENCE_MS;
}

/**
 * Palabra dudosa en la transcripción: `[[palabra?]]`. Lleva /g: no usarla con
 * exec/test (tienen estado); usar matchAll/replace o una copia sin /g.
 */
export const MARCA_DUDOSA = /\[\[(.+?)\?\]\]/g;
