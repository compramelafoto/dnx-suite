import { NextRequest, NextResponse } from "next/server";
import { prisma, Role } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { cargarVisitasAlbum, diasPedidos } from "@/lib/albums/cargar-visitas-album";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/dashboard/albums/[id]/visitas?dias=7|30|90 — sólo el dueño del álbum o ADMIN. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER, Role.ADMIN]);
    if (error || !user) {
      return NextResponse.json({ error: error || "No autorizado" }, { status: 401 });
    }
    const albumId = parseInt((await params).id, 10);
    if (!Number.isFinite(albumId)) {
      return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    }
    const { status, body } = await cargarVisitasAlbum(prisma, {
      albumId,
      user,
      dias: diasPedidos(req.nextUrl.searchParams.get("dias")),
      ahora: new Date(),
    });
    return NextResponse.json(body, { status });
  } catch (err) {
    console.error("Error en GET /api/dashboard/albums/[id]/visitas:", err);
    return NextResponse.json({ error: "No pudimos cargar las visitas" }, { status: 500 });
  }
}
