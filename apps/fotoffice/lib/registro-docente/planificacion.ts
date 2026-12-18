/**
 * Reglas puras de la planificación docente (sin base de datos ni `server-only`, para poder
 * probarlas y usarlas también desde pantallas). No importa `node:crypto`: Webpack no lo puede
 * empaquetar para el navegador y las pantallas validan el archivo con `validarArchivoMaterial`.
 */

import type { ConsignaValida, TipoDocumento } from "./banco";

export const NIVELES = ["PRIMARIO", "SECUNDARIO", "TERCIARIO"] as const;
export type NivelEducativo = (typeof NIVELES)[number];
/** Nombre del nivel para mostrar. Vive acá (no en un componente cliente) para que lo usen también las páginas del servidor. */
export const NOMBRE_NIVEL: Record<NivelEducativo, string> = {
  PRIMARIO: "Primario",
  SECUNDARIO: "Secundario",
  TERCIARIO: "Terciario",
};
export const ESTADOS_AVANCE = ["COMPLETA", "PARCIAL", "SALTEADA"] as const;
export const TIPOS_MATERIAL = ["ARCHIVO", "ENLACE", "REFERENCIA"] as const;
/** Tope de materiales de una clase y también de una unidad. */
export const MAX_MATERIALES_POR_LUGAR = 20;
export const MAX_MATERIALES_POR_CLASE = MAX_MATERIALES_POR_LUGAR;
/** Dónde cuelga un material: de una clase o de una unidad entera (nunca de las dos). */
export type DestinoMaterial = { claseId: string } | { unidadId: string };

export type EstadoAvance = (typeof ESTADOS_AVANCE)[number];
export const ESTADO_AVANCE_ETIQUETA: Record<EstadoAvance, string> = {
  COMPLETA: "Se dio completa",
  PARCIAL: "Se dio en parte",
  SALTEADA: "Salteada",
};
export type TpModelo = { titulo: string; consignas: { texto: string; peso: number }[] };

const MAX_PDF = 20 * 1024 * 1024;
const MAX_IMAGEN = 8 * 1024 * 1024;
const MAX_CONSIGNAS = 10;

const EXTENSIONES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

/** Numera las clases de corrido: primero por el orden de la unidad, después por el de la clase. */
export function numerarClases<U extends { id: string; orden: number }, C extends { id: string; unidadId: string; orden: number }>(
  unidades: U[],
  clases: C[],
): (C & { numero: number })[] {
  const ordenUnidad = new Map(unidades.map((u) => [u.id, u.orden]));
  return [...clases]
    .sort((a, b) => (ordenUnidad.get(a.unidadId) ?? 0) - (ordenUnidad.get(b.unidadId) ?? 0) || a.orden - b.orden)
    .map((c, i) => ({ ...c, numero: i + 1 }));
}

/** La primera clase (en orden) que todavía no se dio por completa ni se salteó; `null` si no quedan. */
export function proximaClase<C extends { id: string; numero: number }>(
  clases: C[],
  avances: { planClaseId: string | null; estado: EstadoAvance }[],
): C | null {
  const cerradas = new Set(avances.filter((a) => a.planClaseId && a.estado !== "PARCIAL").map((a) => a.planClaseId as string));
  return [...clases].sort((a, b) => a.numero - b.numero).find((c) => !cerradas.has(c.id)) ?? null;
}

export function extensionDeMaterial(mime: string): "pdf" | "jpg" | "png" | "webp" | null {
  return (EXTENSIONES as Record<string, "pdf" | "jpg" | "png" | "webp">)[mime] ?? null;
}

/** `null` si el archivo sirve; si no, el mensaje para mostrar. */
export function validarArchivoMaterial(mime: string, tamano: number): string | null {
  const ext = extensionDeMaterial(mime);
  if (!ext) return "Sólo se pueden subir PDF o imágenes (JPG, PNG o WebP).";
  if (!Number.isFinite(tamano) || tamano <= 0) return "El archivo está vacío.";
  if (ext === "pdf" && tamano > MAX_PDF) return "El PDF no puede pesar más de 20 MB.";
  if (ext !== "pdf" && tamano > MAX_IMAGEN) return "La imagen no puede pesar más de 8 MB.";
  return null;
}

/**
 * Un material ARCHIVO está «listo» recién cuando se confirmó la subida (`tamano` deja de ser null).
 * Uno sin confirmar (subida abandonada o en curso) no se muestra, no se copia ni se publica.
 */
export function esMaterialListo(m: { tipo: string; clave: string | null; tamano: number | null }): boolean {
  return m.tipo !== "ARCHIVO" || (m.clave !== null && m.tamano !== null);
}

