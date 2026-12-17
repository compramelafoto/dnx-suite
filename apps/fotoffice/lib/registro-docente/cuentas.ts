/**
 * Reglas puras de las cuentas de estudiantes del registro docente: correos, invitaciones y
 * código de curso. Sin base de datos ni `server-only`, para poder usarlas también desde el
 * cliente. La fuente de azar la pone quien llama (el servidor pasa `crypto.randomInt`).
 */

/** Días que dura una invitación por correo antes de vencer. */
export const INVITACION_TTL_DIAS = 14;

/** Máximo de invitaciones que se mandan en una sola tanda. */
export const TOPE_TANDA_INVITACIONES = 25;

/** Alfabeto del código de curso: sin I, L, O, 0 ni 1 para que no se confundan al dictarlo. */
export const ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const LARGO_CODIGO = 6;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export function normalizarCorreo(s: string): string {
  return s.trim().toLowerCase();
}

export function esCorreoValido(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizarCorreo(s));
}

export type EstadoInvitacion = "PENDIENTE" | "ACEPTADA" | "REVOCADA" | "VENCIDA";

type DatosInvitacion = { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date };

export function estadoInvitacion(i: DatosInvitacion, ahora: Date = new Date()): EstadoInvitacion {
  if (i.acceptedAt) return "ACEPTADA";
  if (i.revokedAt) return "REVOCADA";
  if (i.expiresAt.getTime() < ahora.getTime()) return "VENCIDA";
  return "PENDIENTE";
}

export function venceInvitacion(ahora: Date = new Date()): Date {
  return new Date(ahora.getTime() + INVITACION_TTL_DIAS * MS_POR_DIA);
}

/** `azar(n)` devuelve un entero en [0, n). */
export function generarCodigoCurso(azar: (n: number) => number): string {
  let codigo = "";
  for (let i = 0; i < LARGO_CODIGO; i++) codigo += ALFABETO_CODIGO[azar(ALFABETO_CODIGO.length)];
  return codigo;
}

/** Mayúsculas, sin espacios ni guiones. `null` si no son 6 caracteres del alfabeto. */
export function normalizarCodigo(s: string): string | null {
  const limpio = s.toUpperCase().replace(/[\s-]/g, "");
  if (limpio.length !== LARGO_CODIGO) return null;
  for (const ch of limpio) if (!ALFABETO_CODIGO.includes(ch)) return null;
  return limpio;
}

export type EstadoCuentaEstudiante =
  | "SIN_CORREO"
  | "SIN_INVITAR"
  | "INVITADO"
  | "INVITACION_VENCIDA"
  | "ENVIO_FALLIDO"
  | "VINCULADO";

export function estadoCuenta(
  e: {
    email: string | null;
    userId: number | null;
    ultimaInvitacion: (DatosInvitacion & { sentAt: Date | null; sendFailedAt: Date | null }) | null;
  },
  ahora: Date = new Date(),
): EstadoCuentaEstudiante {
  if (e.userId !== null) return "VINCULADO";
  if (!e.email) return "SIN_CORREO";
  const inv = e.ultimaInvitacion;
  if (!inv) return "SIN_INVITAR";
  switch (estadoInvitacion(inv, ahora)) {
    case "ACEPTADA":
      return "VINCULADO";
    case "REVOCADA":
      return "SIN_INVITAR";
    case "VENCIDA":
      return "INVITACION_VENCIDA";
    case "PENDIENTE":
      return inv.sendFailedAt && !inv.sentAt ? "ENVIO_FALLIDO" : "INVITADO";
  }
}

/** Lo que ve el estudiante cuando el código no existe, está apagado, o el enlace viene roto. */
export const MENSAJE_CODIGO_INACTIVO = "Este código no está activo. Pedíselo de nuevo a tu docente.";

/**
 * Decodifica un parámetro de la URL (token de invitación, código del curso). Un `%` roto daría
 * `URIError`: en ese caso devuelve "" y la pantalla muestra el mismo texto que un enlace inválido.
 */
export function decodificarParametro(crudo: string): string {
  try {
    return decodeURIComponent(crudo);
  } catch {
    return "";
  }
}
