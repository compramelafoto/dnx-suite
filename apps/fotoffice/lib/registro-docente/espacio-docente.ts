import { hasLevel, type ModuleLevels } from "@/lib/permissions/levels";
import { REGISTRO_DOCENTE_MODULE_KEY } from "./constants";

/**
 * Módulos que pueden estar encendidos en un espacio docente sin que deje de serlo.
 *
 * `website` está porque el espacio de Belén (`ws_belen_docente`) tiene encendidos sólo el
 * Registro docente y el Sitio web: su sitio profebelen.com.ar sigue en el menú.
 */
export const MODULOS_COMPATIBLES_CON_DOCENTE: readonly string[] = ["website"];

/**
 * Un espacio que sólo usa el Registro docente: quien mira lo ve (VIEW o más) y todo otro
 * módulo con nivel está en la lista de compatibles. Ahí el menú se simplifica: la sección
 * Institución se reduce a un único «Configuración».
 */
export function esEspacioSoloDocente(levels: ModuleLevels): boolean {
  if (!hasLevel(levels[REGISTRO_DOCENTE_MODULE_KEY] ?? "NONE", "VIEW")) return false;
  return Object.entries(levels).every(
    ([moduleKey, nivel]) =>
      moduleKey === REGISTRO_DOCENTE_MODULE_KEY || nivel === "NONE" || MODULOS_COMPATIBLES_CON_DOCENTE.includes(moduleKey),
  );
}
