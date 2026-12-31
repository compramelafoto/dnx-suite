import { NextResponse } from "next/server";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { cuadernilloDeLaDocente } from "@/lib/registro-docente/cuadernillo-servidor";
import { opcionesDesdeParametros } from "@/lib/registro-docente/exportar-opciones";

// Armar el PDF por primera vez puede tardar (baja archivos de R2 y los compone).
export const maxDuration = 300;

const texto = (cuerpo: string, status: number) =>
  new NextResponse(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

const json = (cuerpo: { ok: true; url: string } | { ok: false; error: string }, status: number) =>
  NextResponse.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Cuadernillo en PDF de la planificación (o de una sola clase con `?clase=<cid>`). Firma la descarga
 * recién al tocar el botón. Sin parámetros redirige (302) al PDF; con `?formato=json` responde
 * `{ ok, url | error }` para que el botón muestre el error en pantalla en vez de una página de texto.
 * Con `?estilo=…&incluir=…` (diálogo «Exportar a PDF») elige el estilo y las secciones.
 */
export async function GET(req: Request, { params }: { params: Promise<{ pid: string }> }) {
  const buscado = new URL(req.url).searchParams;
  const enJson = buscado.get("formato") === "json";
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) {
    const error = "No tenés acceso a este cuadernillo.";
    return enJson ? json({ ok: false, error }, 403) : texto(error, 403);
  }
  const { pid } = await params;
  const opciones = opcionesDesdeParametros(buscado) ?? undefined;
  const resultado = await cuadernilloDeLaDocente(ctx.workspaceId, pid, buscado.get("clase") || undefined, opciones);
  if (enJson) {
    return resultado.ok ? json({ ok: true, url: resultado.url }, 200) : json({ ok: false, error: resultado.error }, resultado.status);
  }
  if (!resultado.ok) return texto(resultado.error, resultado.status);
  return NextResponse.redirect(resultado.url, 302);
}
