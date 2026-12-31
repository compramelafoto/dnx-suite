import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { urlMaterialParaCuenta } from "@/lib/registro-docente/material-estudiante";

const texto = (cuerpo: string, status: number) =>
  new NextResponse(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * Material de estudio de un curso del estudiante. Firma la descarga recién al tocar el enlace y la
 * cuenta sale siempre de la sesión: si el material no es de un curso vigente suyo, responde 404.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ mid: string }> }) {
  const user = await getAuthUser();
  if (!user) return texto("Tenés que iniciar sesión.", 401);
  const { mid } = await params;
  const url = await urlMaterialParaCuenta(user.id, mid);
  if (!url) return texto("Ese material no está disponible.", 404);
  return NextResponse.redirect(url, 302);
}
