import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  listos: vi.fn(), invitados: vi.fn(), reservar: vi.fn(), devolver: vi.fn(), detecciones: vi.fn(),
  avisadas: vi.fn(), guardar: vi.fn(), borrar: vi.fn(), buscar: vi.fn(), correo: vi.fn(),
  invitado: vi.fn(), album: vi.fn(), ajustes: vi.fn(), fotos: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    albumInterest: { findMany: m.invitados, updateMany: m.reservar, update: m.devolver, findFirst: m.invitado },
    faceDetection: { findMany: m.detecciones },
    faceMatchEvent: { findMany: m.avisadas, createMany: m.guardar, deleteMany: m.borrar },
    albumSalesSettings: { findUnique: m.ajustes },
    photo: { findMany: m.fotos },
    album: { findFirst: m.album },
  },
}));
vi.mock("@/lib/analysis/album-analysis-readiness", () => ({ getAlbumsReadiness: m.listos }));
vi.mock("@/lib/faces/rekognition", () => ({ searchFacesByFaceId: m.buscar }));
vi.mock("@/lib/email", () => ({ sendEmail: m.correo }));
vi.mock("@/lib/r2-client", () => ({ fileExistsInR2: vi.fn() }));
vi.mock("@/lib/digital-delivery-r2-key", () => ({ digitalDeliveryOriginalR2KeyCandidates: vi.fn() }));

import { avisarFiestasGratis } from "./avisos";
import { fotosDelInvitado, fotosParaEtiquetar } from "./mis-fotos";
import { FOTOS_GRATIS_INVITADOS } from "./regla";
import { generateFacePhotosToken } from "@/lib/face-matching/face-photos-token";

const lastPhotoAt = new Date("2026-12-28T12:00:00Z");
beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.listos.mockResolvedValue(new Map([[2047, { albumId: 2047, ready: true, lastPhotoAt }]]));
  m.invitados.mockResolvedValue([
    { id: 5, email: "juana@example.com", name: "Juana", firstName: null, faceId: "selfie", lastNotifiedAt: null, album: { title: "XV" } },
  ]);
  m.reservar.mockResolvedValue({ count: 1 });
  m.buscar.mockResolvedValue([{ rekognitionFaceId: "a", similarity: 99 }, { rekognitionFaceId: "b", similarity: 95 }]);
  m.detecciones.mockResolvedValue([
    { id: 1, photoId: 10, rekognitionFaceId: "a" },
    { id: 2, photoId: 11, rekognitionFaceId: "b" },
  ]);
  m.avisadas.mockResolvedValue([]);
  m.correo.mockResolvedValue({ success: true });
});

describe("avisarFiestasGratis", () => {
  it("manda un solo correo, sin hablar de comprar, y habilita esas fotos", async () => {
    expect(await avisarFiestasGratis([2047])).toEqual({ revisados: 1, avisados: 1, errores: 0 });
    const c = m.correo.mock.calls[0][0];
    expect(c.to).toBe("juana@example.com");
    expect(c.html).toContain("/mis-fotos/");
    expect(c.html + c.text + c.subject).not.toMatch(/compr[aá]r/i);
    expect(m.guardar.mock.calls[0][0].data.map((d: { photoId: number }) => d.photoId)).toEqual([10, 11]);
  });
  it("no escribe si no aparece, si ya se le avisó de esas fotos o si otra vuelta lo tomó", async () => {
    m.detecciones.mockResolvedValueOnce([]);
    await avisarFiestasGratis([2047]);
    m.avisadas.mockResolvedValueOnce([{ photoId: 10 }, { photoId: 11 }]);
    await avisarFiestasGratis([2047]);
    m.reservar.mockResolvedValueOnce({ count: 0 });
    await avisarFiestasGratis([2047]);
    expect(m.correo).not.toHaveBeenCalled();
  });
  it("espera a que el álbum esté listo", async () => {
    m.listos.mockResolvedValue(new Map([[2047, { albumId: 2047, ready: false, lastPhotoAt }]]));
    await avisarFiestasGratis([2047]);
    expect(m.invitados).not.toHaveBeenCalled();
  });
  it("si el correo falla, deshace todo para reintentar", async () => {
    m.correo.mockResolvedValue({ success: false, error: "x" });
    expect((await avisarFiestasGratis([2047])).errores).toBe(1);
    expect(m.borrar).toHaveBeenCalled();
    expect(m.devolver.mock.calls[0][0].data).toEqual({ lastNotifiedAt: null });
  });
});

describe("fotosDelInvitado", () => {
  it("rechaza un enlace inventado y un álbum que no regala fotos", async () => {
    expect(await fotosDelInvitado("cualquiera")).toBeNull();
    m.invitado.mockResolvedValue({ album: { title: "XV", deletedAt: null } });
    m.ajustes.mockResolvedValue({ allowedCapabilities: ["DIGITAL_SALES"] });
    expect(await fotosDelInvitado(generateFacePhotosToken(5, 2047))).toBeNull();
    expect(m.fotos).not.toHaveBeenCalled();
  });
  it("pide sólo las fotos avisadas a esa persona", async () => {
    m.invitado.mockResolvedValue({ album: { title: "XV", deletedAt: null } });
    m.ajustes.mockResolvedValue({ allowedCapabilities: [FOTOS_GRATIS_INVITADOS] });
    m.fotos.mockResolvedValue([]);
    await fotosDelInvitado(generateFacePhotosToken(5, 2047));
    expect(m.fotos.mock.calls[0][0].where).toMatchObject({
      albumId: 2047,
      isRemoved: false,
      faceMatchEvents: { some: { albumInterestId: 5, notifiedAt: { not: null } } },
    });
  });
});

describe("fotosParaEtiquetar", () => {
  it("sólo responde al dueño del álbum", async () => {
    m.album.mockResolvedValue(null);
    expect(await fotosParaEtiquetar(2047, 1)).toBeNull();
    expect(m.album.mock.calls[0][0].where).toMatchObject({ id: 2047, userId: 1 });
    expect(m.fotos).not.toHaveBeenCalled();
  });
  it("junta los usuarios de cada foto y nombra a quien no lo dejó", async () => {
    m.album.mockResolvedValue({ title: "XV" });
    const p = (instagram: string | null, name: string) => ({ albumInterest: { instagram, name, lastName: null } });
    m.fotos.mockResolvedValue([
      { id: 1, originalKey: "a", previewUrl: "b", faceMatchEvents: [p("juana", "Juana"), p("juana", "Juana"), p(null, "Pedro")] },
    ]);
    const datos = await fotosParaEtiquetar(2047, 79);
    expect(datos?.fotos[0]).toMatchObject({ usuarios: ["juana"], sinInstagram: ["Pedro"] });
  });
});
