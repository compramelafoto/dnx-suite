/**
 * Reglas puras de la planificación docente (sin base de datos ni `server-only`, para poder
 * probarlas y usarlas también desde pantallas). No importa `node:crypto`: Webpack no lo puede
 * empaquetar para el navegador y las pantallas validan el archivo con `validarArchivoMaterial`.
 */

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

export type ContenidoVersion = {
  unidades: {
    titulo: string;
    descripcion: string | null;
    clases: { titulo: string; temas: string; tarea: string | null; paraTraer?: string | null; tpModelo: TpModelo | null; materiales: MaterialPublicado[] }[];
  }[];
};

export type PlanParaPublicar = {
  unidades: { id: string; orden: number; titulo: string; descripcion: string | null }[];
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
    materiales: {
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
    }[];
  }[];
};

type MaterialDePlan = PlanParaPublicar["clases"][number]["materiales"][number];

/**
 * Arma la foto a publicar. `confirmados`: materialId → clave destino en la biblioteca. Un ARCHIVO no
 * confirmado pasa a REFERENCIA con `referencia = nombreArchivo ?? titulo`. Nunca incluye notasPrivadas.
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

  return {
    unidades: [...plan.unidades]
      .sort((a, b) => a.orden - b.orden)
      .map((u) => ({
        titulo: u.titulo,
        descripcion: u.descripcion,
        clases: plan.clases
          .filter((c) => c.unidadId === u.id)
          .sort((a, b) => a.orden - b.orden)
          .map((c) => ({
            titulo: c.titulo,
            temas: c.temas,
            tarea: c.tarea,
            paraTraer: c.paraTraer,
            tpModelo: leerTpModelo(c.tpModelo),
            materiales: [...c.materiales]
              .sort((a, b) => a.orden - b.orden)
              .map(materialPublicado)
              .filter((m): m is MaterialPublicado => m !== null),
          })),
      })),
  };
}

/** Código largo y no adivinable para el enlace de una versión (24 caracteres seguros para una URL). */
export function generarTokenEnlace(): string {
  // `crypto.getRandomValues` (Web Crypto) existe igual en Node y en el navegador; 18 bytes en
  // base64url dan 24 caracteres justos, sin relleno, como `randomBytes(18).toString("base64url")`.
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}
