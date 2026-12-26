import { contextoDeProyectos } from "@/lib/proyectos/contexto";
import { ajustesEncendidos } from "@/lib/tarjetas/armar";
import { vistaPreviaDeHoja } from "@/lib/tarjetas/aprobar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Vista previa de una hoja de tarjetas (1 a 5). `?v=` es la versión del armado: con cada cambio, otra dirección. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; hoja: string }> }) {
  const { id, hoja } = await params;
  const ctx = await contextoDeProyectos("ver");
  if (!ctx || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || !/^[1-5]$/.test(hoja)) return new Response(null, { status: 404 });
  try {
    const jpg = (await ajustesEncendidos(ctx.workspaceId)) ? await vistaPreviaDeHoja(ctx.workspaceId, id, Number(hoja)) : null;
    if (!jpg) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    console.error("[tarjetas] no se pudo dibujar una vista previa", { proyectoId: id, error: e instanceof Error ? e.message : "desconocido" });
    return new Response(null, { status: 500 });
  }
}
