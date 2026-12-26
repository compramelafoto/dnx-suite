import { afterEach, describe, expect, it, vi } from "vitest";
import { causaNoEntro, guardarVideosEnCarpeta, nombresSinRepetir, type CarpetaDestino } from "./guardar-en-carpeta";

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
    expect(r.fallidos).toEqual([{ nombre: "uno.mp4", error: "El almacenamiento respondió 500.", causa: null, totalBytes: null }]);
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
    expect(r.fallidos).toEqual([{ nombre: "uno.mp4", error: "Se cortó la conexión.", causa: null, totalBytes: null }]);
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

  it("si el disco se llena, lo informa con la causa y el peso, sin el texto en inglés", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { headers: { "content-length": "1000" } })));
    const carpeta: CarpetaDestino = {
      name: "PENDRIVE",
      async getFileHandle(_nombre, o) {
        if (!o?.create) throw new DOMException("no está", "NotFoundError");
        return {
          async createWritable() {
            return new WritableStream<Uint8Array>({
              write() { throw new DOMException("exceed its storage quota", "QuotaExceededError"); },
            }) as unknown as FileSystemWritableFileStream;
          },
        };
      },
    };
    const r = await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "uno.mp4" }], async (id) => id, () => {});
    expect(r.fallidos).toEqual([{ nombre: "uno.mp4", error: "no entró en el disco o pendrive", causa: "SIN_LUGAR", totalBytes: 1000 }]);
  });

  it("los nombres repetidos no se pisan", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x")));
    const { carpeta, escritos } = carpetaFalsa();
    await guardarVideosEnCarpeta(carpeta, [{ id: "g1", nombre: "dvd.mp4" }, { id: "g2", nombre: "dvd.mp4" }], async (id) => id, () => {});
    expect([...escritos.keys()]).toEqual(["dvd.mp4", "dvd (2).mp4"]);
  });
});

describe("causaNoEntro", () => {
  const GB = 1024 ** 3;
  const lleno = new DOMException("quota", "QuotaExceededError");
  it("se cortó justo en 4 GB: FAT32", () => expect(causaNoEntro(lleno, 4 * GB + 1024, 6.5 * GB)).toBe("FAT32"));
  it("se cortó antes o después: no hay lugar", () => {
    expect(causaNoEntro(lleno, 2 * GB, 6.5 * GB)).toBe("SIN_LUGAR");
    expect(causaNoEntro(lleno, 5.5 * GB, 6.5 * GB)).toBe("SIN_LUGAR");
  });
  it("un video de menos de 4 GB nunca es por FAT32", () => expect(causaNoEntro(lleno, 3.97 * GB, 3.98 * GB)).toBe("SIN_LUGAR"));
  it("otro error no es por espacio", () => expect(causaNoEntro(new Error("Se cortó la conexión."), 4 * GB, 6 * GB)).toBeNull());
});
