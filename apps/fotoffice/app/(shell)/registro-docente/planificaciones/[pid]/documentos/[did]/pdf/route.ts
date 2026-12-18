import { getAuthUser } from "@/lib/auth";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { pdfDeDocumento } from "@/lib/registro-docente/documento-pdf-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Baja el logo de R2 y compone el PDF.
export const maxDuration = 60;

const noEncontrado = () => new Response("No encontramos el documento.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * PDF de un documento para imprimir: `?version=A|B|C|D|todas`, `&clave=1` para la clave de respuestas
 * y `&curso=<id>` para completar escuela, curso y logo. Todo error de acceso es el mismo 404.
 */
export async function GET(req: Request, { params }: { params: Promise<{ pid: string; did: string }> }) {
  try {
    const ctx = await contextoRegistro("MANAGE");
    if (!ctx) return noEncontrado();
    const { pid, did } = await params;
    if (!pid || !did || pid.length > 64 || did.length > 64) return noEncontrado();
    const q = new URL(req.url).searchParams;
    const usuario = await getAuthUser();
    const r = await pdfDeDocumento({
      workspaceId: ctx.workspaceId,
      docente: usuario?.name?.trim() || null,
      planificacionId: pid,
      documentoId: did,
      version: q.get("version"),
      conClave: q.get("clave") === "1",
      cursoId: q.get("curso") || null,
    });
    if (!r) return noEncontrado();
    return new Response(Buffer.from(r.bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(r.bytes.byteLength),
        // El nombre sale de `nombreArchivoDocumento`: sólo ASCII sin espacios.
        "Content-Disposition": `attachment; filename="${r.nombre}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return noEncontrado();
  }
}
