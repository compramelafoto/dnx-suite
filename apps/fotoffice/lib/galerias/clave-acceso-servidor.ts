import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@repo/db";
import { cookieCoincide, nombreCookieClave, valorCookieClave } from "./clave-acceso";

const UN_ANIO_EN_SEGUNDOS = 365 * 24 * 60 * 60;

/** La clave de acceso de las galerías de la organización; null = no tiene. */
export async function claveDeGalerias(workspaceId: string): Promise<string | null> {
  const f = await prisma.fotofficeGaleriaAjustes.findUnique({ where: { workspaceId }, select: { accessCode: true } });
  return f?.accessCode ?? null;
}

/** ¿Este navegador puede entrar? Sí si la organización no usa clave o si ya la escribió bien (con la clave vigente). */
export async function pasaLaClave(workspaceId: string): Promise<boolean> {
  const clave = await claveDeGalerias(workspaceId);
  if (!clave) return true;
  const jar = await cookies();
  return cookieCoincide(jar.get(nombreCookieClave(workspaceId))?.value, workspaceId, clave);
}

/** Deja la marca en el navegador. Sólo desde una acción del servidor (Next no deja escribir cookies al dibujar). */
export async function recordarClave(workspaceId: string, clave: string): Promise<void> {
  const jar = await cookies();
  jar.set(nombreCookieClave(workspaceId), valorCookieClave(workspaceId, clave), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: UN_ANIO_EN_SEGUNDOS,
  });
}
