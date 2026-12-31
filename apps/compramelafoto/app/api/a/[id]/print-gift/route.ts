import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { HIDDEN_ALBUM_GRANT_COOKIE, readHiddenAlbumGuestId } from "@/lib/hidden-album-audit";
import { isPrintGiftEnabled } from "@/lib/album-packs/print-gift/print-gift-config";
import { findBuyerHiddenGrant } from "@/lib/album-packs/print-gift/apply-print-gift-to-order";
import { parsePhotoIdList } from "@/lib/album-packs/print-gift/print-gift-rules";
import { savePrintGiftFace } from "@/lib/album-packs/print-gift/save-print-gift-face";
import { GrowingPackFaceError } from "@/lib/album-packs/growing-pack/save-growing-pack-face";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteParams = Promise<{ id: string }>;

async function parseAlbumId(params: RouteParams): Promise<number | null> {
  const albumId = Number.parseInt((await params).id, 10);
  return Number.isInteger(albumId) && albumId > 0 ? albumId : null;
}

/**
 * GET: ¿el álbum regala todas las fotos donde aparece con cualquier impresa?
 * `hasHiddenSelfie`: ya se verificó con selfie en el álbum oculto (esas fotos van de regalo
 * aunque no suba otra selfie en la compra).
 */
export async function GET(req: NextRequest, { params }: { params: RouteParams }) {
  const albumId = await parseAlbumId(params);
  if (albumId == null) return NextResponse.json({ enabled: false });
  try {
    if (!(await isPrintGiftEnabled(albumId))) return NextResponse.json({ enabled: false });
    const user = await getAuthUser();
    const grant = await findBuyerHiddenGrant(albumId, {
      grantCookie: req.cookies.get(HIDDEN_ALBUM_GRANT_COOKIE)?.value ?? null,
      guestId: readHiddenAlbumGuestId(req),
      userId: user?.id ?? null,
    });
    return NextResponse.json({
      enabled: true,
      hasHiddenSelfie: grant != null && parsePhotoIdList(grant.allowedPhotoIds).length > 0,
    });
  } catch (err) {
    console.error("[print-gift] GET", err);
    return NextResponse.json({ enabled: false });
  }
}

/**
 * POST: guarda la selfie del comprador (con permiso explícito `consent=1`) y devuelve la llave
 * que la pantalla de compra manda al crear el pedido (`printGiftFaceKey`).
 */
export async function POST(req: NextRequest, { params }: { params: RouteParams }) {
  const albumId = await parseAlbumId(params);
  if (albumId == null) {
    return NextResponse.json({ error: "Álbum inválido." }, { status: 400 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = checkRateLimit({ key: `print-gift-face:${ip}`, limit: 10, windowMs: 60 * 1000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos. Intentá de nuevo en un minuto." },
      { status: 429 }
    );
  }
  try {
    const form = await req.formData();
    if (String(form.get("consent") ?? "") !== "1") {
      return NextResponse.json(
        { error: "Falta tu permiso para guardar la selfie." },
        { status: 400 }
      );
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Falta la selfie." }, { status: 400 });
    }
    const { key } = await savePrintGiftFace({ albumId, file });
    return NextResponse.json({ ok: true, key });
  } catch (err) {
    if (err instanceof GrowingPackFaceError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[print-gift] POST", err);
    return NextResponse.json(
      { error: "No pudimos guardar tu selfie. Intentá de nuevo." },
      { status: 500 }
    );
  }
}
