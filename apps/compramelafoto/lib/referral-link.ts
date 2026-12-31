/** "dnx-suite" no es una ruta de CLF: apunta al portal www.dnx-suite.com. */
export type ReferralSharePath =
  | "/"
  | "/land"
  | "/landescolar"
  | "/internacional"
  | "/tutoriales/fotografia-escolar"
  | "/tutoriales/fotografia-de-turismo"
  | "/tutoriales/empeza-a-vender"
  | "/Escuelas"
  | "dnx-suite";

/** Portal de DNX Suite: recuerda el código y lo pasa a la herramienta donde se registre. */
export const DNX_SUITE_PORTAL_URL = "https://www.dnx-suite.com/";

function normalizeReferralPath(path?: string): string {
  if (!path || path.trim() === "") return "/";
  const trimmed = path.trim();
  if (trimmed === "/") return "/";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/**
 * URL pública de referidos con soporte de landing configurable.
 * Mantener alineado con middleware de cookie clf_ref.
 */
export function getPublicReferralUrl(refCode: string, path: string = "/"): string {
  const raw =
    (typeof process !== "undefined" && process.env.APP_URL) ||
    (typeof process !== "undefined" && process.env.NEXT_PUBLIC_APP_URL) ||
    "https://www.compramelafoto.com";
  const base = String(raw).replace(/\/$/, "");
  const normalizedPath = normalizeReferralPath(path);
  return `${base}${normalizedPath}?ref=${encodeURIComponent(refCode)}`;
}
