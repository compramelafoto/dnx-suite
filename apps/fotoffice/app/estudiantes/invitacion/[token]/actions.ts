"use server";

import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { enviarCorreoCrearContrasena, falla, type EstadoContrasena } from "@/lib/registro-docente/crear-cuenta";
import { borrarContinuidadEstudiante, guardarContinuidadEstudiante } from "@/lib/registro-docente/continuidad";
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

  // Ya está vinculado: la vuelta al enlace no hace más falta.
  await borrarContinuidadEstudiante();

  // `redirect` lanza una excepción especial: va fuera del try.
  redirect("/portal/mis-cursos");
}

const MENSAJE_ENVIADO =
  "Te enviamos un correo para que crees tu contraseña. Cuando la tengas, iniciá sesión y volvé a abrir el enlace de tu invitación para terminar.";

/**
 * Primer paso para quien no tiene cuenta: crea el `User` sin contraseña y manda el correo de
 * "crear contraseña" (ver `enviarCorreoCrearContrasena`). No vincula nada. El correo sale de la
 * invitación, nunca del formulario.
 */
export async function crearContrasenaAction(
  _prev: EstadoContrasena | undefined,
  formData: FormData,
): Promise<EstadoContrasena> {
  const token = formData.get("token")?.toString()?.trim();
  if (!token) return falla("INVALIDA");

  const inv = await buscarInvitacion(token);
  if (!inv || inv.estado !== "PENDIENTE" || inv.estudiante.vinculado) return falla("INVALIDA");

  const resultado = await enviarCorreoCrearContrasena(inv.email, MENSAJE_ENVIADO);
  // Al volver logueado desde el correo, el post-login lo trae de nuevo a ESTA invitación en vez
  // de a `/bienvenida` (ver `lib/registro-docente/continuidad.ts`).
  if (resultado.estado === "ENVIADO") {
    await guardarContinuidadEstudiante(`/estudiantes/invitacion/${encodeURIComponent(token)}`);
  }
  return resultado;
}
