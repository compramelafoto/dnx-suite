/**
 * Textos y agrupados que muestran las pantallas del banco de consignas, de los documentos y de
 * «Recursos». Puro: sin React ni servidor, para probarlo solo y usarlo de los dos lados.
 */
import {
  MAX_ITEMS_DOCUMENTO,
  NOMBRE_TIPO_CONSIGNA,
  NOMBRE_TIPO_DOCUMENTO,
  admiteVersiones,
  llevaNota,
  TIPOS_CONSIGNA,
  puntosDeItem,
  puntosTotales,
  type ConsignaEntrada,
  type TipoConsigna,
  type TipoDocumento,
} from "./banco";

// ── Textos ────────────────────────────────────────────────────────────────────────────────────

export function textoUsos(n: number): string {
  if (n <= 0) return "Sin usar";
  return n === 1 ? "En 1 documento" : `En ${n} documentos`;
}

/** Comienzo del enunciado para una lista: hasta `max` caracteres, sin partir una palabra, con «…». */
export function resumenEnunciado(texto: string, max = 80): string {
  const t = texto.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  let base: string;
  if (t[max] === " ") base = corte;
  else {
    const espacio = corte.lastIndexOf(" ");
    base = espacio > 0 ? corte.slice(0, espacio) : corte;
  }
  return `${base.trimEnd()}…`;
}

export type CantidadPorTipo = { tipo: TipoConsigna; nombre: string; cantidad: number };

export function textoConsignasPorTipo(porTipo: CantidadPorTipo[]): string {
  const con = porTipo.filter((p) => p.cantidad > 0);
  if (con.length === 0) return "Todavía no hay consignas.";
  return con.map((p) => `${p.cantidad} de ${p.nombre.toLowerCase()}`).join(" · ");
}

export const textoPuntos = (n: number) => `${String(n).replace(".", ",")} ${n === 1 ? "punto" : "puntos"}`;

/** Renglón de un documento en «Recursos»: tipo, ítems, puntos (si lleva nota) y versiones (si tiene más de una). */
export function textoDocumento(d: { tipo: TipoDocumento; items: number; puntos: number; versiones: number }): string {
  const partes = [NOMBRE_TIPO_DOCUMENTO[d.tipo], d.items === 0 ? "sin ítems" : d.items === 1 ? "1 ítem" : `${d.items} ítems`];
  if (llevaNota(d.tipo) && d.items > 0) partes.push(textoPuntos(d.puntos));
  if (admiteVersiones(d.tipo) && d.versiones > 1) partes.push(`${d.versiones} versiones`);
  return partes.join(" · ");
}

// ── Materiales de la planificación ────────────────────────────────────────────────────────────

type MaterialBase = { id: string; titulo: string; tipo: string };
export type UnidadConMateriales = {
  id: string;
  titulo: string;
  materiales: MaterialBase[];
  clases: { id: string; numero: number; titulo: string; materiales: MaterialBase[] }[];
};
export type MaterialPlano = MaterialBase & { unidadId: string; claseId: string | null; clase: string | null };

const nombreClase = (c: { numero: number; titulo: string }) => `Clase ${c.numero}: ${c.titulo}`;

/** Los materiales de cada unidad y de sus clases, en orden, con la clase a la que pertenecen. */
export function aplanarMateriales(unidades: UnidadConMateriales[]): MaterialPlano[] {
  const salida: MaterialPlano[] = [];
  for (const u of unidades) {
    for (const m of u.materiales) salida.push({ id: m.id, titulo: m.titulo, tipo: m.tipo, unidadId: u.id, claseId: null, clase: null });
    for (const c of u.clases) {
      for (const m of c.materiales) {
        salida.push({ id: m.id, titulo: m.titulo, tipo: m.tipo, unidadId: u.id, claseId: c.id, clase: nombreClase(c) });
      }
    }
  }
  return salida;
}

