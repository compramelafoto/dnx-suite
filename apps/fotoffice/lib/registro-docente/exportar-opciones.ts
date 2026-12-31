/**
 * Opciones para exportar una planificación a PDF: el estilo del documento y qué secciones incluir.
 * Módulo PURO (sin pdf-lib, sin base de datos): lo usan el diálogo del navegador, la ruta y el armado.
 *
 * Las secciones salen de los campos reales del modelo (DocentePlanificacion, DocentePlanUnidad,
 * DocentePlanClase y DocentePlanMaterial). Los títulos de unidades y clases van siempre: son el
 * esqueleto del documento. Con todas las casillas apagadas queda un temario de una o dos hojas.
 */

export const ESTILOS_EXPORTAR = ["calido", "clasico", "minimalista", "compacto"] as const;
export type EstiloExportar = (typeof ESTILOS_EXPORTAR)[number];

export const INFO_ESTILO: Record<EstiloExportar, { nombre: string; descripcion: string }> = {
  calido: {
    nombre: "Cuaderno cálido",
    descripcion: "Fondo crema, detalles verde agua y recuadros suaves. El mismo estilo de la pantalla.",
  },
  clasico: {
    nombre: "Escolar clásico",
    descripcion: "Letra con serifa, margen rojo de carpeta y títulos centrados. Una hoja por clase.",
  },
  minimalista: {
    nombre: "Minimalista",
    descripcion: "Sólo negro sobre blanco y líneas finas. Pensado para imprimir en blanco y negro.",
  },
  compacto: {
    nombre: "Compacto",
    descripcion: "Letra chica y clases seguidas, sin hoja de portada. Ocupa la menor cantidad de hojas.",
  },
};

/** Estilo de la descarga por clase y de quien no elige nada. */
export const ESTILO_POR_DEFECTO: EstiloExportar = "calido";

export const SECCIONES_EXPORTAR = [
  "portada",
  "indice",
  "descripcionPlan",
  "descripcionUnidad",
  "temas",
  "tarea",
  "paraTraer",
  "tpModelo",
  "materiales",
  "archivos",
  "notasPrivadas",
] as const;
export type SeccionExportar = (typeof SECCIONES_EXPORTAR)[number];

export type GrupoSeccion = "documento" | "unidad" | "clase" | "materiales";

export const INFO_SECCION: Record<SeccionExportar, { nombre: string; ayuda: string; grupo: GrupoSeccion; porDefecto: boolean }> = {
  portada: { nombre: "Portada", ayuda: "Título, materia, año y tu nombre.", grupo: "documento", porDefecto: true },
  indice: { nombre: "Índice", ayuda: "Unidades y clases con su número de página.", grupo: "documento", porDefecto: true },
  descripcionPlan: { nombre: "Presentación de la planificación", ayuda: "La descripción general de la planificación.", grupo: "documento", porDefecto: false },
  descripcionUnidad: { nombre: "Descripción de cada unidad", ayuda: "El texto que acompaña a cada unidad.", grupo: "unidad", porDefecto: false },
  temas: { nombre: "Temas y desarrollo de la clase", ayuda: "Lo que se da en cada clase.", grupo: "clase", porDefecto: true },
  tarea: { nombre: "Tarea", ayuda: "La tarea para la casa de cada clase.", grupo: "clase", porDefecto: true },
  paraTraer: { nombre: "Lo que el alumno tiene que llevar", ayuda: "Lo que cada estudiante lleva a esa clase.", grupo: "clase", porDefecto: true },
  tpModelo: { nombre: "Trabajo práctico modelo", ayuda: "Las consignas del TP con su peso en la nota.", grupo: "clase", porDefecto: false },
  materiales: { nombre: "Lista de material de estudio", ayuda: "Archivos, enlaces y libros de cada clase.", grupo: "materiales", porDefecto: true },
  archivos: { nombre: "Cuadernillos y archivos adjuntos", ayuda: "Los PDF e imágenes que subiste, dentro del documento.", grupo: "materiales", porDefecto: true },
  notasPrivadas: { nombre: "Notas privadas", ayuda: "Sólo para vos: no las compartas con estudiantes.", grupo: "clase", porDefecto: false },
};

