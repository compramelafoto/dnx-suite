"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { guardarContinuidadEstudiante } from "@/lib/registro-docente/continuidad";
import * as E from "@/lib/registro-docente/tp-estudiante";
import { correrCorreccionIa, encolarCorreccionIa } from "@/lib/registro-docente/tp-ia-servidor";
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

/** Epígrafe y datos de toma (tiempo, diafragma, ISO) que escribe el alumno de una foto. */
export async function guardarDatosFotoAction(
  codigo: string,
  archivoId: string,
  epigrafe: string,
  tiempo: string,
  diafragma: string,
  iso: string,
): Promise<Resultado> {
  if (!esTexto(archivoId, 64)) return { ok: false, error: "No encontramos esa foto. Volvé a cargar la página." };
  if ([epigrafe, tiempo, diafragma, iso].some((v) => typeof v !== "string")) {
    return { ok: false, error: "No pudimos leer lo que escribiste. Volvé a cargar la página y probá de nuevo." };
  }
  // El epígrafe, de cualquier largo, lo recorta el servidor. Tiempo, diafragma e ISO también se
  // recortan a 20; sólo un texto absurdo (que la pantalla no deja escribir) se frena con aviso.
  if ([tiempo, diafragma, iso].some((v) => v.length > 1000)) {
    return { ok: false, error: "El tiempo, el diafragma y el ISO admiten hasta 20 caracteres cada uno." };
  }
  const inicio = Date.now();
  const r = await conSesion(codigo, (c, userId) =>
    E.guardarDatosFoto(c, userId, archivoId, { epigrafe, datosTomaAlumno: { tiempo, diafragma, iso } }),
  );
  if (!r.ok) return r;
  // La entrega sigue enviada: se vuelve a corregir con el epígrafe o los datos nuevos.
  if (r.entregaIdACorregir) await mandarACorregir(r.entregaIdACorregir, inicio + DURACION_FUNCION_MS);
  return { ok: true };
}

export async function ordenarFotosAction(codigo: string, idsEnOrden: string[]): Promise<Resultado> {
  if (!Array.isArray(idsEnOrden) || idsEnOrden.length > 50 || !idsEnOrden.every((id) => esTexto(id, 64))) {
    return { ok: false, error: "Las fotos cambiaron mientras ordenabas. Volvé a cargar la página." };
  }
  return conSesion(codigo, (c, userId) => E.ordenarFotos(c, userId, idsEnOrden));
}

/** Tope de la función (`maxDuration` de la página): `after()` corre dentro de ese tiempo. */
const DURACION_FUNCION_MS = 300_000;

/**
 * Entrega el TP. Si recién quedó entregada y el TP usa la corrección automática, la deja en la
 * cola y la empieza a corregir después de responder (`after`). Al estudiante sólo le llega
 * `{ ok: true }`: no se entera de la corrección automática. Si la cola falla, la entrega sale bien
 * igual (R17); si `after` no alcanza, la toma la tarea programada.
 */
export async function entregarAction(codigo: string): Promise<Resultado> {
  const inicio = Date.now();
  const r = await conSesion(codigo, (c, userId) => E.entregar(c, userId));
  if (!r.ok) return r;
  if (r.recienEntregada) await mandarACorregir(r.entregaId, inicio + DURACION_FUNCION_MS);
  return { ok: true };
}

async function mandarACorregir(entregaId: string, plazo: number): Promise<void> {
  try {
    if (await encolarCorreccionIa(entregaId)) after(() => correrCorreccionIa(entregaId, { plazo }));
  } catch (e) {
    console.error("[estudiantes/tp] No se pudo dejar la entrega para la corrección automática", entregaId, e);
  }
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
