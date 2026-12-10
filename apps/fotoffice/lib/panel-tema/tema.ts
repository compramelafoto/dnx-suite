/**
 * Colores propios del panel y del portal de un negocio (DNX Estudio, 18/10/2026). Módulo PURO.
 *
 * Con `panelColor` vacío todo usa los colores de FOTOFFICE (`app/globals.css`) y nada cambia.
 * Con un color, el campo guarda además QUÉ ROL cumple ese color, porque hay dos maneras de
 * usarlo y son opuestas:
 *
 * - `#dfa13d` (sólo el código) → rol "acento": el color de la marca es el color de acción.
 *   Pinta los botones principales, lo seleccionado y los contadores. Es lo que había desde el
 *   principio y lo que ven DNX Estudio y los demás negocios: su valor guardado no cambia, así
 *   que su pantalla tampoco.
 * - `marca:#dfa13d` → rol "marca": el color de la marca es sólo una SEÑAL secundaria (el borde
 *   de lo que importa, la etiqueta, lo seleccionado en el menú) y el color de acción pasa a ser
 *   el gris oscuro `GRIS_DE_ACCION`. Ningún botón principal, ningún fondo y ningún encabezado
 *   se pintan con el color de la marca. Es lo que pidió Foto Positiva (08/12/2026).
 *
 * El rol viaja en el mismo texto para no agregar una columna a la base: `panelColor` ya es
 * texto libre y los valores viejos (sólo el código) siguen significando exactamente lo mismo.
 *
 * En los dos roles: fondos blancos y grises neutros en vez de los azulados de FOTOFFICE, y el
 * texto que va encima de un color se elige por contraste (`textoSobre`), nunca a mano.
 *
 * No usa los colores del sitio público (`accentColor` y compañía) a propósito: varios negocios
 * los tienen cargados para su sitio, y prenderlos acá les cambiaría la pantalla sin aviso.
 */

const HEX = /^#[0-9a-f]{6}$/i;

/** El gris oscuro de acción: botones principales y panel lateral del rol "marca". No es negro. */
export const GRIS_DE_ACCION = "#3f3f3d";

/** `#abc` o `#aabbcc`, con o sin `#`, a `#aabbcc` en minúsculas. `null` si no es un color. */
export function normalizarColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let t = raw.trim().toLowerCase();
  if (t === "") return null;
  if (!t.startsWith("#")) t = `#${t}`;
  if (/^#[0-9a-f]{3}$/.test(t)) t = `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  return HEX.test(t) ? t : null;
}

/**
 * Qué hace el color del negocio.
 * - `acento`: es el color de acción (botones principales). Lo de siempre.
 * - `marca`: es una señal secundaria; la acción va en gris oscuro.
 */
export type RolDelColor = "acento" | "marca";

export type ColorDePanel = { color: string; rol: RolDelColor };

/** Prefijo con el que se guarda el rol "marca". El rol "acento" no lleva ninguno. */
const PREFIJO_MARCA = "marca:";

/**
 * Lee lo guardado en `FotofficeWorkspaceBranding.panelColor`. `null` si está vacío o no se
 * entiende: ahí van los colores de FOTOFFICE y no se toca nada.
 */
export function leerColorDePanel(raw: unknown): ColorDePanel | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim().toLowerCase();
  const conPrefijo = t.startsWith(PREFIJO_MARCA);
  const color = normalizarColor(conPrefijo ? t.slice(PREFIJO_MARCA.length) : t);
  if (color === null) return null;
  return { color, rol: conPrefijo ? "marca" : "acento" };
}

/** El texto a guardar en `panelColor`. Lo inverso de `leerColorDePanel`. */
export function guardarColorDePanel(entrada: ColorDePanel): string {
  return entrada.rol === "marca" ? `${PREFIJO_MARCA}${entrada.color}` : entrada.color;
}

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function aHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Mezcla con otro color: `peso` 0 deja el original, 1 da el otro. */
function mezclar(hex: string, con: [number, number, number], peso: number): string {
  const c = rgb(hex);
  return aHex([0, 1, 2].map((i) => c[i] + (con[i] - c[i]) * peso) as [number, number, number]);
}

