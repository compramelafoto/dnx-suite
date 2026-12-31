import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ access: vi.fn(), detections: vi.fn() }));
vi.mock("@/lib/hidden-album-audit", () => ({ resolveHiddenAlbumVisitorAccess: m.access }));
vi.mock("@/lib/prisma", () => ({ prisma: { faceDetection: { findMany: m.detections } } }));

import { filterPublicAlbumPhotosForHiddenVisitor } from "./filter-public-album-photos";
import { resumenSoloMisFotos } from "./solo-mis-fotos";

const fotos = [1, 2, 3, 4].map((id) => ({ id, previewUrl: "", originalKey: `k${id}` }));
const visitante = { photographerBypassGrant: false, simulateClientView: false, grantCookieValue: "c" };

beforeEach(() => {
  vi.clearAllMocks();
  m.access.mockResolvedValue({ hasGrant: true, allowedPhotoIds: [1, 2, 3] });
  m.detections.mockResolvedValue([{ photoId: 2 }]);
});

describe("resumenSoloMisFotos", () => {
  it("se ofrece cuando hay fotos propias mezcladas con fotos sin rostro", () => {
    expect(resumenSoloMisFotos([1, 2, 3], [2])).toEqual({ disponible: true, propias: 1, total: 3 });
  });
  it("no se ofrece si no apareció en ninguna, para no dejar la grilla vacía", () => {
    expect(resumenSoloMisFotos([1, 2], []).disponible).toBe(false);
  });
  it("no se ofrece si ya son todas suyas", () => {
    expect(resumenSoloMisFotos([1, 2], [1, 2]).disponible).toBe(false);
  });
  it("no se ofrece sin selfie, y no cuenta fotos que no está viendo", () => {
    expect(resumenSoloMisFotos([1, 2], null).disponible).toBe(false);
    expect(resumenSoloMisFotos([1, 2], [9]).propias).toBe(0);
  });
});

describe("fotos reconocidas del visitante", () => {
  it("separa las que tienen su rostro de las que no tienen rostros", async () => {
    const r = await filterPublicAlbumPhotosForHiddenVisitor(7, true, fotos, visitante);
    expect(r.photos.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(r.recognizedPhotoIds).toEqual([2]);
    expect(m.detections.mock.calls[0][0].where.photoId).toEqual({ in: [1, 2, 3] });
  });
  it("no aplica en un álbum abierto, al fotógrafo ni antes de la selfie", async () => {
    const abierto = await filterPublicAlbumPhotosForHiddenVisitor(7, false, fotos, visitante);
    const dueno = await filterPublicAlbumPhotosForHiddenVisitor(7, true, fotos, { ...visitante, photographerBypassGrant: true });
    m.access.mockResolvedValue({ hasGrant: false, allowedPhotoIds: null });
    const sinSelfie = await filterPublicAlbumPhotosForHiddenVisitor(7, true, fotos, visitante);
    expect([abierto, dueno, sinSelfie].map((r) => r.recognizedPhotoIds)).toEqual([null, null, null]);
    expect(m.detections).not.toHaveBeenCalled();
  });
  it("si falla la consulta de rostros, el álbum se ve igual, sin el botón", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.detections.mockRejectedValue(new Error("db"));
    const r = await filterPublicAlbumPhotosForHiddenVisitor(7, true, fotos, visitante);
    expect(r.photos).toHaveLength(3);
    expect(r.recognizedPhotoIds).toBeNull();
  });
});
