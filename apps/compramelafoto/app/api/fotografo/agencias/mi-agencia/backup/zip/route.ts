import { NextRequest, NextResponse } from "next/server";
import { requireOwnedAgency } from "@/lib/agencies/owner-auth";
import { fotosDeLaParteDelBackup, nombreDelZipDelBackup, parseArgentinaDay } from "@/lib/agencies/daily-backup";
import { loadDailyBackupAlbum } from "@/lib/agencies/daily-backup-query";
import { armarPartes, leerNumeroDeParte } from "@/lib/albums/originales/originales";
import { lectorDeOriginalesDelAlbum } from "@/lib/albums/originales/cargar-originales";
import { streamOriginalesZip } from "@/lib/albums/originales/stream-originales-zip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Una parte son cientos de MB y el ritmo lo pone la conexión de quien baja: tope máximo.
export const maxDuration = 800;

/** GET ?dia=&albumId=&parte=: ZIP con los originales del día, una carpeta por fotógrafo. Solo el dueño de la agencia. */
export async function GET(req: NextRequest) {
  const a = await requireOwnedAgency();
  if ("res" in a) return a.res;
  const sp = req.nextUrl.searchParams;
  const albumId = Number(sp.get("albumId"));
  if (!Number.isInteger(albumId) || albumId <= 0) {
    return NextResponse.json({ error: "Álbum inválido" }, { status: 400 });
  }
  const range = parseArgentinaDay(sp.get("dia"));
  const data = await loadDailyBackupAlbum(a.agency, range, albumId);
  if (!data) return NextResponse.json({ error: "Ese álbum no es de tu agencia" }, { status: 404 });

  const totalPartes = armarPartes(data.fotos.length).length;
  if (totalPartes === 0) return NextResponse.json({ error: "Ese día no se subieron fotos a este álbum" }, { status: 404 });
  const parte = leerNumeroDeParte(sp.get("parte"), totalPartes);
  if (parte == null) return NextResponse.json({ error: `Parte inválida (1 a ${totalPartes})` }, { status: 400 });

  return streamOriginalesZip(
    fotosDeLaParteDelBackup(data.fotos, parte, data.nameOf),
    nombreDelZipDelBackup(data.album.title, range.dia, parte, totalPartes),
    lectorDeOriginalesDelAlbum(albumId)
  );
}
