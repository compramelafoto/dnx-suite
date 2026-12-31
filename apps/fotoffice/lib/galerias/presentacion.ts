/**
 * Presentación de la galería del cliente: estilo de portada, estilo de grilla y punto de foco.
 * Módulo PURO: sin base, sin red y sin APIs de node (lo importan componentes de cliente).
 */

export const ESTILOS_PORTADA = ["TAPA", "PARTIDA", "MARCO", "NOCHE"] as const;
export type EstiloPortada = (typeof ESTILOS_PORTADA)[number];
export const esEstiloPortada = (v: unknown): v is EstiloPortada => typeof v === "string" && (ESTILOS_PORTADA as readonly string[]).includes(v);

export const ESTILOS_GRILLA = ["CUADRADA", "JUSTIFICADA", "RELATO"] as const;
export type EstiloGrilla = (typeof ESTILOS_GRILLA)[number];
export const esEstiloGrilla = (v: unknown): v is EstiloGrilla => typeof v === "string" && (ESTILOS_GRILLA as readonly string[]).includes(v);

export const ETIQUETA_PORTADA: Record<EstiloPortada, string> = {
  TAPA: "Tapa de revista",
  PARTIDA: "Partida",
  MARCO: "Marco",
  NOCHE: "Noche",
};
export const ETIQUETA_GRILLA: Record<EstiloGrilla, string> = {
  CUADRADA: "Cuadrada",
  JUSTIFICADA: "Justificada",
  RELATO: "Relato",
};

export const MAX_NOMBRE_SECCION = 60;
export const MAX_TEXTO_SECCION = 400;

/** Lo desconocido se lee como TAPA. */
export const estiloPortadaDe = (v: unknown): EstiloPortada => (esEstiloPortada(v) ? v : "TAPA");
/** Lo desconocido se lee como JUSTIFICADA. */
export const estiloGrillaDe = (v: unknown): EstiloGrilla => (esEstiloGrilla(v) ? v : "JUSTIFICADA");

/** Sólo NOCHE es oscuro. */
export const temaDePortada = (e: EstiloPortada): "claro" | "oscuro" => (e === "NOCHE" ? "oscuro" : "claro");

export type DatosPresentacion = {
  coverStyle: EstiloPortada;
  gridStyle: EstiloGrilla;
  foco: { x: number; y: number } | null;
};

const enRango = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

export function validarPresentacion(datos: unknown): { ok: true; valor: DatosPresentacion } | { ok: false; error: string } {
  const d = (datos && typeof datos === "object" ? datos : {}) as Record<string, unknown>;
  if (!esEstiloPortada(d.coverStyle)) return { ok: false, error: "Elegí una portada válida." };
  if (!esEstiloGrilla(d.gridStyle)) return { ok: false, error: "Elegí una grilla válida." };
  let foco: DatosPresentacion["foco"] = null;
  if (d.foco !== null && d.foco !== undefined) {
    const f = d.foco as Record<string, unknown>;
    if (typeof d.foco !== "object" || !enRango(f.x) || !enRango(f.y)) return { ok: false, error: "El punto de foco no es válido." };
    foco = { x: f.x, y: f.y };
  }
  return { ok: true, valor: { coverStyle: d.coverStyle, gridStyle: d.gridStyle, foco } };
}

const pct = (n: number) => `${Number((n * 100).toFixed(2))}%`;

/** Valor CSS `object-position` del punto de foco (centro si no hay). */
export function posicionDeFoco(foco: { x: number; y: number } | null): string {
  return foco ? `${pct(foco.x)} ${pct(foco.y)}` : "50% 50%";
}