/** Materiales agrupados por unidad y por clase (para las casillas del editor de consigna). */
export function gruposDeMateriales(unidades: UnidadConMateriales[]): { clave: string; titulo: string; materiales: MaterialBase[] }[] {
  // Sólo id, título y tipo: nada de claves de archivos ni direcciones va al navegador.
  const solo = (ms: MaterialBase[]) => ms.map((m) => ({ id: m.id, titulo: m.titulo, tipo: m.tipo }));
  const grupos: { clave: string; titulo: string; materiales: MaterialBase[] }[] = [];
  unidades.forEach((u, i) => {
    if (u.materiales.length) grupos.push({ clave: u.id, titulo: `Unidad ${i + 1}: ${u.titulo}`, materiales: solo(u.materiales) });
    for (const c of u.clases) {
      if (c.materiales.length) grupos.push({ clave: c.id, titulo: `Unidad ${i + 1} · ${nombreClase(c)}`, materiales: solo(c.materiales) });
    }
  });
  return grupos;
}

// ── Recursos ──────────────────────────────────────────────────────────────────────────────────

type DocBase = { id: string; unidadId: string | null; tipo: TipoDocumento };

export type BloqueDocumentos<D> = { clave: "tps" | "evaluaciones" | "guias"; titulo: string; tipos: TipoDocumento[]; documentos: D[] };
export type BloqueRecursos<D> =
  | { clave: "material"; titulo: string; materiales: MaterialPlano[] }
  | { clave: "consignas"; titulo: string; total: number; porTipo: CantidadPorTipo[] }
  | BloqueDocumentos<D>;

const BLOQUES_DOCUMENTOS: { clave: BloqueDocumentos<unknown>["clave"]; titulo: string; tipos: TipoDocumento[] }[] = [
  { clave: "tps", titulo: "Trabajos prácticos", tipos: ["TP"] },
  { clave: "evaluaciones", titulo: "Evaluaciones", tipos: ["PRUEBA", "RECUPERATORIO", "INTEGRADORA"] },
  { clave: "guias", titulo: "Guías y cuadernillos", tipos: ["GUIA", "CUADERNILLO"] },
];

/**
 * Por unidad, los cinco bloques de «Recursos» en orden: material de estudio, actividades y
 * consignas, trabajos prácticos, evaluaciones, guías y cuadernillos. Los documentos sin unidad (o
 * cuya unidad ya no está) van aparte, en «De toda la planificación».
 */
export function agruparRecursos<D extends DocBase>(
  unidades: { id: string; titulo: string }[],
  documentos: D[],
  consignas: { unidadId: string; tipo: TipoConsigna }[],
  materiales: MaterialPlano[],
): { unidades: { id: string; numero: number; titulo: string; bloques: BloqueRecursos<D>[] }[]; sinUnidad: D[] } {
  const ids = new Set(unidades.map((u) => u.id));
  return {
    unidades: unidades.map((u, i) => {
      const suyas = consignas.filter((c) => c.unidadId === u.id);
      const porTipo = TIPOS_CONSIGNA.map((tipo) => ({ tipo, nombre: NOMBRE_TIPO_CONSIGNA[tipo], cantidad: suyas.filter((c) => c.tipo === tipo).length })).filter(
        (p) => p.cantidad > 0,
      );
      const docs = documentos.filter((d) => d.unidadId === u.id);
      const bloques: BloqueRecursos<D>[] = [
        { clave: "material", titulo: "Material de estudio", materiales: materiales.filter((m) => m.unidadId === u.id) },
        { clave: "consignas", titulo: "Actividades y consignas", total: suyas.length, porTipo },
        ...BLOQUES_DOCUMENTOS.map((b) => ({ clave: b.clave, titulo: b.titulo, tipos: b.tipos, documentos: docs.filter((d) => b.tipos.includes(d.tipo)) })),
      ];
      return { id: u.id, numero: i + 1, titulo: u.titulo, bloques };
    }),
    sinUnidad: documentos.filter((d) => !d.unidadId || !ids.has(d.unidadId)),
  };
}

// ── Editores ──────────────────────────────────────────────────────────────────────────────────

