/**
 * Reglas puras del banco de consignas del registro docente (sin base de datos ni `server-only`,
 * para que las usen el servidor, el maquetado del PDF y las pantallas).
 */

export const TIPOS_CONSIGNA = ["DESARROLLO", "OPCION_MULTIPLE", "VERDADERO_FALSO"] as const;
export type TipoConsigna = (typeof TIPOS_CONSIGNA)[number];
export const NOMBRE_TIPO_CONSIGNA: Record<TipoConsigna, string> = {
  DESARROLLO: "Desarrollo",
  OPCION_MULTIPLE: "Opción múltiple",
  VERDADERO_FALSO: "Verdadero o falso",
};

export const TIPOS_DOCUMENTO = ["TP", "PRUEBA", "RECUPERATORIO", "INTEGRADORA", "GUIA", "CUADERNILLO"] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];
export const NOMBRE_TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  TP: "Trabajo práctico",
  PRUEBA: "Prueba escrita",
  RECUPERATORIO: "Recuperatorio",
  INTEGRADORA: "Integradora",
  GUIA: "Guía",
  CUADERNILLO: "Cuadernillo",
};

/** Los documentos que se evalúan llevan nota. */
export function llevaNota(t: TipoDocumento): boolean {
  return t === "TP" || t === "PRUEBA" || t === "RECUPERATORIO" || t === "INTEGRADORA";
}
/** Solo los documentos con nota tienen versiones A–D; guías y cuadernillos no. */
export function admiteVersiones(t: TipoDocumento): boolean {
  return llevaNota(t);
}

export const MAX_OPCIONES = 6;
export const MIN_OPCIONES = 2;
export const MAX_VERSIONES = 4;
export const MAX_RENGLONES = 30;
export const MAX_ITEMS_DOCUMENTO = 60;
const RENGLONES_POR_DEFECTO = 6;
const MAX_PUNTAJE = 100;

/** Lo que llega del formulario. Las opciones llegan como lista de { texto, correcta } para que la marca siga al texto. */
export type ConsignaEntrada = {
  tipo: string;
  enunciado: string;
  puntaje: string | number;
  opciones?: { texto: string; correcta: boolean }[];
  verdadera?: boolean | null;
  pideJustificacion?: boolean;
  puntosJustificacion?: string | number | null;
  respuestaJustificacion?: string | null;
  respuestaEsperada?: string | null;
  renglones?: number | null;
  temas?: string | null;
};

export type ConsignaValida = {
  tipo: TipoConsigna;
  enunciado: string;
  puntaje: number;
  opciones: string[] | null;
  correcta: number | null;
  verdadera: boolean | null;
  pideJustificacion: boolean;
  puntosJustificacion: number | null;
  respuestaJustificacion: string | null;
  respuestaEsperada: string | null;
  renglones: number;
  temas: string;
};

const ERROR_PUNTAJE = "El puntaje tiene que ser un número mayor que 0 y de hasta 100.";

function redondear2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Acepta coma decimal. Devuelve null si no es un número válido. */
function leerNumero(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = v.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Puntos válidos: mayor que 0 y hasta 100, con 2 decimales. Null si no cumple. */
function leerPuntos(v: string | number | null | undefined): number | null {
  const n = leerNumero(v);
  if (n === null || n <= 0 || n > MAX_PUNTAJE) return null;
  const r = redondear2(n);
  return r > 0 ? r : null;
}

function textoOpcional(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

export function validarConsigna(e: ConsignaEntrada): { ok: true; datos: ConsignaValida } | { ok: false; error: string } {
  const falla = (error: string) => ({ ok: false as const, error });

  if (!(TIPOS_CONSIGNA as readonly string[]).includes(e.tipo)) return falla("Elegí el tipo de consigna.");
  const tipo = e.tipo as TipoConsigna;

  const enunciado = (e.enunciado ?? "").trim();
  if (!enunciado) return falla("Escribí el enunciado.");

  const puntaje = leerPuntos(e.puntaje);
  if (puntaje === null) return falla(ERROR_PUNTAJE);

  let opciones: string[] | null = null;
  let correcta: number | null = null;
  let verdadera: boolean | null = null;
  let pideJustificacion = false;
  let puntosJustificacion: number | null = null;
  let respuestaJustificacion: string | null = null;
  let renglones = RENGLONES_POR_DEFECTO;

  if (tipo === "DESARROLLO") {
    if (e.renglones !== undefined && e.renglones !== null) {
      const r = e.renglones;
      if (!Number.isInteger(r) || r < 1 || r > MAX_RENGLONES) {
        return falla(`Los renglones tienen que ser un número entero de 1 a ${MAX_RENGLONES}.`);
      }
      renglones = r;
    }
  } else if (tipo === "OPCION_MULTIPLE") {
    const lista = e.opciones ?? [];
    if (lista.length < MIN_OPCIONES || lista.length > MAX_OPCIONES) {
      return falla(`Una opción múltiple lleva de ${MIN_OPCIONES} a ${MAX_OPCIONES} opciones.`);
    }
    const textos = lista.map((o) => (o.texto ?? "").trim());
    if (textos.some((t) => t === "")) return falla("Hay una opción sin texto.");
    const marcadas = lista.reduce<number[]>((acc, o, i) => (o.correcta ? [...acc, i] : acc), []);
    if (marcadas.length !== 1) return falla("Marcá una sola opción correcta.");
    opciones = textos;
    correcta = marcadas[0];
  } else {
    if (typeof e.verdadera !== "boolean") return falla("Indicá si la afirmación es verdadera o falsa.");
    verdadera = e.verdadera;
    if (e.pideJustificacion) {
      if (verdadera) return falla("Solo se pide justificar cuando la afirmación es falsa.");
      const p = leerPuntos(e.puntosJustificacion);
      if (p === null) return falla("Poné los puntos de la justificación.");
      pideJustificacion = true;
      puntosJustificacion = p;
      respuestaJustificacion = textoOpcional(e.respuestaJustificacion);
    }
  }

  return {
    ok: true,
    datos: {
      tipo,
      enunciado,
      puntaje,
      opciones,
      correcta,
      verdadera,
      pideJustificacion,
      puntosJustificacion,
      respuestaJustificacion,
      respuestaEsperada: textoOpcional(e.respuestaEsperada),
      renglones,
      temas: (e.temas ?? "").trim(),
    },
  };
}

/** Puntos de una consigna dentro de un documento: el del ítem si lo tiene, si no el de la consigna; más la justificación. */
export function puntosDeItem(
  item: { puntaje: number | null },
  c: { puntaje: number; pideJustificacion: boolean; puntosJustificacion: number | null },
): number {
  const base = item.puntaje ?? c.puntaje;
  const extra = c.pideJustificacion ? (c.puntosJustificacion ?? 0) : 0;
  return redondear2(base + extra);
}

export function puntosTotales(items: { puntos: number }[]): number {
  return redondear2(items.reduce((s, i) => s + i.puntos, 0));
}

/** Unión sin repetir de los materiales de las consignas, en orden de primera aparición. */
export function materialesDelDocumento<M extends { id: string }>(consignas: { materiales: M[] }[]): M[] {
  const vistos = new Set<string>();
  const salida: M[] = [];
  for (const c of consignas) {
    for (const m of c.materiales) {
      if (vistos.has(m.id)) continue;
      vistos.add(m.id);
      salida.push(m);
    }
  }
  return salida;
}
