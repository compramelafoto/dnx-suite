/**
 * «Guardar en carpeta o pendrive»: escribe los videos terminados (MP4 Full HD con la marca) en una
 * carpeta que la persona eligió con el selector del navegador. Cada video va de su URL firmada al
 * disco en streaming: no pasa por Vercel ni queda entero en memoria (pesan varios GB).
 */

/** Lo que usamos de un `FileSystemDirectoryHandle` (así se prueba con una carpeta en memoria). */
export type CarpetaDestino = {
  name: string;
  getFileHandle(nombre: string, o?: { create?: boolean }): Promise<{ createWritable(): Promise<FileSystemWritableFileStream> }>;
  removeEntry?(nombre: string): Promise<void>;
};

export type AvanceGuardado = { video: number; total: number; bytes: number; totalBytes: number | null };
/** Por qué no entró: el pendrive no acepta archivos de más de 4 GB, o no queda lugar. `null` = otro error. */
export type CausaNoEntro = "FAT32" | "SIN_LUGAR" | null;
export type VideoFallido = { nombre: string; error: string; causa: CausaNoEntro; totalBytes: number | null };
export type ResultadoGuardado = { guardados: string[]; fallidos: VideoFallido[] };

/** Windows y los pendrives (FAT) no distinguen mayúsculas: «a.mp4» y «A.MP4» serían el mismo archivo. */
export function nombresSinRepetir(nombres: readonly string[]): string[] {
  const usados = new Set<string>();
  return nombres.map((n) => {
    const punto = n.lastIndexOf(".");
    const base = punto > 0 ? n.slice(0, punto) : n;
    const ext = punto > 0 ? n.slice(punto) : "";
    let candidato = n;
    for (let i = 2; usados.has(candidato.toLowerCase()); i++) candidato = `${base} (${i})${ext}`;
    usados.add(candidato.toLowerCase());
    return candidato;
  });
}

const MB = 1024 ** 2;
const LIMITE_FAT32 = 4 * 1024 * MB;

/**
 * El navegador da el mismo error (en inglés) con el disco lleno y con un FAT32, que no acepta archivos
 * de más de 4 GB. Se distinguen por dónde se cortó: FAT32 corta justo en 4 GB. `bytes` cuenta lo que
 * salió hacia el disco, que puede ir un poco adelantado a lo escrito: por eso el margen.
 */
export function causaNoEntro(e: unknown, bytes: number, totalBytes: number | null): CausaNoEntro {
  if ((e as { name?: string } | null)?.name !== "QuotaExceededError") return null;
  const superaElLimite = totalBytes === null || totalBytes >= LIMITE_FAT32;
  const cortoEnElLimite = bytes >= LIMITE_FAT32 - 64 * MB && bytes <= LIMITE_FAT32 + 256 * MB;
  return superaElLimite && cortoEnElLimite ? "FAT32" : "SIN_LUGAR";
}

export async function guardarVideosEnCarpeta(
  carpeta: CarpetaDestino,
  videos: readonly { id: string; nombre: string }[],
  urlDe: (id: string) => Promise<string>,
  alAvance: (a: AvanceGuardado) => void,
): Promise<ResultadoGuardado> {
  const nombres = nombresSinRepetir(videos.map((v) => v.nombre));
  const r: ResultadoGuardado = { guardados: [], fallidos: [] };
  for (let i = 0; i < videos.length; i++) {
    const nombre = nombres[i];
    let escritor: FileSystemWritableFileStream | null = null;
    // Si ya había un archivo con ese nombre (un reintento), una copia cortada no lo puede borrar.
    let existia = false;
    let totalBytes: number | null = null;
    let bytes = 0;
    try {
      const res = await fetch(await urlDe(videos[i].id));
      if (!res.ok || !res.body) throw new Error(`El almacenamiento respondió ${res.status}.`);
      const largo = Number(res.headers.get("content-length"));
      totalBytes = Number.isFinite(largo) && largo > 0 ? largo : null;
      alAvance({ video: i + 1, total: videos.length, bytes, totalBytes });
      existia = await carpeta.getFileHandle(nombre).then(() => true, () => false);
      escritor = await (await carpeta.getFileHandle(nombre, { create: true })).createWritable();
      const contar = new TransformStream<Uint8Array, Uint8Array>({
        transform(trozo, c) {
          bytes += trozo.byteLength;
          alAvance({ video: i + 1, total: videos.length, bytes, totalBytes });
          c.enqueue(trozo);
        },
      });
      await res.body.pipeThrough(contar).pipeTo(escritor as unknown as WritableStream<Uint8Array>);
      r.guardados.push(nombre);
    } catch (e) {
      if (escritor) {
        try { await escritor.abort(); } catch { /* pipeTo ya lo abortó */ }
        // `createWritable` escribe aparte: abortar deja intacto lo que había. Sólo se borra el archivo
        // vacío que creamos recién; una copia buena de una pasada anterior queda.
        if (!existia) { try { await carpeta.removeEntry?.(nombre); } catch { /* no se pudo: queda vacío */ } }
      }
      const causa = causaNoEntro(e, bytes, totalBytes);
      const error = causa ? "no entró en el disco o pendrive" : e instanceof Error ? e.message : "No se pudo guardar.";
      r.fallidos.push({ nombre, error, causa, totalBytes });
    }
  }
  return r;
}
