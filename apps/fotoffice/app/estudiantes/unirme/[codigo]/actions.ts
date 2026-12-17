"use server";

import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { enviarCorreoCrearContrasena, falla, type EstadoContrasena } from "@/lib/registro-docente/crear-cuenta";
import { MENSAJE_CODIGO_INACTIVO, esCorreoValido, normalizarCodigo, normalizarCorreo } from "@/lib/registro-docente/cuentas";
import { borrarContinuidadEstudiante, guardarContinuidadEstudiante } from "@/lib/registro-docente/continuidad";
import { crearSolicitud, cursoPorCodigo } from "@/lib/registro-docente/cuentas-servidor";

export type EstadoSolicitud = { error: string | null };

const MAX_LARGO_NOMBRE = 80;

/**
 * Pide el alta en el curso. Sólo se piden apellido y nombre (curso y división salen del código).
 * La cuenta sale de la sesión; la solicitud queda pendiente hasta que la docente la confirme.
 */
export async function solicitarAltaAction(
  _prev: EstadoSolicitud | undefined,
  formData: FormData,
): Promise<EstadoSolicitud> {
  const codigo = formData.get("codigo")?.toString() ?? "";
  const apellido = formData.get("apellido")?.toString().trim() ?? "";
  const nombre = formData.get("nombre")?.toString().trim() ?? "";

  const user = await getAuthUser();
  if (!user) return { error: "Iniciá sesión para pedir tu alta." };
  if (!apellido || !nombre) return { error: "Escribí tu apellido y nombre." };
  if (apellido.length > MAX_LARGO_NOMBRE || nombre.length > MAX_LARGO_NOMBRE) {
    return { error: "El apellido o el nombre son demasiado largos." };
  }

  let resultado: Awaited<ReturnType<typeof crearSolicitud>>;
  try {
    resultado = await crearSolicitud(codigo, user.id, `${apellido}, ${nombre}`);
  } catch (e) {
    console.error("[estudiantes] No se pudo crear la solicitud de alta", e);
    return { error: "No pudimos enviar tu pedido. Intentá de nuevo." };
  }
  if (resultado === "CODIGO_INVALIDO") return { error: MENSAJE_CODIGO_INACTIVO };
  if (resultado === "YA_VINCULADO") return { error: "Tu cuenta ya está vinculada a este curso." };

  // El pedido ya está hecho: la vuelta al enlace del código no hace más falta.
  await borrarContinuidadEstudiante();

  // `redirect` lanza una excepción especial: va fuera del try.
  redirect("/estudiantes/espera");
}

const MENSAJE_ENVIADO =
  "Te enviamos un correo para que crees tu contraseña. Cuando la tengas, iniciá sesión y volvé a abrir el enlace que te dio tu docente.";

/**
 * «Crear mi cuenta» sin sesión: el estudiante escribe su correo, se crea el `User` sin contraseña
 * y se le manda el correo de crear contraseña (llegar a él prueba que el correo es suyo). Sólo
 * funciona con un código activo, para que la página no sirva de alta de cuentas en general.
 */
export async function crearCuentaAction(
  _prev: EstadoContrasena | undefined,
  formData: FormData,
): Promise<EstadoContrasena> {
  const codigo = formData.get("codigo")?.toString() ?? "";
  const crudo = formData.get("email")?.toString() ?? "";

  if (!(await cursoPorCodigo(codigo))) return { estado: "INVALIDA", mensaje: MENSAJE_CODIGO_INACTIVO };
  if (!esCorreoValido(crudo)) return { estado: "INVALIDA", mensaje: "Revisá el correo: parece mal escrito." };

  let resultado: EstadoContrasena;
  try {
    resultado = await enviarCorreoCrearContrasena(normalizarCorreo(crudo), MENSAJE_ENVIADO);
  } catch (e) {
    console.error("[estudiantes] No se pudo crear la cuenta", e);
    return falla("FALLO_ENVIO");
  }
  // Al volver logueado desde el correo, el post-login lo trae de nuevo a la página del código en
  // vez de a `/bienvenida` (ver `lib/registro-docente/continuidad.ts`).
  const limpio = normalizarCodigo(codigo);
  if (resultado.estado === "ENVIADO" && limpio) await guardarContinuidadEstudiante(`/estudiantes/unirme/${limpio}`);
  return resultado;
}