/** Sube (`delta` -1) o baja (+1) un elemento; fuera de rango devuelve una copia igual. */
export function moverEnLista<T>(lista: T[], i: number, delta: number): T[] {
  const j = i + delta;
  const copia = [...lista];
  if (i < 0 || i >= lista.length || j < 0 || j >= lista.length) return copia;
  [copia[i], copia[j]] = [copia[j], copia[i]];
  return copia;
}

export function quitarDeLista<T>(lista: T[], i: number): T[] {
  return lista.filter((_, k) => k !== i);
}

/** La marca vive en cada opción: así sigue a su texto al mover o borrar. */
export function marcarCorrecta(opciones: { texto: string; correcta: boolean }[], i: number) {
  return opciones.map((o, k) => ({ texto: o.texto, correcta: k === i }));
}

/** Los renglones llegan como texto: vacío es «por defecto» (null); lo que no es número queda NaN y la validación lo rechaza. */
export function leerRenglones(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v !== "string") return NaN;
  const t = v.trim();
  return t === "" ? null : Number(t);
}

const texto = (v: unknown): string => (typeof v === "string" ? v : "");
const textoONull = (v: unknown): string | null => (typeof v === "string" ? v : null);
const numeroOTexto = (v: unknown): string | number | null => (typeof v === "string" || typeof v === "number" ? v : null);

/** Lo que manda el formulario de consigna, armado campo por campo (nunca se esparce lo que llega). */
export function sanearEntradaConsigna(x: unknown): ConsignaEntrada {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const opciones = Array.isArray(o.opciones)
    ? o.opciones.slice(0, 20).map((op) => {
        const r = (op && typeof op === "object" ? op : {}) as Record<string, unknown>;
        return { texto: texto(r.texto), correcta: r.correcta === true };
      })
    : [];
  return {
    tipo: texto(o.tipo),
    enunciado: texto(o.enunciado),
    puntaje: numeroOTexto(o.puntaje) ?? "",
    opciones,
    verdadera: typeof o.verdadera === "boolean" ? o.verdadera : null,
    pideJustificacion: o.pideJustificacion === true,
    puntosJustificacion: numeroOTexto(o.puntosJustificacion),
    respuestaJustificacion: textoONull(o.respuestaJustificacion),
    respuestaEsperada: textoONull(o.respuestaEsperada),
    renglones: leerRenglones(o.renglones),
    temas: texto(o.temas),
  };
}

export type ItemDocumentoEntrada = { consignaId: string | null; texto: string | null; puntaje: string | number | null };

/** Los ítems del editor de documento, campo por campo. Se corta uno después del tope para que el servidor avise. */
export function sanearItemsDocumento(x: unknown): ItemDocumentoEntrada[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .slice(0, MAX_ITEMS_DOCUMENTO + 1)
    .map((i) => ({
      consignaId: typeof i.consignaId === "string" && i.consignaId ? i.consignaId : null,
      texto: textoONull(i.texto),
      puntaje: numeroOTexto(i.puntaje),
    }));
}

function puntajeDeItem(v: string): number | null {
  const t = v.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

/** Total de puntos que muestra el editor: el puntaje propio del ítem si es válido, si no el de la consigna; más la justificación. */
export function totalDelEditor(
  items: { consignaId: string | null; puntaje: string }[],
  consignas: Record<string, { puntaje: number; puntosJustificacion: number | null }>,
): number {
  return puntosTotales(
    items.flatMap((i) => {
      const c = i.consignaId ? consignas[i.consignaId] : undefined;
      if (!c) return [];
      return [
        {
          puntos: puntosDeItem(
            { puntaje: puntajeDeItem(i.puntaje) },
            { puntaje: c.puntaje, pideJustificacion: c.puntosJustificacion !== null, puntosJustificacion: c.puntosJustificacion },
          ),
        },
      ];
    }),
  );
}

/** Enlace a la ruta del PDF de un documento. */
export function urlPdf(pid: string, did: string, o: { version: string; clave?: boolean; curso?: string | null }): string {
  const q = new URLSearchParams({ version: o.version });
  if (o.clave) q.set("clave", "1");
  if (o.curso) q.set("curso", o.curso);
  return `/registro-docente/planificaciones/${pid}/documentos/${did}/pdf?${q.toString()}`;
}
