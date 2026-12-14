import "server-only";
import { prisma } from "@repo/db";
import { requestPasswordReset } from "@repo/auth";

export type EstadoContrasena = {
  estado: "INICIAL" | "ENVIADO" | "INICIAR_SESION" | "INVALIDA" | "CONFIGURACION" | "FALLO_ENVIO";
  mensaje: string;
};

export const MENSAJES_CONTRASENA: Record<Exclude<EstadoContrasena["estado"], "INICIAL" | "ENVIADO">, string> = {
  INICIAR_SESION: "Ya tenés una cuenta con este correo. Iniciá sesión.",
  INVALIDA: "Este enlace no es válido o ya fue utilizado. Pedile a tu docente que te envíe uno nuevo.",
  CONFIGURACION: "No pudimos continuar por un problema del sistema. Avisale a tu docente.",
  FALLO_ENVIO: "No pudimos enviarte el correo. Intentá de nuevo en unos minutos.",
};

export const falla = (estado: keyof typeof MENSAJES_CONTRASENA): EstadoContrasena => ({
  estado,
  mensaje: MENSAJES_CONTRASENA[estado],
});

/**
 * Crea el `User` sin contraseña (si no existe) y manda el correo de "crear contraseña": llegar a
 * ese correo prueba que el correo es de quien lo escribió. Si la cuenta ya tiene contraseña no
 * manda nada. No vincula nada: el vínculo es después, con sesión. `requestPasswordReset` no
 * admite llevar un destino, así que quien lo recibe inicia sesión y vuelve a abrir su enlace.
 */
export async function enviarCorreoCrearContrasena(email: string, mensajeEnviado: string): Promise<EstadoContrasena> {
  const appBaseUrl = process.env.APP_URL?.trim();
  if (!appBaseUrl || !/^https?:\/\//.test(appBaseUrl)) return falla("CONFIGURACION");

  const existente = await prisma.user.findUnique({ where: { email }, select: { id: true, password: true } });
  if (existente?.password) return falla("INICIAR_SESION");

  if (!existente) {
    // `upsert`: dos clics simultáneos no pueden producir dos cuentas. Sin contraseña no hay
    // login posible, y no se crea ninguna membresía: la cuenta no da acceso a nada todavía.
    await prisma.user.upsert({ where: { email }, update: {}, create: { email, role: "CUSTOMER" } });
  }

  const reset = await requestPasswordReset({ email, appBaseUrl, appLabel: "FotoOffice", resetPath: "/recuperar" });
  // `ok: true` también es la respuesta neutra cuando NO se mandó nada: sólo `emailResult` dice la verdad.
  if (!reset.emailResult) return falla("FALLO_ENVIO");
  if (!reset.emailResult.sent) return falla(reset.emailResult.skipped ? "CONFIGURACION" : "FALLO_ENVIO");

  return { estado: "ENVIADO", mensaje: mensajeEnviado };
}
