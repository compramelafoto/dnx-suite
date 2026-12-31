import type { FotofficeUserKind } from "./user-kind";

/**
 * Destino del socio después de activar su acceso.
 *
 * Centralizado a propósito: cuando exista el módulo Pagos, `PORTAL_HOME` pasa a ser
 * `/portal/pagos` y no hay que salir a buscar redirecciones sueltas por el código.
 *
 * El destino NUNCA es `/workspace`. Hasta el 2026-09-14 esa ruta le creaba un workspace nuevo
 * a quien no tenía ninguno, así que mandar ahí a un socio le fabricaba una institución propia
 * de la que además quedaba dueño. Hoy `/workspace` ya no crea —rebota a `/bienvenida`— pero
 * sigue sin ser el lugar de un socio: es el panel de administración de un negocio.
 */
export const PORTAL_HOME = "/portal";

/** Dónde vive el estudiante de secundaria del registro docente (vinculado a un curso). */
export const MIS_CURSOS_ESTUDIANTE_HOME = "/portal/mis-cursos";

/** Dónde espera quien pidió su alta con el código y la docente todavía no la confirmó. */
export const ESPERA_ESTUDIANTE_HOME = "/estudiantes/espera";

/**
 * A dónde mandar a un estudiante del registro docente cuando intenta entrar a algo que no es
 * suyo (el panel, el onboarding, la bienvenida). `null` si la persona no es de ese tipo.
 *
 * Son menores: para ellos NO existe el camino de «crear mi institución». Quien decide un
 * destino por `FotofficeUserKind` debe consultar esto antes de ofrecer cualquier alta.
 */
export function destinoDelEstudianteDocente(kind: FotofficeUserKind): string | null {
  if (kind === "ESTUDIANTE_DOCENTE") return MIS_CURSOS_ESTUDIANTE_HOME;
  // Pendiente, dado de baja o rechazado: la espera ya dice «No tenés pedidos pendientes».
  if (kind === "SOLICITUD_PENDIENTE" || kind === "ESTUDIANTE_SIN_CURSO") return ESPERA_ESTUDIANTE_HOME;
  return null;
}

/**
 * Valida un `next` recibido del navegador y devuelve una ruta interna segura.
 *
 * Doble restricción: tiene que ser una ruta interna (nada de esquemas ni `//`) Y tiene que
 * caer dentro del portal. Lo segundo no es redundante — sin eso, un `next=/workspace`
 * perfectamente "interno" empujaría al socio al panel administrativo.
 */
export function resolvePortalDestination(next?: string | null): string {
  const value = next?.trim();
  if (!value) return PORTAL_HOME;

  // Cualquier control (saltos de línea incluidos) descalifica: no se sanea, se descarta.
  if (/[\u0000-\u001f\u007f]/.test(value)) return PORTAL_HOME;
  if (!value.startsWith("/") || value.startsWith("//")) return PORTAL_HOME;
  if (value.includes("..")) return PORTAL_HOME;

  // `/portalfalso` no es el portal: se exige el límite exacto del segmento.
  const path = value.split(/[?#]/)[0] ?? "";
  if (path !== PORTAL_HOME && !path.startsWith(`${PORTAL_HOME}/`)) return PORTAL_HOME;

  return value;
}
