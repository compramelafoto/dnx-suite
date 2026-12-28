import archiver from "archiver";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import { fotosDelInvitado } from "@/lib/fiesta-gratis/mis-fotos";
import { readDigitalDeliveryBuffer } from "@/lib/digital-delivery-r2-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Todas las fotos del invitado en un solo archivo comprimido, leídas de a una. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const datos = await fotosDelInvitado((await ctx.params).token);
  if (!datos?.fotos.length) return NextResponse.json({ error: "No encontramos tus fotos" }, { status: 404 });

  async function* archivos() {
    for (const foto of datos!.fotos) {
      try {
        yield { nombre: `foto-${foto.id}.jpg`, buffer: (await readDigitalDeliveryBuffer(foto)).buffer };
      } catch (err) {
        console.error("[fiesta-gratis] foto sin archivo:", { photoId: foto.id, error: String(err) });
      }
    }
  }

  const zip = archiver("zip", { store: true });
  void (async () => {
    try {
      for await (const a of archivos()) {
        const agregado = new Promise<void>((ok) => zip.once("entry", () => ok()));
        zip.append(a.buffer, { name: a.nombre });
        await agregado;
      }
      await zip.finalize();
    } catch (err) {
      zip.destroy(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  return new Response(Readable.toWeb(zip) as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="mis-fotos.zip"',
      "Cache-Control": "no-store",
    },
  });
}
