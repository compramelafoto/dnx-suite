"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";

export type PublicAlbum = {
  id: number;
  title: string;
  publicSlug: string;
  photosCount: number;
  coverPhotoUrl: string | null;
  coverPhotoUrlFallback?: string | null;
  photographer: { name: string | null; companyName: string | null };
};

const MAX = 8;
const MIN_PHOTOS = 30;
const PER_PHOTOGRAPHER = 2;
const LOOKS_LIKE_TEST = /prueb|test|demo/i;

/** Álbumes con portada y fotos de verdad, sin pruebas, y variados (pocos por fotógrafo). */
export function pickShowcaseAlbums(list: PublicAlbum[]): PublicAlbum[] {
  const perPhotographer = new Map<string, number>();
  const picked: PublicAlbum[] = [];
  for (const a of list) {
    if (picked.length >= MAX) break;
    if (!a.coverPhotoUrl || a.photosCount < MIN_PHOTOS || LOOKS_LIKE_TEST.test(a.title)) continue;
    const key = a.photographer.companyName || a.photographer.name || String(a.id);
    const used = perPhotographer.get(key) ?? 0;
    if (used >= PER_PHOTOGRAPHER) continue;
    perPhotographer.set(key, used + 1);
    picked.push(a);
  }
  return picked;
}

/**
 * Portadas de álbumes reales (las mismas que muestra el home), para que el fotógrafo
 * de afuera vea cómo se ven las galerías. Si no hay portadas, no muestra nada.
 */
export default function IntlCoverGallery({ initialAlbums }: { initialAlbums?: PublicAlbum[] } = {}) {
  const [albums, setAlbums] = useState<PublicAlbum[] | null>(initialAlbums ?? null);

  useEffect(() => {
    if (initialAlbums) return;
    let mounted = true;
    fetch("/api/public/albums")
      .then((r) => (r.ok ? r.json() : []))
      .then((data: unknown) => {
        if (!mounted) return;
        const list = Array.isArray(data) ? (data as PublicAlbum[]) : [];
        setAlbums(pickShowcaseAlbums(list));
      })
      .catch(() => mounted && setAlbums([]));
    return () => {
      mounted = false;
    };
  }, [initialAlbums]);

  if (albums === null) {
    return (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6" aria-hidden>
        {Array.from({ length: MAX }).map((_, i) => (
          <div key={i} className="aspect-square animate-pulse rounded-3xl bg-[#ece7e1]" />
        ))}
      </div>
    );
  }
  if (albums.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
      {albums.map((album) => {
        const by = album.photographer.companyName || album.photographer.name;
        return (
          <Link
            key={album.id}
            href={`/a/${album.publicSlug}`}
            className="group relative block aspect-square overflow-hidden rounded-3xl border border-[#111827]/10 bg-[#f3f4f6] shadow-[0_12px_24px_rgba(17,24,39,0.06)]"
          >
            <Image
              src={album.coverPhotoUrl!}
              alt={album.title}
              fill
              sizes="(max-width: 768px) 50vw, 25vw"
              className="object-cover transition-transform duration-300 group-hover:scale-105"
              unoptimized={album.coverPhotoUrl!.startsWith("/uploads/")}
              onError={(e) => {
                const img = e.target as HTMLImageElement;
                if (album.coverPhotoUrlFallback && img.getAttribute("data-fallback-tried") !== "1") {
                  img.setAttribute("data-fallback-tried", "1");
                  img.src = album.coverPhotoUrlFallback;
                }
              }}
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-4 pb-3 pt-10">
              <p className="line-clamp-1 text-sm font-semibold text-white">{album.title}</p>
              {by ? <p className="line-clamp-1 text-xs text-white/75">{by}</p> : null}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
