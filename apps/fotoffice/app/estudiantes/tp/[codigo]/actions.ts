"use server";

import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { guardarContinuidadEstudiante } from "@/lib/registro-docente/continuidad";
import * as E from "@/lib/registro-docente/tp-estudiante";
import { limpiarCodigoTp, rutaDelTp } from "./codigo";

/**
 * Acciones de la pantalla del TP del estudiante (menor de edad, desde el celular). La cuenta sale
 * SIEMPRE de la sesión: ninguna acción recibe un `userId`. Los errores esperables del servidor
 * (`tp-estudiante.ts`) se pasan tal cual: ya vienen escritos para el estudiante.
 */

type Resultado = { ok: true } | { ok: false; error: string };

const SIN_SESION = "Tu sesión se cerró. Volvé a entrar para seguir.";
const NO_EXISTE = "Este enlace no existe o todavía no está publicado.";
const FALLO = "No pudimos guardar el cambio. Revisá la conexión y probá de nuevo.";

/** Valida el código y la sesión, y corre `hacer` con el `userId` de la sesión. */
async function conSesion<T>(
  codigo: unknown,
  hacer: (codigo: string, userId: number) => Promise<T>,
): Promise<T | { ok: false; error: string }> {
  const limpio = limpiarCodigoTp(codigo);
  if (!limpio) return { ok: false, error: NO_EXISTE };
  const user = await getAuthUser();
  if (!user) return { ok: false, error: SIN_SESION };
  try {
    return await hacer(limpio, user.id);
  } catch (e) {
    console.error("[estudiantes/tp] Falló una acción del TP", e);
    return { ok: false, error: FALLO };
  }
}

const esTexto = (v: unknown, max = 512): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

/** Pide el enlace para subir una foto directo al almacén. */
export async function pedirSubidaFotoAction(
  codigo: string,
  tipo: string,
  tamano: number,
): Promise<{ ok: true; clave: string; url: string } | { ok: false; error: string }> {
  if (!esTexto(tipo, 64) || typeof tamano !== "number" || !Number.isFinite(tamano)) {
    return { ok: false, error: "Esa foto no se puede subir. Probá con otra." };
  }
  return conSesion(codigo, (c, userId) => E.pedirSubidaFoto(c, userId, tipo, tamano));
}

/** Después del PUT: la foto recién cuenta cuando el servidor la confirma. */
export async function confirmarFotoAction(codigo: string, clave: string): Promise<Resultado> {
  if (!esTexto(clave)) return { ok: false, error: "La foto no llegó. Probá subirla de nuevo." };
  return conSesion(codigo, (c, userId) => E.confirmarFoto(c, userId, clave));
}

export async function quitarFotoAction(codigo: string, archivoId: string): Promise<Resultado> {
  if (!esTexto(archivoId, 64)) return { ok: false, error: "No encontramos esa foto. Volvé a cargar la página." };
  return conSesion(codigo, (c, userId) => E.quitarFoto(c, userId, archivoId));
}

export async function ordenarFotosAction(codigo: string, idsEnOrden: string[]): Promise<Resultado> {
  if (!Array.isArray(idsEnOrden) || idsEnOrden.length > 50 || !idsEnOrden.every((id) => esTexto(id, 64))) {
    return { ok: false, error: "Las fotos cambiaron mientras ordenabas. Volvé a cargar la página." };
  }
  return conSesion(codigo, (c, userId) => E.ordenarFotos(c, userId, idsEnOrden));
}

export async function entregarAction(codigo: string): Promise<Resultado> {
  return conSesion(codigo, (c, userId) => E.entregar(c, userId));
}

/**
 * «Entrar» sin sesión: guarda la vuelta a este TP (por si tiene que crear o recuperar la
 * contraseña, que vuelve sin `next`) y manda a iniciar sesión con el `next` del TP.
 */
export async function entrarAction(formData: FormData): Promise<void> {
  const limpio = limpiarCodigoTp(formData.get("codigo")?.toString());
  if (!limpio) redirect("/login");
  const ruta = rutaDelTp(limpio);
  await guardarContinuidadEstudiante(ruta);
  const next = encodeURIComponent(ruta);
  redirect(formData.get("via") === "google" ? `/api/auth/google?next=${next}` : `/login?next=${next}`);
}
