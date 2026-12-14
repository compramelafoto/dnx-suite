"use server";

import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { requestPasswordReset } from "@repo/auth";
import { getAuthUser } from "@/lib/auth";
import { buscarInvitacion, aceptarInvitacion, type ResultadoAceptar } from "@/lib/registro-docente/cuentas-servidor";

export type EstadoAceptar = { error: string | null };

const MENSAJES_ACEPTAR: Record<Exclude<ResultadoAceptar, "OK">, string> = {
  INVALIDA: "Esta invitación ya no es válida. Pedile a tu docente que te envíe una nueva.",
  OTRO_CORREO: "Esta invitación fue emitida para otro correo. Entrá con el correo al que te llegó.",
  YA_VINCULADO: "Este lugar de la lista ya tiene una cuenta vinculada. Si sos vos, iniciá sesión normalmente.",
  CUENTA_EN_USO_EN_EL_CURSO: "Tu cuenta ya está vinculada a otro lugar de este curso. Avisale a tu docente.",
};

/**
 * Confirma la vinculación. Nada de lo que mande el navegador se cree salvo el id de la
 * invitación: el correo sale de la sesión y todo se revalida dentro de `aceptarInvitacion`.
 */
export async function aceptarInvitacionAction(
  _prev: EstadoAceptar | undefined,
  formData: FormData,
): Promise<EstadoAceptar> {
  const invitacionId = formData.get("invitacionId")?.toString()?.trim();
  if (!invitacionId) return { error: MENSAJES_ACEPTAR.INVALIDA };

  const user = await getAuthUser();
  if (!user) return { error: "Iniciá sesión para aceptar la invitación." };

  let resultado: ResultadoAceptar;
  try {
    resultado = await aceptarInvitacion(invitacionId, { id: user.id, email: user.email });
  } catch (e) {
    console.error("[estudiantes] No se pudo aceptar la invitación", e);
    return { error: "No pudimos completar la vinculación. Intentá de nuevo." };
  }
  if (resultado !== "OK") return { error: MENSAJES_ACEPTAR[resultado] };

  // `redirect` lanza una excepción especial: va fuera del try.
  redirect("/portal/mis-cursos");
}

export type EstadoContrasena = {
  estado: "INICIAL" | "ENVIADO" | "INICIAR_SESION" | "INVALIDA" | "CONFIGURACION" | "FALLO_ENVIO";
  mensaje: string;
};

const MENSAJES_CONTRASENA: Record<Exclude<EstadoContrasena["estado"], "INICIAL">, string> = {
  ENVIADO:
    "Te enviamos un correo para que crees tu contraseña. Cuando la tengas, iniciá sesión y volvé a abrir el enlace de tu invitación para terminar.",
  INICIAR_SESION: "Ya tenés una cuenta con este correo. Iniciá sesión.",
  INVALIDA: "Este enlace no es válido o ya fue utilizado. Pedile a tu docente que te envíe uno nuevo.",
  CONFIGURACION: "No pudimos continuar por un problema del sistema. Avisale a tu docente.",
  FALLO_ENVIO: "No pudimos enviarte el correo. Intentá de nuevo en unos minutos.",
};

const falla = (estado: Exclude<EstadoContrasena["estado"], "INICIAL" | "ENVIADO">): EstadoContrasena => ({
  estado,
  mensaje: MENSAJES_CONTRASENA[estado],
});

/**
 * Primer paso para quien no tiene cuenta: crea el `User` sin contraseña y manda el correo de
 * "crear contraseña". No vincula nada: el vínculo es después, con sesión y confirmación.
 * `requestPasswordReset` no admite llevar un destino, así que el estudiante, ya con
 * contraseña, inicia sesión y vuelve a abrir el enlace de su invitación (la página sigue
 * sirviendo mientras la invitación esté vigente).
 */
export async function crearContrasenaAction(
  _prev: EstadoContrasena | undefined,
  formData: FormData,
): Promise<EstadoContrasena> {
  const token = formData.get("token")?.toString()?.trim();
  if (!token) return falla("INVALIDA");

  const inv = await buscarInvitacion(token);
  if (!inv || inv.estado !== "PENDIENTE" || inv.estudiante.vinculado) return falla("INVALIDA");

  // El correo sale de la invitación, nunca del formulario.
  const email = inv.email;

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

  return { estado: "ENVIADO", mensaje: MENSAJES_CONTRASENA.ENVIADO };
}