export function claveMaterialPlan(planificacionId: string, materialId: string, mime: string): string {
  return `registro-docente/plan/${planificacionId}/${materialId}.${extensionDeMaterial(mime) ?? "bin"}`;
}

export function claveMaterialBiblioteca(versionId: string, n: number, mime: string): string {
  return `registro-docente/biblioteca/${versionId}/${n}.${extensionDeMaterial(mime) ?? "bin"}`;
}

/** Valida la forma del TP modelo: 1 a 10 consignas con texto, pesos enteros de 1 a 100 que suman 100. */
export function leerTpModelo(v: unknown): TpModelo | null {
  if (!v || typeof v !== "object") return null;
  const { titulo, consignas } = v as { titulo?: unknown; consignas?: unknown };
  if (typeof titulo !== "string" || !titulo.trim()) return null;
  if (!Array.isArray(consignas) || consignas.length < 1 || consignas.length > MAX_CONSIGNAS) return null;
  const salida: TpModelo["consignas"] = [];
  for (const c of consignas) {
    if (!c || typeof c !== "object") return null;
    const { texto, peso } = c as { texto?: unknown; peso?: unknown };
    if (typeof texto !== "string" || !texto.trim()) return null;
    if (typeof peso !== "number" || !Number.isInteger(peso) || peso < 1 || peso > 100) return null;
    salida.push({ texto: texto.trim(), peso });
  }
  if (salida.reduce((s, c) => s + c.peso, 0) !== 100) return null;
  return { titulo: titulo.trim(), consignas: salida };
}

/** Sólo enlaces http o https (nunca `javascript:` ni similares). */
export function validarUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export type MaterialPublicado =
  | { tipo: "ARCHIVO"; titulo: string; clave: string; nombreArchivo: string; mime: string; tamano: number; confirmadoPorUserId: number; confirmadoAt: string }
  | { tipo: "ENLACE"; titulo: string; url: string }
  | { tipo: "REFERENCIA"; titulo: string; referencia: string };

/**
 * Dónde está un material dentro del contenido publicado: `n` es su posición en la lista de la unidad
 * o de la clase (`clase` = posición de la clase dentro de su unidad). `unidad` (posición de la unidad)
 * sólo aparece cuando el material es de otra unidad que la consigna que lo usa.
 */
export type MaterialRef = { lugar: "unidad"; n: number; unidad?: number } | { lugar: "clase"; clase: number; n: number; unidad?: number };

/** Una consigna publicada, con su clave y sus respuestas esperadas (la biblioteca sólo la ven docentes). */
export type ConsignaPublicada = ConsignaValida & {
  /** Posición de la clase dentro de la unidad, o null si es de toda la unidad. */
  clase: number | null;
  materiales: { ref: MaterialRef; ubicacion: string | null }[];
};

/** `consigna` es la posición dentro de `consignas` de la misma unidad; `unidad` aparece sólo si la consigna es de otra. */
export type ItemPublicado = { consigna: number; unidad?: number; puntaje: number | null } | { texto: string };
/** En un documento de toda la planificación, cada consigna se busca por unidad y posición. */
export type ItemGeneralPublicado = { unidad: number; consigna: number; puntaje: number | null } | { texto: string };

/**
 * `semilla` viaja para que la copia imprima las mismas versiones A a D que la autora. Es opcional:
 * si falta, la copia sortea una nueva.
 */
export type DocumentoPublicado = {
  tipo: TipoDocumento;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  semilla?: string;
  items: ItemPublicado[];
};
export type DocumentoGeneralPublicado = Omit<DocumentoPublicado, "items"> & { items: ItemGeneralPublicado[] };

/**
 * Los campos del banco son opcionales: las versiones publicadas antes no los tienen y se siguen
 * viendo y copiando igual (quien lee usa `?? []`).
 */
export type ContenidoVersion = {
  unidades: {
    titulo: string;
    descripcion: string | null;
    clases: { titulo: string; temas: string; tarea: string | null; paraTraer?: string | null; tpModelo: TpModelo | null; materiales: MaterialPublicado[] }[];
    materiales?: MaterialPublicado[];
    consignas?: ConsignaPublicada[];
    documentos?: DocumentoPublicado[];
  }[];
  documentosGenerales?: DocumentoGeneralPublicado[];
};

type MaterialDePlan = {
  id: string;
  orden: number;
  tipo: string;
  titulo: string;
  clave: string | null;
  nombreArchivo: string | null;
  mime: string | null;
  tamano: number | null;
  url: string | null;
  referencia: string | null;
};

