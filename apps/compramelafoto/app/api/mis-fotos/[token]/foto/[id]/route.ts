import sharp from "sharp";
import { NextRequest, NextResponse } from "next/server";
import { archivoEnAlta, fotosDelInvitado } from "@/lib/fiesta-gratis/mis-fotos";
import { getSignedDownloadUrl, readFromR2 } from "@/lib/r2-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Foto de un invitado: `?ver=1` la muestra liviana; sin eso, la descarga en alta. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await ctx.params;
  const datos = await fotosDelInvitado(token);
  const foto = datos?.fotos.find((f) => f.id === Number(id));
  const key = foto ? await archivoEnAlta(foto) : null;
  if (!foto || !key) return NextResponse.json({ error: "No encontramos esa foto" }, { status: 404 });

  if (req.nextUrl.searchParams.get("ver") === "1") {
    const liviana = await sharp(await readFromR2(key)).rotate().resize({ width: 900, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    return new NextResponse(new Uint8Array(liviana), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
    });
  }
  const res = NextResponse.redirect(await getSignedDownloadUrl(key, `foto-${foto.id}.jpg`), 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
