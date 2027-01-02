import { NextRequest, NextResponse } from "next/server";
import { cookieDeExtension, DIAS_POR_EXTENSION, topePorFotoDelAlbum } from "@/lib/photo/tope-dias-por-foto";

export const runtime = "nodejs";

/**
 * POST /api/a/[id]/extender-fotos — el cliente extiende el plazo de sus fotos vencidas.
 * Sólo recuerda en su navegador que aceptó: el recargo lo calcula el cobro por la fecha de cada foto.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const albumId = Number((await params).id);
  if (!Number.isInteger(albumId) || !topePorFotoDelAlbum(albumId)) {
    return NextResponse.json({ error: "Este álbum no tiene un plazo por foto." }, { status: 404 });
  }
  const body = await req.json().catch(() => ({}));
  const extensiones = Number(body?.extensiones);
  if (!Number.isInteger(extensiones) || extensiones < 1 || extensiones > 99) {
    return NextResponse.json({ error: "Extensión inválida." }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(cookieDeExtension(albumId), String(extensiones), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DIAS_POR_EXTENSION * 24 * 60 * 60,
  });
  return res;
}
