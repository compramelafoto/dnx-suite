import { NextRequest, NextResponse } from "next/server";
import { requireOwnedAgency } from "@/lib/agencies/owner-auth";
import { parseArgentinaDay } from "@/lib/agencies/daily-backup";
import { loadDailyBackupSummary } from "@/lib/agencies/daily-backup-query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?dia=AAAA-MM-DD: qué subió el equipo ese día, por álbum y fotógrafo, y en cuántas partes se baja. */
export async function GET(req: NextRequest) {
  const a = await requireOwnedAgency();
  if ("res" in a) return a.res;
  const range = parseArgentinaDay(req.nextUrl.searchParams.get("dia"));
  const albums = await loadDailyBackupSummary(a.agency, range);
  return NextResponse.json({ dia: range.dia, albums });
}
