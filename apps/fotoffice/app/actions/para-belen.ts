"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@repo/db";
import { getAuthUser } from "@/lib/auth";
import { quienVe } from "@/lib/para-belen/mensajes";
import { armarRespuesta } from "@/lib/para-belen/respuestas";

/**
 * Guarda lo que Belén le contesta a Daniel desde el cartel de amor. Sólo pueden mandar Belén y
 * Daniel (probando); el usuario sale de la sesión, nunca del argumento.
 */
export async function responderAmorAction(entrada: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await getAuthUser();
  const quien = quienVe(user?.email);
  if (!user || !quien) return { ok: false, error: "No se pudo mandar." };
  const armado = armarRespuesta(entrada);
  if (!armado.ok) return armado;
  try {
    await prisma.fotofficeMensajeDeBelen.create({
      data: { userId: user.id, deQuien: quien === "belen" ? "BELEN" : "PRUEBA", ...armado.datos },
    });
  } catch (e) {
    console.error("[para-belen] no se pudo guardar la respuesta", e);
    return { ok: false, error: "No se pudo mandar. Probá de nuevo en un ratito." };
  }
  revalidatePath("/admin");
  revalidatePath("/admin/mensajes-de-belen");
  return { ok: true };
}
