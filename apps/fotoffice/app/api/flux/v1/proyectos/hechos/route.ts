import { autorizarFlux, falloFlux, leerJson, MENSAJES_FLUX, respuestaJson } from "@/lib/galerias/flux";
import { avanzarPorFlux } from "@/lib/proyectos/avance-automatico";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DNX FLUX avisa que terminó un paso de un trabajo: `{ "proyectoId": "…", "hecho": "BACKUP_TERMINADO" | "FOTOS_SUBIDAS" }`.
 * Si el circuito del trabajo tiene esa regla, avanza solo (una sola vez por hecho). Responde `{ ok, movido }`.
 */
export async function POST(request: Request) {
  const a = await autorizarFlux(request);
  if ("respuesta" in a) return a.respuesta;
  const cuerpo = await leerJson(request);
  if (!cuerpo) return falloFlux(MENSAJES_FLUX.datos, 400);
  try {
    const r = await avanzarPorFlux(a.ctx.workspaceId, cuerpo.proyectoId, cuerpo.hecho);
    if (!r.ok) return falloFlux(r.error, r.status);
    return respuestaJson({ ok: true, movido: r.movido });
  } catch {
    return falloFlux(MENSAJES_FLUX.error, 503);
  }
}
