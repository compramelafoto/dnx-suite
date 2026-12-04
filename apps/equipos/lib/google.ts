import { sanitizeReturnTo } from "@repo/auth";

/** Identificador de esta app dentro del `state` de Google: un callback ajeno no lo acepta. */
export const APP_GOOGLE = "equipos";

/** Adónde va la persona después de entrar si no pidió ir a otro lado. */
export const DESTINO_POR_DEFECTO = "/cuenta/verificacion";

/** Destino seguro después del ingreso: sólo direcciones de este mismo portal. */
export function destinoTrasGoogle(pedido: string | null | undefined): string {
  return sanitizeReturnTo(pedido ?? undefined, { fallback: DESTINO_POR_DEFECTO });
}

/** Errores que la pantalla de ingreso sabe mostrar; cualquier otro texto se reemplaza. */
export const ERRORES_GOOGLE = {
  cancelado: "Cancelaste el ingreso con Google o Google no lo permitió. Volvé a intentarlo.",
  vencido: "El ingreso con Google se venció. Volvé a intentarlo.",
  sinConfigurar: "El ingreso con Google todavía no está disponible. Entrá con tu correo y contraseña.",
  bloqueada: "Esta cuenta está suspendida. Escribinos si creés que es un error.",
  otraCuenta:
    "Esa cuenta de Google ya está vinculada a otra Cuenta DNX. Entrá con tu correo y contraseña.",
  general: "No pudimos completar el ingreso con Google. Volvé a intentarlo.",
} as const;

export type ClaveErrorGoogle = keyof typeof ERRORES_GOOGLE;

/** Traduce la clave de `?google=` a un mensaje; una clave desconocida no muestra nada. */
export function mensajeErrorGoogle(clave: string | null | undefined): string | null {
  if (!clave) return null;
  return Object.hasOwn(ERRORES_GOOGLE, clave) ? ERRORES_GOOGLE[clave as ClaveErrorGoogle] : null;
}

/** Clasifica el error que devuelve `resolveOrLinkGoogleUser` sin exponer su texto. */
export function claveSegunErrorDeCuenta(mensaje: string): ClaveErrorGoogle {
  if (mensaje.includes("bloqueada")) return "bloqueada";
  if (mensaje.includes("vinculada")) return "otraCuenta";
  return "general";
}