/** Luminancia relativa (WCAG). */
function luminancia(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre dos colores: 4,5:1 es el mínimo para texto. */
export function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** El texto que se lee mejor sobre el color: negro casi puro o blanco. */
export function textoSobre(hex: string): string {
  const negro = "#111111";
  return contraste(hex, negro) >= contraste(hex, "#ffffff") ? negro : "#ffffff";
}

export type TemaPanel = {
  /** Variables para todo el panel y todo el portal (`:root`). */
  general: Record<string, string>;
  /** Variables sólo para el menú lateral del panel. */
  menu: Record<string, string>;
};

/** Blanco, grises neutros y negro: los mismos en los dos roles. Sin el tinte azul de FOTOFFICE. */
const NEUTROS: Record<string, string> = {
  "--fo-bg": "#f5f5f4",
  "--fo-surface-hover": "#f0f0ef",
  "--fo-surface-muted": "#e7e7e5",
  "--fo-border": "#e4e4e2",
  "--fo-border-strong": "#d4d4d2",
  "--fo-border-muted": "#f0f0ef",
  "--fo-text": "#111111",
  "--fo-text-secondary": "#3a3a3a",
  "--fo-muted": "#6b6b6b",
  "--fo-muted-soft": "#9a9a9a",
  "--fo-code-bg": "#f0f0ef",
};

/**
 * El menú lateral del rol "acento": negro, como desde el principio.
 * El acento (el color de la marca) lo hereda de `:root`.
 */
function menuNegro(color: string): Record<string, string> {
  const [r, g, b] = rgb(color);
  return {
    "--fo-bg-elevated": "#0d0d0d",
    "--fo-bg": "#171717",
    "--fo-surface": "#171717",
    "--fo-surface-hover": "#1f1f1f",
    "--fo-border": "#262626",
    "--fo-border-strong": "#333333",
    "--fo-text": "#f5f5f5",
    "--fo-text-secondary": "#d4d4d4",
    "--fo-muted": "#a3a3a3",
    "--fo-muted-soft": "#737373",
    "--fo-accent-muted": `rgba(${r}, ${g}, ${b}, 0.18)`,
  };
}

/**
 * El menú lateral del rol "marca": el gris oscuro `GRIS_DE_ACCION`, no negro (lo pidió así).
 *
 * Acá —y sólo acá— el acento vuelve a ser el color de la marca: es la señal de lo seleccionado
 * y de los contadores. Los grises del texto están elegidos para leerse sobre el gris del panel
 * (el más apagado, `--fo-muted-soft`, da 4,85:1) y el texto de los contadores sale de
 * `textoSobre`, así que nunca queda blanco sobre un amarillo.
 */
function menuGris(color: string): Record<string, string> {
  const [r, g, b] = rgb(color);
  return {
    "--fo-bg-elevated": GRIS_DE_ACCION,
    "--fo-bg": mezclar(GRIS_DE_ACCION, [255, 255, 255], 0.08),
    "--fo-surface": GRIS_DE_ACCION,
    "--fo-surface-hover": mezclar(GRIS_DE_ACCION, [255, 255, 255], 0.14),
    "--fo-border": mezclar(GRIS_DE_ACCION, [255, 255, 255], 0.14),
    "--fo-border-strong": mezclar(GRIS_DE_ACCION, [255, 255, 255], 0.22),
    "--fo-text": "#f7f7f6",
    "--fo-text-secondary": "#e3e3e0",
    "--fo-muted": "#c7c7c3",
    "--fo-muted-soft": "#b0b0ac",
    "--fo-accent": color,
    "--fo-accent-muted": `rgba(${r}, ${g}, ${b}, 0.26)`,
    "--fo-on-accent": textoSobre(color),
  };
}

export function temaDelPanel({ color, rol }: ColorDePanel): TemaPanel {
  // El color de acción: el de la marca cuando la marca ES el acento; el gris oscuro cuando no.
  const accion = rol === "marca" ? GRIS_DE_ACCION : color;
  const [r, g, b] = rgb(color);
  const general: Record<string, string> = {
    "--fo-accent": accion,
    // Un gris oscuro necesita un paso más grande para que el mouse encima se note.
    "--fo-accent-hover": mezclar(accion, [0, 0, 0], rol === "marca" ? 0.22 : 0.12),
    // Los tonos suaves (etiquetas, chips, lo seleccionado) siempre salen de la marca: es la
    // señal. Encima van textos oscuros (`--fo-text` o `--fo-accent-hover`), nunca blancos.
    "--fo-accent-soft": mezclar(color, [255, 255, 255], 0.85),
    "--fo-accent-muted": `rgba(${r}, ${g}, ${b}, ${rol === "marca" ? "0.3" : "0.16"})`,
    "--fo-on-accent": textoSobre(accion),
    ...NEUTROS,
  };
  // El color puro de la marca, para los bordes que marcan lo que importa. En el rol "acento"
  // no se define: ahí quien lo use cae en `var(--fo-marca, var(--fo-accent))`, que ya es la
  // marca, y la pantalla de quienes lo tienen prendido queda igual.
  if (rol === "marca") general["--fo-marca"] = color;
  return { general, menu: rol === "marca" ? menuGris(color) : menuNegro(color) };
}

/**
 * El CSS listo para un `<style>`: todo el panel (y todo el portal) y, aparte, el menú lateral.
 * El portal no tiene menú lateral oscuro, así que su bloque simplemente no le aplica a nada.
 */
export function cssDelTema(entrada: ColorDePanel): string {
  const tema = temaDelPanel(entrada);
  const decl = (vars: Record<string, string>) =>
    Object.entries(vars)
      .map(([k, v]) => `${k}:${v};`)
      .join("");
  return `:root{${decl(tema.general)}}#fo-shell-nav{${decl(tema.menu)}}`;
}
