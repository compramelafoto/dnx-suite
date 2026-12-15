import { NextResponse } from "next/server";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { urlDeMaterial } from "@/lib/registro-docente/plan-servidor";

const texto = (cuerpo: string, status: number) =>
  new NextResponse(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * «Ver» un material de la planificación: firma el enlace recién al tocarlo (vence a los 15 min),
 * así una pantalla abierta hace rato no queda con enlaces vencidos. Sólo materiales del espacio.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ mid: string }> }) {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return texto("No tenés acceso a este material.", 403);
  const { mid } = await params;
  const url = await urlDeMaterial(ctx.workspaceId, mid);
  if (!url) return texto("Ese material ya no existe.", 404);
  return NextResponse.redirect(url, 302);
}
