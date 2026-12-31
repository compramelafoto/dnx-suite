import { NextRequest, NextResponse } from "next/server";
import { Role } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  isPrintGiftEnabled,
  setPrintGiftEnabled,
} from "@/lib/album-packs/print-gift/print-gift-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AlbumParams = Promise<{ id: string }>;

/** El álbum, si es del fotógrafo (o cualquiera para un admin). */
async function findOwnedAlbum(params: AlbumParams) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER, Role.ADMIN]);
  if (error || !user) return { status: 401 as const };
  const albumId = Number.parseInt((await params).id, 10);
  if (!Number.isInteger(albumId)) return { status: 400 as const };
  const album = await prisma.album.findFirst({
    where: user.role === Role.ADMIN ? { id: albumId } : { id: albumId, userId: user.id },
    select: { id: true },
  });
  if (!album) return { status: 404 as const };
  return { status: 200 as const, albumId: album.id };
}

const ERRORS = { 400: "ID de álbum inválido", 401: "No autorizado", 404: "Álbum no encontrado" } as const;

/** «Con cualquier impresa, todas las fotos donde aparece van de regalo»: estado de la opción. */
export async function GET(_req: NextRequest, { params }: { params: AlbumParams }) {
  const found = await findOwnedAlbum(params);
  if (found.status !== 200) {
    return NextResponse.json({ error: ERRORS[found.status] }, { status: found.status });
  }
  return NextResponse.json({ enabled: await isPrintGiftEnabled(found.albumId) });
}

/** Enciende o apaga la opción. Body: `{ enabled: boolean }`. */
export async function PUT(req: NextRequest, { params }: { params: AlbumParams }) {
  const found = await findOwnedAlbum(params);
  if (found.status !== 200) {
    return NextResponse.json({ error: ERRORS[found.status] }, { status: found.status });
  }
  const body = await req.json().catch(() => null);
  if (typeof body?.enabled !== "boolean") {
    return NextResponse.json({ error: "Falta indicar si la opción va encendida." }, { status: 400 });
  }
  try {
    await setPrintGiftEnabled(found.albumId, body.enabled);
    return NextResponse.json({ enabled: body.enabled });
  } catch (err) {
    console.error("[print-gift] no se pudo guardar la opción", { albumId: found.albumId, err });
    return NextResponse.json(
      { error: "No pudimos guardar la opción. Intentá de nuevo." },
      { status: 500 }
    );
  }
}
