import { NextRequest, NextResponse } from "next/server";
import { parseContentPostStatusFilter, parseContentPostTypeFilter } from "@repo/content";
import { requireBlogEditorApi } from "@/lib/blog/access";
import { handleBlogApiError, validacionFallida } from "@/lib/blog/admin-errors";
import { createBlogPost, listBlogAdminPosts, mapContentPostResponse } from "@/lib/blog/admin-queries";
import { validarArticuloNuevo } from "@/lib/blog/articulos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — los artículos del blog de la institución activa, con filtros de estado, tipo y texto. */
export async function GET(req: NextRequest) {
  const { ctx, response } = await requireBlogEditorApi();
  if (!ctx) return response;

  const { searchParams } = new URL(req.url);
  try {
    const posts = await listBlogAdminPosts(ctx.workspace.id, {
      status: parseContentPostStatusFilter(searchParams.get("status")),
      type: parseContentPostTypeFilter(searchParams.get("type")),
      q: searchParams.get("q"),
    });
    return NextResponse.json({ posts });
  } catch (err) {
    return handleBlogApiError(err, "los artículos");
  }
}

/** POST — crea un artículo. El autor es opcional: el primer artículo puede salir sin autores cargados. */
export async function POST(req: NextRequest) {
  const { ctx, response } = await requireBlogEditorApi();
  if (!ctx) return response;

  const v = validarArticuloNuevo(await req.json().catch(() => ({})));
  if (!v.ok) return validacionFallida(v.error);

  try {
    const post = await createBlogPost(ctx.workspace.id, v.datos);
    return NextResponse.json({ post: mapContentPostResponse(post) }, { status: 201 });
  } catch (err) {
    return handleBlogApiError(err, "el artículo");
  }
}
