import { beforeEach, describe, expect, it, vi } from "vitest";

type Galeria = { id: string; workspaceId: string; status: string; coverFotoId: string | null; coverUploadKey: string | null; musicKey: string | null };

const H = vi.hoisted(() => ({
  galerias: [] as Galeria[],
  tamano: vi.fn(), leer: vi.fn(), guardar: vi.fn(), borrar: vi.fn(), subidaPortada: vi.fn(), subidaMusica: vi.fn(), variantes: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("./almacen", () => ({
  tamanoDeObjeto: H.tamano, leerObjeto: H.leer, guardarObjeto: H.guardar, borrarObjetoFoto: H.borrar,
  urlDeSubidaPortada: H.subidaPortada, urlDeSubidaMusica: H.subidaMusica,
}));
vi.mock("./procesar", () => {
  class FotoNoProcesable extends Error {
    constructor(m: string, readonly definitivo: boolean) { super(m); }
  }
  return { FotoNoProcesable, generarVariantes: H.variantes };
});
vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeGaleria: {
      findFirst: async ({ where }: { where: { id: string; workspaceId: string } }) =>
        (() => { const g = H.galerias.find((x) => x.id === where.id && x.workspaceId === where.workspaceId); return g ? { ...g } : null; })(),
      updateMany: async ({ where, data }: { where: { id: string; workspaceId: string }; data: Record<string, unknown> }) => {
        const hits = H.galerias.filter((g) => g.id === where.id && g.workspaceId === where.workspaceId);
        hits.forEach((h) => Object.assign(h, data));
        return { count: hits.length };
      },
    },
  },
}));

const P = await import("./portada-y-musica");
const ctx = (over: Record<string, unknown> = {}) => ({ workspaceId: "ws1", userId: 1, userLabel: "Ana", role: "WORKSPACE_ADMIN", ...over }) as never;
const MB = 1024 * 1024;

beforeEach(() => {
  H.galerias = [
    { id: "g1", workspaceId: "ws1", status: "BORRADOR", coverFotoId: "f1", coverUploadKey: null, musicKey: null },
    { id: "g2", workspaceId: "ws2", status: "BORRADOR", coverFotoId: null, coverUploadKey: null, musicKey: null },
  ];
  for (const m of [H.tamano, H.leer, H.guardar, H.borrar, H.subidaPortada, H.subidaMusica, H.variantes]) m.mockReset();
  H.subidaPortada.mockResolvedValue("https://put-portada");
  H.subidaMusica.mockResolvedValue("https://put-musica");
  H.borrar.mockResolvedValue(undefined);
  H.guardar.mockResolvedValue(undefined);
  H.leer.mockResolvedValue(Buffer.from("x"));
  H.variantes.mockResolvedValue({ vista: Buffer.from("v"), mini: Buffer.from("m"), width: 400, height: 600 });
});

describe("pedirSubidaMusica", () => {
  it("sólo MP3", async () => {
    expect(await P.pedirSubidaMusica(ctx(), "g1", { tipo: "audio/wav", tamano: 1000 })).toEqual({ ok: false, error: "La música tiene que ser un MP3." });
    expect(H.subidaMusica).not.toHaveBeenCalled();
  });
  it("hasta 20 MB", async () => {
    expect(await P.pedirSubidaMusica(ctx(), "g1", { tipo: "audio/mpeg", tamano: 21 * MB })).toEqual({ ok: false, error: "La música puede pesar hasta 20 MB." });
    expect((await P.pedirSubidaMusica(ctx(), "g1", { tipo: "audio/mpeg", tamano: 20 * MB })).ok).toBe(true);
  });
  it("devuelve una clave de música de la galería y el PUT; no deja subir a otra galería ni sin permiso", async () => {
    const r = await P.pedirSubidaMusica(ctx(), "g1", { tipo: "audio/mpeg", tamano: 1000 });
    if (!r.ok) throw new Error();
    expect(r.clave).toMatch(/^galerias\/ws1\/g1\/musica\/[A-Za-z0-9_-]+\.mp3$/);
    expect(r.url).toBe("https://put-musica");
    expect((await P.pedirSubidaMusica(ctx(), "g2", { tipo: "audio/mpeg", tamano: 1000 })).ok).toBe(false);
    expect((await P.pedirSubidaMusica(ctx({ role: "WORKSPACE_MEMBER" }), "g1", { tipo: "audio/mpeg", tamano: 1000 })).ok).toBe(false);
  });
});

