import { NextResponse } from "next/server";
import { contextoCapacitaciones } from "@/lib/capacitaciones/acceso";
import { claveDeArchivo, tipoDeArchivo } from "@/lib/capacitaciones/catalogo";
import { flujoDeArchivo, urlDeLecturaArchivo } from "@/lib/carpetas/almacen";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PRIVADO = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;

/**
 * Un material de Capacitaciones. La página (`index.html`) se entrega desde acá, así las rutas
 * relativas que pide (`audio/v01.mp3`) vuelven a pasar por esta guarda; el resto de los archivos
 * redirige a una URL firmada del R2 privado, que el navegador puede pedir por partes (audio).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; ruta?: string[] }> }) {
  const ctx = await contextoCapacitaciones();
  if (!ctx) return NextResponse.json({ error: "no encontrado" }, { status: 404, headers: PRIVADO });
  const { slug, ruta = [] } = await params;

  // Sin archivo: a la página con su nombre, para que las rutas relativas resuelvan bien.
  if (ruta.length === 0) {
    return NextResponse.redirect(new URL(`/capacitaciones/ver/${encodeURIComponent(slug)}/index.html`, _request.url), { status: 302, headers: PRIVADO });
  }
  const clave = claveDeArchivo(ctx.workspaceId, slug, ruta);
  if (!clave) return NextResponse.json({ error: "no encontrado" }, { status: 404, headers: PRIVADO });

  const tipo = tipoDeArchivo(clave);
  if (tipo.startsWith("text/html")) {
    const flujo = await flujoDeArchivo(clave);
    if (!flujo) return NextResponse.json({ error: "no encontrado" }, { status: 404, headers: PRIVADO });
    const partes: Uint8Array[] = [];
    for await (const p of flujo) partes.push(p);
    return new Response(Buffer.concat(partes), {
      status: 200,
      headers: {
        ...PRIVADO,
        "Content-Type": tipo,
        "Content-Security-Policy": "frame-ancestors 'self'",
        "Referrer-Policy": "same-origin",
      },
    });
  }
  const url = await urlDeLecturaArchivo(clave, ruta[ruta.length - 1], "ver");
  return NextResponse.redirect(url, { status: 302, headers: PRIVADO });
}
