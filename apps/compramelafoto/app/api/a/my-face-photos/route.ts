import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyFacePhotosToken } from "@/lib/face-matching/face-photos-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/a/my-face-photos?t=TOKEN
 * Devuelve los IDs de fotos que coinciden con el rostro del interesado (token del email)
 */
export async function GET(req: NextRequest) {
  try {
    const t = req.nextUrl.searchParams.get("t");
    if (!t) {
      return NextResponse.json({ error: "Token requerido" }, { status: 400 });
    }

    const parsed = verifyFacePhotosToken(t);
    if (!parsed) {
      return NextResponse.json({ error: "Token inválido o expirado" }, { status: 401 });
    }

    const { interestId, albumId } = parsed;

    // Verificar que el interesado existe y pertenece al álbum
    const interest = await prisma.albumInterest.findFirst({
      where: {
        id: interestId,
        albumId,
        biometricDeletedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true },
    });

    if (!interest) {
      return NextResponse.json({ error: "Acceso no válido" }, { status: 403 });
    }

    // Obtener photoIds de FaceMatchEvent para este interesado en este álbum
    const matches = await prisma.faceMatchEvent.findMany({
      where: {
        albumInterestId: interestId,
        photo: {
          albumId,
          isRemoved: false,
        },
      },
      select: { photoId: true },
    });

    const photoIds = [...new Set(matches.map((m) => m.photoId))];

    return NextResponse.json({ photoIds });
  } catch (err: any) {
    console.error("Error en my-face-photos:", err);
    return NextResponse.json(
      { error: "Error obteniendo fotos" },
      { status: 500 }
    );
  }
}
