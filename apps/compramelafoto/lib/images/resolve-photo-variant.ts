import { NextResponse } from "next/server";
import { readFromR2 } from "@/lib/r2-client";
import {
  isCurrentWatermarkVariantKey,
  isHighQualityVariantKey,
  isServePregeneratedVariantsEnabled,
} from "@/lib/images/photo-variant-config";

export type PhotoVariantRow = {
  thumbWatermarkedKey?: string | null;
  previewWatermarkedKey?: string | null;
};

export function getPregeneratedKeyForMode(
  photo: PhotoVariantRow,
  mode: "thumb" | "preview"
): string | null {
  const key =
    mode === "thumb" ? photo.thumbWatermarkedKey?.trim() : photo.previewWatermarkedKey?.trim();
  return key || null;
}

/**
 * Siempre `private`: el permiso se mira por visitante (álbum oculto, selfie, foto retirada) y Vercel
 * guarda y reparte a cualquiera lo que sale como `public`. Una hora alcanza para no volver a pedir
 * la foto mientras se recorre el álbum, y una foto retirada deja de verse, a más tardar, en ese plazo.
 */
const PREGENERATED_CACHE_CONTROL = "private, max-age=3600";

export async function servePregeneratedVariantResponse(
  r2Key: string,
  mode: "thumb" | "preview"
): Promise<NextResponse> {
  const buffer = await readFromR2(r2Key);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": PREGENERATED_CACHE_CONTROL,
      "X-Photo-Variant": mode,
      "X-Photo-Variant-Source": "pregenerated",
    },
  });
}

export async function tryServePregeneratedVariant(params: {
  photo: PhotoVariantRow;
  mode: "thumb" | "preview";
  /** Álbum de los nuevos: una vista guardada con la calidad baja no se sirve, se dibuja nítida. */
  requireHighQuality?: boolean;
  /** Hay álbumes donde las vistas con la marca anterior se redibujan. */
  albumId?: number | null;
}): Promise<NextResponse | null> {
  if (!isServePregeneratedVariantsEnabled()) {
    return null;
  }
  const key = getPregeneratedKeyForMode(params.photo, params.mode);
  // Una vista guardada con la marca vieja (letras como cuadraditos) no se sirve: se dibuja de nuevo.
  if (!key || !isCurrentWatermarkVariantKey(key, params.albumId)) {
    return null;
  }
  if (params.requireHighQuality && !isHighQualityVariantKey(key)) {
    return null;
  }
  try {
    return await servePregeneratedVariantResponse(key, params.mode);
  } catch (err) {
    console.warn("[photo-variant] pregenerated_read_failed", {
      mode: params.mode,
      key,
      err,
    });
    return null;
  }
}
