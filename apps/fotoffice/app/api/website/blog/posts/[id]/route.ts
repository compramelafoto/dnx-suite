import { NextRequest, NextResponse } from "next/server";
import { parseRouteId, requireBlogEditorApi } from "@/lib/blog/access";
import { handleBlogApiError, idInvalido, validacionFallida } from "@/lib/blog/admin-errors";
import {
  deleteBlogPost,
  getBlogAdminPost,
  mapContentPostResponse,
  updateBlogPost,
} from "@/lib/blog/admin-queries";
import { validarCambioDeArticulo } from "@/lib/blog/articulos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteParams = { params: Promise<{ id: string }> };

const noEncontrado = () => NextResponse.json({ error: "Artículo no encontrado" }, { status: 404 });

export async function GET(_req: NextRequest, { params }: RouteParams) {
  const { ctx, response } = await requireBlogEditorApi();
  if (!ctx) return response;

  const postId = parseRouteId((await params).id);
  if (!postId) return idInvalido();

  try {
    const post = await getBlogAdminPost(ctx.workspace.id, postId);
    return post ? NextResponse.json({ post }) : noEncontrado();
  } catch (err) {
    return handleBlogApiError(err, "el artículo");
  }
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const { ctx, response } = await requireBlogEditorApi();
  if (!ctx) return response;

  const postId = parseRouteId((await params).id);
  if (!postId) return idInvalido();

  const v = validarCambioDeArticulo(await req.json().catch(() => ({})));
  if (!v.ok) return validacionFallida(v.error);

  try {
    const post = await updateBlogPost(ctx.workspace.id, postId, v.datos);
    return post ? NextResponse.json({ post: mapContentPostResponse(post) }) : noEncontrado();
  } catch (err) {
    return handleBlogApiError(err, "el artículo");
  }
}

export async function DELETE(_req: NextRequest, { params }: RouteParams) {
  const { ctx, response } = await requireBlogEditorApi();
  if (!ctx) return response;

  const postId = parseRouteId((await params).id);
  if (!postId) return idInvalido();

  try {
    const deleted = await deleteBlogPost(ctx.workspace.id, postId);
    return deleted ? NextResponse.json({ ok: true }) : noEncontrado();
  } catch (err) {
    return handleBlogApiError(err, "el artículo");
  }
}
