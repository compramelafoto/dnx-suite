import { prisma } from "@repo/db";
import { CORREO_DE_DANIEL } from "./mensajes";

/** Sólo Daniel, con su cuenta de super admin, ve los mensajes de Belén (aunque haya otros super admins). */
export function esDaniel(email: string | null | undefined): boolean {
  return email?.trim().toLowerCase() === CORREO_DE_DANIEL;
}

/** Cuántos mensajes de Belén no leyó Daniel. Si la tabla todavía no existe, 0. */
export async function contarSinLeer(): Promise<number> {
  try {
    return await prisma.fotofficeMensajeDeBelen.count({ where: { leidoAt: null, deQuien: "BELEN" } });
  } catch {
    return 0;
  }
}