describe("confirmarMusica / quitarMusica", () => {
  it("guarda musicKey y borra la música anterior", async () => {
    H.galerias[0].musicKey = "galerias/ws1/g1/musica/vieja.mp3";
    H.tamano.mockResolvedValue(1000);
    expect(await P.confirmarMusica(ctx(), "g1", "galerias/ws1/g1/musica/nueva.mp3")).toEqual({ ok: true });
    expect(H.galerias[0].musicKey).toBe("galerias/ws1/g1/musica/nueva.mp3");
    expect(H.borrar).toHaveBeenCalledWith("galerias/ws1/g1/musica/vieja.mp3");
  });
  it("rechaza claves de otra galería o de otro tipo, y objetos ausentes o pasados de peso", async () => {
    H.tamano.mockResolvedValue(1000);
    expect((await P.confirmarMusica(ctx(), "g1", "galerias/ws1/g9/musica/x.mp3")).ok).toBe(false);
    expect((await P.confirmarMusica(ctx(), "g1", "galerias/ws1/g1/portada/x.jpg")).ok).toBe(false);
    H.tamano.mockResolvedValue(null);
    expect((await P.confirmarMusica(ctx(), "g1", "galerias/ws1/g1/musica/x.mp3")).ok).toBe(false);
    H.tamano.mockResolvedValue(21 * MB);
    expect((await P.confirmarMusica(ctx(), "g1", "galerias/ws1/g1/musica/x.mp3")).ok).toBe(false);
    expect(H.borrar).toHaveBeenCalledWith("galerias/ws1/g1/musica/x.mp3");
    expect(H.galerias[0].musicKey).toBeNull();
  });
  it("quitar la deja en null y borra el objeto", async () => {
    H.galerias[0].musicKey = "galerias/ws1/g1/musica/m.mp3";
    expect(await P.quitarMusica(ctx(), "g1")).toEqual({ ok: true });
    expect(H.galerias[0].musicKey).toBeNull();
    expect(H.borrar).toHaveBeenCalledWith("galerias/ws1/g1/musica/m.mp3");
  });
});

describe("portada subida aparte", () => {
  it("pide subida sólo de JPEG o PNG de hasta 50 MB a una clave temporal", async () => {
    expect((await P.pedirSubidaPortada(ctx(), "g1", { tipo: "image/webp", tamano: 10 })).ok).toBe(false);
    expect((await P.pedirSubidaPortada(ctx(), "g1", { tipo: "image/png", tamano: 50 * MB + 1 })).ok).toBe(false);
    const r = await P.pedirSubidaPortada(ctx(), "g1", { tipo: "image/jpeg", tamano: 50 * MB });
    if (!r.ok) throw new Error();
    expect(r.clave).toMatch(/^galerias\/ws1\/g1\/portada\/[A-Za-z0-9_-]+-original$/);
    expect(H.subidaPortada).toHaveBeenCalledWith(r.clave, "image/jpeg", 50 * MB);
  });

  it("confirma: guarda la vista en .jpg, borra la temporal, fija coverUploadKey, suelta coverFotoId y el foco, y borra la anterior", async () => {
    Object.assign(H.galerias[0], { coverUploadKey: "galerias/ws1/g1/portada/vieja.jpg", coverFocusX: 20, coverFocusY: 80 });
    H.tamano.mockResolvedValue(1000);
    expect(await P.confirmarPortada(ctx(), "g1", "galerias/ws1/g1/portada/nueva-original")).toEqual({ ok: true });
    expect(H.guardar).toHaveBeenCalledWith("galerias/ws1/g1/portada/nueva.jpg", Buffer.from("v"), "image/jpeg");
    expect(H.borrar).toHaveBeenCalledWith("galerias/ws1/g1/portada/nueva-original");
    expect(H.borrar).toHaveBeenCalledWith("galerias/ws1/g1/portada/vieja.jpg");
    expect(H.galerias[0]).toMatchObject({ coverUploadKey: "galerias/ws1/g1/portada/nueva.jpg", coverFotoId: null });
    // El punto de foco era de la imagen anterior.
    expect(H.galerias[0]).toMatchObject({ coverFocusX: null, coverFocusY: null });
  });

  it("no confirma claves ajenas, ni la ya procesada, ni una imagen que no se puede procesar", async () => {
    H.tamano.mockResolvedValue(1000);
    expect((await P.confirmarPortada(ctx(), "g1", "galerias/ws1/g2/portada/x-original")).ok).toBe(false);
    expect((await P.confirmarPortada(ctx(), "g1", "galerias/ws1/g1/portada/x.jpg")).ok).toBe(false);
    const { FotoNoProcesable } = await import("./procesar");
    H.variantes.mockRejectedValue(new FotoNoProcesable("No es una imagen válida.", true));
    const r = await P.confirmarPortada(ctx(), "g1", "galerias/ws1/g1/portada/x-original");
    expect(r).toEqual({ ok: false, error: "No es una imagen válida." });
    expect(H.galerias[0].coverUploadKey).toBeNull();
    expect(H.galerias[0].coverFotoId).toBe("f1");
  });

  it("quitarPortadaSubida deja null y borra el objeto", async () => {
    H.galerias[0].coverUploadKey = "galerias/ws1/g1/portada/p.jpg";
    expect(await P.quitarPortadaSubida(ctx(), "g1")).toEqual({ ok: true });
    expect(H.galerias[0].coverUploadKey).toBeNull();
    expect(H.borrar).toHaveBeenCalledWith("galerias/ws1/g1/portada/p.jpg");
  });
});
