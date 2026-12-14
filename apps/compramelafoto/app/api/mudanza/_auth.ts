import "server-only";
import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getAuthUser } from "@/lib/auth";
import { leerTokenFamiliaMudanza } from "@/lib/mudanza/store";

/** Nombre de la cookie que deja el enlace para la familia. */
export const MUDANZA_COOKIE_FAMILIA = "mudanza_familia";

/** El dueño es un administrador de CompraMeLaFoto (igual que el panel /admin). */
export async function esAdminMudanza(): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  return String(user.role) === "ADMIN" || String(user.role) === "SUPER_ADMIN";
}

export function mismoToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** La familia entra con el enlace que comparte el dueño; si el dueño lo cambia o lo apaga, deja de servir. */
export async function esFamiliaMudanza(): Promise<boolean> {
  const valor = (await cookies()).get(MUDANZA_COOKIE_FAMILIA)?.value;
  if (!valor) return false;
  const token = await leerTokenFamiliaMudanza();
  return Boolean(token) && mismoToken(valor, token!);
}

/** «dueno», «familia» o null (sin acceso). */
export async function accesoMudanza(): Promise<"dueno" | "familia" | null> {
  if (await esAdminMudanza()) return "dueno";
  if (await esFamiliaMudanza()) return "familia";
  return null;
}

/** Puede ver y cargar cosas (dueño o familia). */
export async function requireMudanzaAdmin(): Promise<boolean> {
  return (await accesoMudanza()) !== null;
}