/** Una consigna tal como sale de la base: los campos de `ConsignaValida` más dónde vive y sus enlaces. */
export type ConsignaDePlan = ConsignaValida & {
  id: string;
  unidadId: string;
  claseId: string | null;
  orden: number;
  archivadaAt: Date | null;
  materiales: { materialId: string; ubicacion: string | null; orden: number }[];
};

export type DocumentoDePlan = {
  id: string;
  unidadId: string | null;
  tipo: TipoDocumento;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  semilla: string;
  orden: number;
  items: { orden: number; consignaId: string | null; texto: string | null; puntaje: number | null }[];
};

export type PlanParaPublicar = {
  unidades: { id: string; orden: number; titulo: string; descripcion: string | null; materiales?: MaterialDePlan[] }[];
  clases: {
    id: string;
    unidadId: string;
    orden: number;
    titulo: string;
    temas: string;
    tarea: string | null;
    paraTraer: string | null;
    tpModelo: unknown;
    notasPrivadas: string | null;
    materiales: MaterialDePlan[];
  }[];
  consignas?: ConsignaDePlan[];
  documentos?: DocumentoDePlan[];
};

const porOrden = <T extends { orden: number }>(xs: T[]): T[] => [...xs].sort((a, b) => a.orden - b.orden);

/** Sólo los campos de `ConsignaValida`, uno por uno (nada de ids, fechas ni archivado). */
function camposDeConsigna(c: ConsignaValida): ConsignaValida {
  return {
    tipo: c.tipo,
    enunciado: c.enunciado,
    puntaje: c.puntaje,
    opciones: c.opciones ? [...c.opciones] : null,
    correcta: c.correcta,
    verdadera: c.verdadera,
    pideJustificacion: c.pideJustificacion,
    puntosJustificacion: c.puntosJustificacion,
    respuestaJustificacion: c.respuestaJustificacion,
    respuestaEsperada: c.respuestaEsperada,
    renglones: c.renglones,
    temas: c.temas,
  };
}

/**
 * Arma la foto a publicar. `confirmados`: materialId → clave destino en la biblioteca. Un ARCHIVO no
 * confirmado pasa a REFERENCIA con `referencia = nombreArchivo ?? titulo`. Nunca incluye notasPrivadas.
 *
 * Consignas: se publican las no archivadas y, además, las archivadas que usa algún documento. Los
 * enlaces y los ítems se escriben como posiciones dentro del contenido; si lo que apuntan no se
 * publica (un enlace sin URL, un material que no existe), se descartan sin error.
 */