export const NOMBRE_GRUPO: Record<GrupoSeccion, string> = {
  documento: "El documento",
  unidad: "Cada unidad",
  clase: "Cada clase",
  materiales: "Materiales",
};

export type SeccionesExportar = Record<SeccionExportar, boolean>;
export type OpcionesExportar = { estilo: EstiloExportar; secciones: SeccionesExportar };

export function seccionesPorDefecto(): SeccionesExportar {
  return Object.fromEntries(SECCIONES_EXPORTAR.map((s) => [s, INFO_SECCION[s].porDefecto])) as SeccionesExportar;
}

export function opcionesPorDefecto(): OpcionesExportar {
  return { estilo: ESTILO_POR_DEFECTO, secciones: seccionesPorDefecto() };
}

/** «Sólo títulos»: todas las casillas apagadas (unidades y clases salen igual). */
export function seccionesSoloTitulos(): SeccionesExportar {
  return Object.fromEntries(SECCIONES_EXPORTAR.map((s) => [s, false])) as SeccionesExportar;
}

/** Todo menos las notas privadas, que siempre se marcan a mano. */
export function seccionesCompletas(): SeccionesExportar {
  return Object.fromEntries(SECCIONES_EXPORTAR.map((s) => [s, s !== "notasPrivadas"])) as SeccionesExportar;
}

export function esEstilo(v: unknown): v is EstiloExportar {
  return typeof v === "string" && (ESTILOS_EXPORTAR as readonly string[]).includes(v);
}

/** ¿Alguna sección le pone contenido a la clase? Si no, el documento es un temario corrido. */
export function hayContenidoDeClase(s: SeccionesExportar): boolean {
  return s.temas || s.tarea || s.paraTraer || s.tpModelo || s.materiales || s.archivos || s.notasPrivadas;
}

/** Parámetros de la ruta: `?estilo=calido&incluir=portada,indice,temas`. `incluir=` vacío = sólo títulos. */
export function opcionesAParametros(o: OpcionesExportar): URLSearchParams {
  const p = new URLSearchParams();
  p.set("estilo", o.estilo);
  p.set("incluir", SECCIONES_EXPORTAR.filter((s) => o.secciones[s]).join(","));
  return p;
}

/**
 * Lee las opciones de la URL. Sin `estilo` devuelve `null` (la descarga de siempre, con las opciones
 * por defecto). Un estilo desconocido cae al de por defecto; las claves desconocidas se ignoran.
 */
export function opcionesDesdeParametros(p: URLSearchParams): OpcionesExportar | null {
  const estilo = p.get("estilo");
  if (estilo === null) return null;
  const incluir = p.get("incluir");
  const secciones =
    incluir === null
      ? seccionesPorDefecto()
      : (() => {
          const pedidas = new Set(incluir.split(",").map((s) => s.trim()));
          return Object.fromEntries(SECCIONES_EXPORTAR.map((s) => [s, pedidas.has(s)])) as SeccionesExportar;
        })();
  return { estilo: esEstilo(estilo) ? estilo : ESTILO_POR_DEFECTO, secciones };
}

/** Texto estable para la huella del PDF guardado: otras opciones, otro archivo. */
export function firmaOpciones(o: OpcionesExportar): string {
  return `${o.estilo}|${SECCIONES_EXPORTAR.map((s) => (o.secciones[s] ? "1" : "0")).join("")}`;
}

/** Lo que se guarda en el navegador para recordar la última elección. Tolera datos viejos o rotos. */
export function opcionesGuardadas(crudo: string | null): OpcionesExportar {
  const base = opcionesPorDefecto();
  if (!crudo) return base;
  try {
    const v = JSON.parse(crudo) as { estilo?: unknown; secciones?: Record<string, unknown> };
    const secciones = { ...base.secciones };
    if (v.secciones && typeof v.secciones === "object") {
      for (const s of SECCIONES_EXPORTAR) if (typeof v.secciones[s] === "boolean") secciones[s] = v.secciones[s] as boolean;
    }
    return { estilo: esEstilo(v.estilo) ? v.estilo : base.estilo, secciones };
  } catch {
    return base;
  }
}

export const CLAVE_GUARDADO_EXPORTAR = "fotoffice:registro-docente:exportar-pdf:v1";
