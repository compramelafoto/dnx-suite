import { cookies } from "next/headers";

/**
 * Continuidad del estudiante (registro docente) mientras crea su contraseña o entra.
 *
 * El problema: quien llega por su enlace (`/estudiantes/invitacion/…` o `/estudiantes/unirme/…`)
 * y crea la contraseña vuelve logueado a `/`, sin ningún `next`. Para el post-login es una cuenta
 * "nueva" y la mandaba a `/bienvenida`, que ofrece crear una institución. Son menores: eso no
 * puede pasar. `requestPasswordReset` no admite llevar un destino (lo comparten otras apps), así
 * que el destino se guarda acá, en una cookie propia de vida corta.
 *
 * La cookie sólo guarda una ruta `/estudiantes/…` validada al escribirla Y al leerla. No da
 * acceso a nada: devuelve a la pantalla del enlace, que revalida todo contra la base (sesión,
 * correo invitado, token vigente, confirmación explícita).
 */

export const CONTINUIDAD_ESTUDIANTE_COOKIE = "fotoffice_estudiante_continuidad";

/** Una hora: lo mismo que dura el enlace de crear contraseña (`DNX_PASSWORD_RESET_TTL_MS`). */
const VIDA_SEGUNDOS = 60 * 60;

const PREFIJO = "/estudiantes/";
/** Sólo caracteres de segmento sin reservados: nada de `?`, `#`, `\`, espacios ni controles. */
const SEGMENTO = /^[A-Za-z0-9._~%-]+$/;

/**
 * Devuelve la ruta si es una ruta interna dentro de `/estudiantes/`, o `null`. Estricta a
 * propósito: nada de `//`, esquemas, `..` (tampoco codificado), barras codificadas, segmentos
 * vacíos, consulta ni fragmento. `/estudiantesfalso` no cuenta.
 */
export function rutaDeEstudianteSegura(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  // Cualquier control (saltos de línea incluidos) descalifica: no se sanea, se descarta.
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  const ruta = raw.trim();
  if (!ruta || ruta.length > 512) return null;
  if (!ruta.startsWith(PREFIJO)) return null;
  if (/%2e|%2f|%5c/i.test(ruta)) return null;
  const segmentos = ruta.slice(PREFIJO.length).split("/");
  for (const s of segmentos) {
    if (!SEGMENTO.test(s) || s === "." || s === "..") return null;
  }
  return ruta;
}

export async function guardarContinuidadEstudiante(ruta: string): Promise<void> {
  const segura = rutaDeEstudianteSegura(ruta);
  if (!segura) return;
  const store = await cookies();
  store.set(CONTINUIDAD_ESTUDIANTE_COOKIE, segura, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: VIDA_SEGUNDOS,
  });
}

/** La ruta guardada, revalidada. Una cookie manipulada se ignora. */
export async function leerContinuidadEstudiante(): Promise<string | null> {
  const store = await cookies();
  return rutaDeEstudianteSegura(store.get(CONTINUIDAD_ESTUDIANTE_COOKIE)?.value);
}

/**
 * Borra la cookie. Desde una página (Server Component) Next no deja escribir cookies y lanza:
 * en ese caso no se rompe nada, la cookie vence sola en una hora y se borra al vincularse.
 */
export async function borrarContinuidadEstudiante(): Promise<void> {
  try {
    const store = await cookies();
    store.delete(CONTINUIDAD_ESTUDIANTE_COOKIE);
  } catch {
    // Contexto de sólo lectura: ver arriba.
  }
}
