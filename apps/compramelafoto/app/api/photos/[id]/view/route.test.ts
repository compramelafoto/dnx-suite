import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Las vistas ya guardadas se entregan después de mirar los permisos de cada visitante. Vercel
 * guarda y reparte a cualquiera las respuestas marcadas como públicas, sin volver a preguntar:
 * por eso estas nunca pueden salir así.
 */

const ALBUM = 500;
const FOTO = 77;

const { base, leerDeR2, usuario } = vi.hoisted(() => ({
  base: {
    photo: { findUnique: vi.fn(), findFirst: vi.fn() },
    albumAccess: { findUnique: vi.fn() },
    hiddenAlbumGrant: { findUnique: vi.fn() },
    order: { findFirst: vi.fn() },
  },
  leerDeR2: vi.fn(),
  usuario: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: base,
  Role: { ADMIN: "ADMIN", PHOTOGRAPHER: "PHOTOGRAPHER", LAB_PHOTOGRAPHER: "LAB_PHOTOGRAPHER" },
  HiddenAlbumDeviceType: {},
}));
vi.mock("@/lib/auth", () => ({ getAuthUser: usuario }));
vi.mock("@/lib/r2-client", () => ({
  readFromR2: leerDeR2,
  readFromR2Detailed: vi.fn(),
  fileExistsInR2: vi.fn(async () => false),
  uploadToR2: vi.fn(),
  urlToR2Key: (url: string) => url,
}));

import { signHiddenAlbumGrantToken } from "@/lib/hidden-album-audit";
import { GET } from "./route";

function foto(cambios: Record<string, unknown> = {}, album: Record<string, unknown> = {}) {
  return {
    id: FOTO,
    albumId: ALBUM,
    userId: 1,
    isRemoved: false,
    previewUrl: null,
    originalKey: null,
    thumbWatermarkedKey: `photo-variants/${FOTO}/thumb_wm_v7-t1.jpg`,
    previewWatermarkedKey: `photo-variants/${FOTO}/preview_wm_v7-t1.jpg`,
    variantsStatus: "READY",
    album: {
      id: ALBUM,
      userId: 1,
      isTest: false,
      isPublic: true,
      isHidden: false,
      hiddenPhotosEnabled: false,
      createdAt: new Date("2026-06-01T12:00:00-03:00"),
      ...album,
    },
    ...cambios,
  };
}

function pedir(mode: "thumb" | "preview", permiso?: string) {
  const req = new NextRequest(`https://ejemplo.test/api/photos/${FOTO}/view?mode=${mode}`, {
    headers: permiso ? { cookie: `hidden_album_grant=${permiso}` } : {},
  });
  return GET(req, { params: Promise.resolve({ id: String(FOTO) }) });
}

const permisoFirmado = () =>
  signHiddenAlbumGrantToken("clave-de-prueba", "permiso1", ALBUM, Date.now() + 60_000);

function esperarQueNadieMasLaGuarde(res: Response) {
  const cache = res.headers.get("cache-control") ?? "";
  expect(cache).toMatch(/\bprivate\b/);
  expect(cache).not.toMatch(/\bpublic\b|s-maxage/);
}

beforeEach(() => {
  vi.stubEnv("PHOTO_VARIANTS_SERVE_PREGENERATED", "true");
  vi.stubEnv("HIDDEN_ALBUM_GRANT_SECRET", "clave-de-prueba");
  vi.spyOn(console, "info").mockImplementation(() => {});
  leerDeR2.mockResolvedValue(Buffer.from("vista guardada"));
  usuario.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("vistas guardadas de las fotos", () => {
  it.each(["thumb", "preview"] as const)("%s: entrega la guardada y sólo la guarda ese visitante", async (mode) => {
    base.photo.findUnique.mockResolvedValue(foto());
    const res = await pedir(mode);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("vista guardada");
    expect(leerDeR2).toHaveBeenCalledWith(`photo-variants/${FOTO}/${mode}_wm_v7-t1.jpg`);
    esperarQueNadieMasLaGuarde(res);
  });

  it("álbum con fotos ocultas: sin la selfie no se entrega", async () => {
    base.photo.findUnique.mockResolvedValue(foto({}, { hiddenPhotosEnabled: true }));
    const res = await pedir("preview");
    expect(res.status).toBe(403);
    expect(leerDeR2).not.toHaveBeenCalled();
  });

  it("álbum con fotos ocultas: con permiso se entrega, sin quedar para otros", async () => {
    base.photo.findUnique.mockResolvedValue(foto({}, { hiddenPhotosEnabled: true }));
    base.hiddenAlbumGrant.findUnique.mockResolvedValue({
      albumId: ALBUM,
      expiresAt: new Date(Date.now() + 60_000),
      isRevoked: false,
      allowedPhotoIds: [FOTO],
    });
    const res = await pedir("preview", permisoFirmado());
    expect(res.status).toBe(200);
    esperarQueNadieMasLaGuarde(res);
  });

  it("álbum con fotos ocultas: el permiso de otra foto no alcanza", async () => {
    base.photo.findUnique.mockResolvedValue(foto({}, { hiddenPhotosEnabled: true }));
    base.hiddenAlbumGrant.findUnique.mockResolvedValue({
      albumId: ALBUM,
      expiresAt: new Date(Date.now() + 60_000),
      isRevoked: false,
      allowedPhotoIds: [FOTO + 1],
    });
    const res = await pedir("preview", permisoFirmado());
    expect(res.status).toBe(403);
    expect(leerDeR2).not.toHaveBeenCalled();
  });

  it("foto retirada: no se entrega", async () => {
    base.photo.findUnique.mockResolvedValue(foto({ isRemoved: true }));
    const res = await pedir("thumb");
    expect(res.status).toBe(404);
    expect(leerDeR2).not.toHaveBeenCalled();
  });

  it("álbum oculto: un visitante no la recibe", async () => {
    base.photo.findUnique.mockResolvedValue(foto({}, { isHidden: true }));
    const res = await pedir("thumb");
    expect(res.status).toBe(404);
    expect(leerDeR2).not.toHaveBeenCalled();
  });
});
