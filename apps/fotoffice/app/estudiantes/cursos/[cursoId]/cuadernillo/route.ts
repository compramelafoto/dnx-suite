import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { cuadernilloParaCuenta } from "@/lib/registro-docente/material-estudiante";

// Armar el PDF por primera vez puede tardar (baja archivos de R2 y los compone).
export const maxDuration = 300;

const texto = (cuerpo: string, status: number) =>
  new NextResponse(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

const json = (cuerpo: { ok: true; url: string } | { ok: false; error: string }, status: number) =>
  NextResponse.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Cuadernillo en PDF del curso del estudiante (o de una sola clase con `?clase=<cid>`). La cuenta sale
 * de la sesión. Sin parámetros redirige (302) al PDF; con `?formato=json` responde `{ ok, url | error }`
 * para que el botón muestre el error en pantalla.
 */
export async function GET(req: Request, { params }: { params: Promise<{ cursoId: string }> }) {
  const buscado = new URL(req.url).searchParams;
  const enJson = buscado.get("formato") === "json";
  const user = await getAuthUser();
  if (!user) {
    const error = "Tenés que iniciar sesión.";
    return enJson ? json({ ok: false, error }, 401) : texto(error, 401);
  }
  const { cursoId } = await params;
  const resultado = await cuadernilloParaCuenta(user.id, cursoId, buscado.get("clase") || undefined);
  if (enJson) {
    return resultado.ok ? json({ ok: true, url: resultado.url }, 200) : json({ ok: false, error: resultado.error }, resultado.status);
  }
  if (!resultado.ok) return texto(resultado.error, resultado.status);
  return NextResponse.redirect(resultado.url, 302);
}
