import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { getAlbumCleanupConfig } from "@/lib/album-cleanup/config";
import { runAlbumCleanupCron } from "@/lib/album-cleanup/process-batch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

/** Deja de empezar trabajo 100 s antes del corte de Vercel, para cerrar en orden. */
const TIME_BUDGET_MS = (maxDuration - 100) * 1000;

const CLEANUP_BUILD_VERSION = "lotes-y-exclusion-escolar-v4";

/**
 * GET /api/cron/cleanup-expired-albums
 *
 * Pipeline por fases (ver lib/album-cleanup/):
 * - Día 30: isHidden
 * - Día 45+: cleanup PENDING → purga storage/metadata en lotes
 * - Los álbumes escolares se ocultan pero no se purgan (ver purge-rules.ts)
 * - Por defecto NO borra filas Photo/Album (ALBUM_CLEANUP_DESTRUCTIVE_DELETE=true para hard delete)
 */
export async function GET(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  console.info(`[album-cleanup] build-check ${CLEANUP_BUILD_VERSION}`);
  const config = getAlbumCleanupConfig();

  try {
    const result = await runAlbumCleanupCron(Date.now() + TIME_BUDGET_MS);
    return NextResponse.json({
      version: CLEANUP_BUILD_VERSION,
      destructiveDelete: config.destructiveDelete,
      ...result,
    });
  } catch (err: unknown) {
    console.error("[cleanup-expired-albums] fatal", err);
    return NextResponse.json(
      {
        ok: false,
        version: CLEANUP_BUILD_VERSION,
        destructiveDelete: config.destructiveDelete,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