export function armarContenidoVersion(
  plan: PlanParaPublicar,
  confirmados: Map<string, string>,
  confirmadoPor: { userId: number; at: Date },
): ContenidoVersion {
  const materialPublicado = (m: MaterialDePlan): MaterialPublicado | null => {
    if (m.tipo === "ENLACE") return m.url ? { tipo: "ENLACE", titulo: m.titulo, url: m.url } : null;
    if (m.tipo === "REFERENCIA") return { tipo: "REFERENCIA", titulo: m.titulo, referencia: m.referencia ?? m.titulo };
    const destino = confirmados.get(m.id);
    if (destino && m.nombreArchivo && m.mime && m.tamano != null) {
      return {
        tipo: "ARCHIVO",
        titulo: m.titulo,
        clave: destino,
        nombreArchivo: m.nombreArchivo,
        mime: m.mime,
        tamano: m.tamano,
        confirmadoPorUserId: confirmadoPor.userId,
        confirmadoAt: confirmadoPor.at.toISOString(),
      };
    }
    return { tipo: "REFERENCIA", titulo: m.titulo, referencia: m.nombreArchivo ?? m.titulo };
  };

  const unidades = porOrden(plan.unidades);
  const indiceUnidad = new Map(unidades.map((u, i) => [u.id, i]));
  // Dónde quedó publicado cada material (materialId → unidad y lugar).
  const lugarDeMaterial = new Map<string, { unidad: number; ref: MaterialRef }>();
  const publicarLista = (materiales: MaterialDePlan[], ref: (n: number) => MaterialRef, unidad: number): MaterialPublicado[] => {
    const salida: MaterialPublicado[] = [];
    for (const m of porOrden(materiales)) {
      const p = materialPublicado(m);
      if (!p) continue;
      lugarDeMaterial.set(m.id, { unidad, ref: ref(salida.length) });
      salida.push(p);
    }
    return salida;
  };

  const armadas = unidades.map((u, i) => {
    const clases = porOrden(plan.clases.filter((c) => c.unidadId === u.id));
    return {
      unidad: u,
      clases,
      materiales: publicarLista(u.materiales ?? [], (n) => ({ lugar: "unidad", n }), i),
      clasesPublicadas: clases.map((c, j) => ({
        titulo: c.titulo,
        temas: c.temas,
        tarea: c.tarea,
        paraTraer: c.paraTraer,
        tpModelo: leerTpModelo(c.tpModelo),
        materiales: publicarLista(c.materiales, (n) => ({ lugar: "clase", clase: j, n }), i),
      })),
    };
  });

  const documentos = porOrden(plan.documentos ?? []);
  const usadas = new Set(documentos.flatMap((d) => d.items.flatMap((it) => (it.consignaId ? [it.consignaId] : []))));
  // Dónde quedó publicada cada consigna (consignaId → unidad y posición).
  const lugarDeConsigna = new Map<string, { unidad: number; consigna: number }>();
  const consignasPorUnidad = armadas.map(({ unidad, clases }, i) => {
    const publicadas: ConsignaPublicada[] = [];
    for (const c of porOrden((plan.consignas ?? []).filter((c) => c.unidadId === unidad.id))) {
      if (c.archivadaAt && !usadas.has(c.id)) continue;
      const clase = c.claseId ? clases.findIndex((x) => x.id === c.claseId) : -1;
      const materiales: ConsignaPublicada["materiales"] = [];
      const vistos = new Set<string>();
      for (const e of porOrden(c.materiales)) {
        const lugar = lugarDeMaterial.get(e.materialId);
        if (!lugar || vistos.has(e.materialId)) continue;
        vistos.add(e.materialId);
        const ref: MaterialRef = lugar.unidad === i ? lugar.ref : { ...lugar.ref, unidad: lugar.unidad };
        materiales.push({ ref, ubicacion: e.ubicacion });
      }
      lugarDeConsigna.set(c.id, { unidad: i, consigna: publicadas.length });
      publicadas.push({ ...camposDeConsigna(c), clase: clase >= 0 ? clase : null, materiales });
    }
    return publicadas;
  });

  const cabecera = (d: DocumentoDePlan) => ({ tipo: d.tipo, titulo: d.titulo, instrucciones: d.instrucciones, versiones: d.versiones, semilla: d.semilla });
  const itemsDe = <T>(d: DocumentoDePlan, consigna: (l: { unidad: number; consigna: number }, puntaje: number | null) => T) => {
    const items: (T | { texto: string })[] = [];
    for (const it of porOrden(d.items)) {
      if (it.consignaId) {
        const l = lugarDeConsigna.get(it.consignaId);
        if (l) items.push(consigna(l, it.puntaje));
      } else if (it.texto !== null) {
        items.push({ texto: it.texto });
      }
    }
    return items;
  };

  return {
    unidades: armadas.map(({ unidad, materiales, clasesPublicadas }, i) => ({
      titulo: unidad.titulo,
      descripcion: unidad.descripcion,
      clases: clasesPublicadas,
      materiales,
      consignas: consignasPorUnidad[i],
      documentos: documentos
        .filter((d) => d.unidadId !== null && indiceUnidad.get(d.unidadId) === i)
        .map((d) => ({
          ...cabecera(d),
          items: itemsDe(d, (l, puntaje): ItemPublicado =>
            l.unidad === i ? { consigna: l.consigna, puntaje } : { consigna: l.consigna, unidad: l.unidad, puntaje },
          ),
        })),
    })),
    documentosGenerales: documentos
      .filter((d) => d.unidadId === null)
      .map((d) => ({ ...cabecera(d), items: itemsDe(d, (l, puntaje): ItemGeneralPublicado => ({ unidad: l.unidad, consigna: l.consigna, puntaje })) })),
  };
}

export type ArchivoPublicado = Extract<MaterialPublicado, { tipo: "ARCHIVO" }>;

/**
 * Los archivos de una versión en orden de aparición: por unidad, primero los de la unidad y después
 * los de sus clases. La pantalla los numera así (1, 2, 3…) y la ruta de «Ver» los busca igual.
 */
export function archivosDeContenido(c: ContenidoVersion): ArchivoPublicado[] {
  return c.unidades.flatMap((u) =>
    [...(u.materiales ?? []), ...u.clases.flatMap((cl) => cl.materiales)].filter((m): m is ArchivoPublicado => m.tipo === "ARCHIVO"),
  );
}

/** Código largo y no adivinable para el enlace de una versión (24 caracteres seguros para una URL). */
export function generarTokenEnlace(): string {
  // `crypto.getRandomValues` (Web Crypto) existe igual en Node y en el navegador; 18 bytes en
  // base64url dan 24 caracteres justos, sin relleno, como `randomBytes(18).toString("base64url")`.
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}
