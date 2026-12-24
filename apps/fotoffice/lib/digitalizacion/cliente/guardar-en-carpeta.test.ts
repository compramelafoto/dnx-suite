import { afterEach, describe, expect, it, vi } from "vitest";
import { guardarVideosEnCarpeta, nombresSinRepetir, type CarpetaDestino } from "./guardar-en-carpeta";

describe("nombresSinRepetir", () => {
  it("numera los repetidos y deja los distintos igual", () => {
    expect(nombresSinRepetir(["a.mp4", "b.mp4", "a.mp4", "a.mp4"])).toEqual(["a.mp4", "b.mp4", "a (2).mp4", "a (3).mp4"]);
  });
  it("no confunde mayúsculas en el disco (Windows no distingue)", () => {
    expect(nombresSinRepetir(["Video.mp4", "video.MP4"])).toEqual(["Video.mp4", "video (2).MP4"]);
  });
});

/** Una carpeta en memoria: guarda lo escrito por nombre y anota los archivos abortados. */
function carpetaFalsa(previos: Record<string, string> = {}) {
  const escritos = new Map<string, string>(Object.entries(previos));
  const abortados: string[] = [];
  const carpeta: CarpetaDestino = {
    name: "PENDRIVE",
    async getFileHandle(nombre: string, o?: { create?: boolean }) {
      if (!o?.create && !escritos.has(nombre)) throw new DOMException("no está", "NotFoundError");
      return {
        async createWritable() {
          const partes: Uint8Array[] = [];
          return new WritableStream<Uint8Array>({
            write(c) { partes.push(c); },
            close() { escritos.set(nombre, new TextDecoder().decode(Buffer.concat(partes))); },
            abort() { abortados.push(nombre); },
          }) as unknown as FileSystemWritableFileStream;
        },
      };
    },
    async removeEntry(nombre: string) { escritos.delete(nombre); },
  };
  return { carpeta, escritos, abortados };
}

afterEach(() => vi.unstubAllGlobals());

describe("guardarVideosEnCarpeta", () => {
  it("escribe cada video con su nombre y avisa el avance", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(`contenido de ${url}`, { headers: { "content-length": String(`contenido de ${url}`.length) } })));
    const { carpeta, escritos } = carpetaFalsa();
    const avances: number[] = [];
    const r = await guardarVideosEnCarpeta(
      carpeta,
      [{ id: "g1", nombre: "uno.mp4" }, { id: "g2", nombre: "dos.mp4" }],
      async (id) => `https://r2/${id}`,
      (a) => avances.push(a.video),
    );
    expect(r).toEqual({ guardados: ["uno.mp4", "dos.mp4"], fallidos: [] });
    expect(escritos.get("uno.mp4")).toBe("contenido de https://r2/g1");
    expect(escritos.get("dos.mp4")).toBe("contenido de https://r2/g2");
    expect(avances).toContain(2);
  });

  it("si un video falla, aborta ese archivo y sigue con los demás", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("g1") ? new Response("error", { status: 500 }) : new Response("bien"))));
    const { carpeta, escritos, abortados } = carpetaFalsa();
    const r = await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "uno.mp4" }, { id: "g2", nombre: "dos.mp4" }], async (id) => `https://r2/${id}`, () => {});
    expect(r.guardados).toEqual(["dos.mp4"]);
    expect(r.fallidos).toEqual([{ nombre: "uno.mp4", error: "El almacenamiento respondió 500." }]);
    // Falló antes de crear el archivo: no queda nada a medias en la carpeta.
    expect(abortados).toEqual([]);
    expect(escritos.has("uno.mp4")).toBe(false);
  });

  it("si se corta a mitad del video, aborta ese archivo", async () => {
    const cortado = () => new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(new TextEncoder().encode("mitad")); c.error(new Error("Se cortó la conexión.")); },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cortado())));
    const { carpeta, escritos, abortados } = carpetaFalsa();
    const r = await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "uno.mp4" }], async (id) => id, () => {});
    expect(r.fallidos).toEqual([{ nombre: "uno.mp4", error: "Se cortó la conexión." }]);
    expect(abortados).toEqual(["uno.mp4"]);
    expect(escritos.has("uno.mp4")).toBe(false);
  });

  it("si un reintento se corta, no borra la copia buena que ya estaba en la carpeta", async () => {
    const cortado = () => new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(new TextEncoder().encode("mitad")); c.error(new Error("Se cortó la conexión.")); },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cortado())));
    const { carpeta, escritos } = carpetaFalsa({ "uno.mp4": "copia buena" });
    await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "uno.mp4" }], async (id) => id, () => {});
    expect(escritos.get("uno.mp4")).toBe("copia buena");
  });

  describe("si el disco se llena, lo explica en español", () => {
    const guardarSinLugar = async (bytes?: number) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("x", bytes ? { headers: { "content-length": String(bytes) } } : undefined)));
      const carpeta: CarpetaDestino = {
        name: "PENDRIVE",
        async getFileHandle(_nombre, o) {
          if (!o?.create) throw new DOMException("no está", "NotFoundError");
          return {
            async createWritable() {
              return new WritableStream<Uint8Array>({
                write() { throw new DOMException("The operation failed because it would cause the application to exceed its storage quota.", "QuotaExceededError"); },
              }) as unknown as FileSystemWritableFileStream;
            },
          };
        },
      };
      return (await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "uno.mp4" }], async (id) => id, () => {})).fallidos[0].error;
    };

    it("un video de más de 4 GB: dice el peso y avisa del pendrive FAT32", async () => {
      const error = await guardarSinLugar(6.5 * 1024 ** 3);
      expect(error).toContain("no entró en el disco o pendrive: pesa 6,5 GB.");
      expect(error).toContain("FAT32");
      expect(error).not.toContain("quota");
    });
    it("un video chico: no menciona FAT32", async () => {
      expect(await guardarSinLugar(1024 ** 3)).toBe("no entró en el disco o pendrive: pesa 1,0 GB. Liberá espacio o elegí otra carpeta.");
    });
    it("sin saber el peso, no lo inventa", async () => {
      const error = await guardarSinLugar();
      expect(error).toContain("no entró en el disco o pendrive. Liberá espacio");
      expect(error).toContain("FAT32");
    });
  });

  it("los nombres repetidos no se pisan", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x")));
    const { carpeta, escritos } = carpetaFalsa();
    await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "dvd.mp4" }, { id: "g2", nombre: "dvd.mp4" }], async (id) => id, () => {});
    expect([...escritos.keys()]).toEqual(["dvd.mp4", "dvd (2).mp4"]);
  });
});
