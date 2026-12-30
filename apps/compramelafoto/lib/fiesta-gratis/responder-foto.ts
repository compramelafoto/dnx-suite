import sharp from "sharp";
import { NextResponse } from "next/server";
import { getSignedDownloadUrl, readFromR2 } from "@/lib/r2-client";
import { archivoEnAlta, type FotoDelInvitado } from "./mis-fotos";

/** `ver`: la muestra liviana. Si no, la descarga en alta. El permiso lo controla quien llama. */
export async function responderFoto(foto: FotoDelInvitado | undefined, ver: boolean): Promise<NextResponse> {
  const key = foto ? await archivoEnAlta(foto) : null;
  if (!foto || !key) return NextResponse.json({ error: "No encontramos esa foto" }, { status: 404 });

  if (ver) {
    const liviana = await sharp(await readFromR2(key)).rotate().resize({ width: 900, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    return new NextResponse(new Uint8Array(liviana), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
    });
  }
  const res = NextResponse.redirect(await getSignedDownloadUrl(key, `foto-${foto.id}.jpg`), 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
