import { describe, expect, it } from "vitest";
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import sharp from "sharp";
import {
  armarCuadernillo,
  armarIndice,
  bytesDeArchivos,
  medidasDeImagenEnPagina,
  textoParaPdf,
  type ClaseCuadernillo,
  type EntradaCuadernillo,
  type MaterialCuadernillo,
} from "./cuadernillo";

const portada = { titulo: "Fotografía I", lineas: ["3° A", "Escuela X", "Prof. Y", "2027"] };

function clase(n: number, materiales: MaterialCuadernillo[] = [], extra: Partial<ClaseCuadernillo> = {}): ClaseCuadernillo {
  return { numero: n, titulo: `Clase ${n}`, temas: "Luz", tarea: null, paraTraer: null, materiales, ...extra };
}
function archivo(clave: string, mime: string, nombreArchivo = clave): MaterialCuadernillo {
  return { tipo: "ARCHIVO", titulo: nombreArchivo, clave, nombreArchivo, mime, tamano: 10 };
}
async function paginas(bytes: Uint8Array) {
  return (await PDFDocument.load(bytes)).getPageCount();
}
async function pdfDe(n: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([300, 300]);
  return d.save();
}
async function png(w: number, h: number) {
  return new Uint8Array(await sharp({ create: { width: w, height: h, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer());
}
async function webp(w: number, h: number) {
  return new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: { r: 0, g: 200, b: 0 } } }).webp().toBuffer());
}

function imagenes(doc: PDFDocument) {
  const out: PDFRawStream[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) out.push(obj);
  }
  return out;
}
function contenidoDePagina(doc: PDFDocument, i: number): Uint8Array {
  const c = doc.getPage(i).node.Contents();
  const parte = (o: unknown) => decodePDFRawStream(o as PDFRawStream).decode();
  if (c instanceof PDFArray) return Buffer.concat(c.asArray().map((r) => Buffer.from(parte(doc.context.lookup(r)))));
  return parte(c);
}
function dimensionesIncrustadas(doc: PDFDocument) {
  return imagenes(doc).map((o) => [(o.dict.get(PDFName.of("Width")) as PDFNumber).asNumber(), (o.dict.get(PDFName.of("Height")) as PDFNumber).asNumber()]);
}
function filtrosIncrustados(doc: PDFDocument) {
  return imagenes(doc).map((o) => (o.dict.get(PDFName.of("Filter")) as PDFName).decodeText());
}

describe("textoParaPdf", () => {
  it("quita emojis y conserva tildes, ñ y «»", () => {
    expect(textoParaPdf("Traé 📌 «tijera» ñ")).toBe("Traé «tijera» ñ");
  });
  it("conserva la tilde pegada (e + U+0301)", () => {
    expect(textoParaPdf("e\u0301")).toBe("é");
  });
  it("normaliza saltos de línea y tabs", () => {
    expect(textoParaPdf("a\r\nb\tc")).toBe("a\nb c");
  });
});

describe("bytesDeArchivos", () => {
  it("suma sólo ARCHIVO", () => {
    const e: EntradaCuadernillo = {
      portada,
      unidades: [
        {
          titulo: "U",
          clases: [
            clase(1, [
              { tipo: "ARCHIVO", titulo: "a", clave: "a", nombreArchivo: "a", mime: "x", tamano: 10 },
              { tipo: "ENLACE", titulo: "e", url: "http://x" },
              { tipo: "ARCHIVO", titulo: "b", clave: "b", nombreArchivo: "b", mime: "x", tamano: 5 },
            ]),
          ],
        },
      ],
    };
    expect(bytesDeArchivos(e)).toBe(15);
  });
});

describe("armarIndice", () => {
  it("numera unidades y clases", () => {
    const e: EntradaCuadernillo = {
      portada,
      unidades: [
        { titulo: "U1", clases: [clase(1), clase(2)] },
        { titulo: "U2", clases: [clase(3)] },
      ],
    };
    const filas = armarIndice(e, [3, 1, 2], 3);
    expect(filas.map((f) => `${f.nivel[0]}@${f.pagina}`)).toEqual(["U@3", "C@3", "C@6", "U@7", "C@7"]);
  });
  it("una unidad sin clases no aparece en el índice", () => {
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U1", clases: [clase(1)] }, { titulo: "U2", clases: [] }] };
    const filas = armarIndice(e, [2], 3);
    expect(filas.map((f) => `${f.nivel[0]}@${f.pagina}`)).toEqual(["U@3", "C@3"]);
  });
});

describe("armarCuadernillo", () => {
  const nada = async () => {
    throw new Error("no debería leer");
  };

  it("sin archivos: portada, índice y hoja de clase", async () => {
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1)] }] };
    expect(await paginas(await armarCuadernillo(e, nada))).toBe(3);
  });

  it("incluye todas las páginas de un PDF y una página por imagen", async () => {
    const pdf = await pdfDe(2);
    const p = await png(50, 50);
    const w = await webp(50, 50);
    const e: EntradaCuadernillo = {
      portada,
      unidades: [{ titulo: "U", clases: [clase(1, [archivo("pdf", "application/pdf"), archivo("png", "image/png"), archivo("webp", "image/webp")])] }],
    };
    const bytes = await armarCuadernillo(e, async (k) => (k === "pdf" ? pdf : k === "png" ? p : w));
    expect(await paginas(bytes)).toBe(7);
  });

  it("un PDF roto o ilegible se reemplaza por una página de aviso", async () => {
    const e = (m: MaterialCuadernillo): EntradaCuadernillo => ({ portada, unidades: [{ titulo: "U", clases: [clase(1, [m])] }] });
    const roto = await armarCuadernillo(e(archivo("a", "application/pdf")), async () => new Uint8Array([1, 2, 3]));
    expect(await paginas(roto)).toBe(4);
    const mime = await armarCuadernillo(e(archivo("c", "application/zip")), async () => new Uint8Array([1]));
    expect(await paginas(mime)).toBe(4);
  });

  it("si leer el archivo falla (R2), armar rechaza y no queda una página de aviso", async () => {
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("b", "application/pdf")])] }] };
    await expect(
      armarCuadernillo(e, async () => {
        throw new Error("R2 timeout");
      }),
    ).rejects.toThrow("R2 timeout");
  });

  it("bytes basura en una imagen dan una sola página de aviso", async () => {
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("b", "image/png")])] }] };
    expect(await paginas(await armarCuadernillo(e, async () => new Uint8Array([9, 9, 9])))).toBe(4);
  });

  it("un PDF encriptado se reemplaza por una página de aviso", async () => {
    const falso = new TextEncoder().encode("%PDF-1.4\n1 0 obj<</Encrypt 2 0 R>>endobj\ntrailer<</Encrypt 2 0 R/Root 1 0 R>>\n%%EOF");
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("a", "application/pdf")])] }] };
    expect(await paginas(await armarCuadernillo(e, async () => falso))).toBe(4);
  });

  it("texto larguísimo y emojis no rompen", async () => {
    const temas = "Luz 📌 y sombra ñ «x» ".repeat(1000).slice(0, 20000);
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [], { temas, tarea: "x".repeat(5000), paraTraer: "Cámara 📷" })] }] };
    expect(await paginas(await armarCuadernillo(e, nada))).toBeGreaterThan(3);
  });

  it("la imagen entra en A4 sin deformarse", async () => {
    const p = await png(4000, 1000);
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("p", "image/png")])] }] };
    const doc = await PDFDocument.load(await armarCuadernillo(e, async () => p));
    expect(doc.getPageCount()).toBe(4);
    const { width, height } = doc.getPage(3).getSize();
    expect([width, height]).toEqual([595, 842]);
    const m = medidasDeImagenEnPagina(4000, 1000);
    expect(m.ancho / m.alto).toBe(4);
    expect(m.ancho).toBeLessThanOrEqual(595 - 72);
  });

  it("un JPG con orientación EXIF 6 sale derecho (alto > ancho)", async () => {
    const jpg = new Uint8Array(
      await sharp({ create: { width: 200, height: 100, channels: 3, background: { r: 0, g: 0, b: 200 } } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer(),
    );
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("j", "image/jpeg")])] }] };
    const doc = await PDFDocument.load(await armarCuadernillo(e, async () => jpg));
    const dims: number[][] = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) {
        dims.push([(obj.dict.get(PDFName.of("Width")) as PDFNumber).asNumber(), (obj.dict.get(PDFName.of("Height")) as PDFNumber).asNumber()]);
      }
    }
    expect(dims).toEqual([[100, 200]]);
  });

  it("una foto de 4000×3000 se incrusta a lo sumo de 1700 de ancho", async () => {
    const jpg = new Uint8Array(await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 10, g: 20, b: 30 } } }).jpeg().toBuffer());
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("j", "image/jpeg")])] }] };
    const dims = dimensionesIncrustadas(await PDFDocument.load(await armarCuadernillo(e, async () => jpg)));
    expect(dims).toHaveLength(1);
    expect(dims[0][0]).toBeLessThanOrEqual(1700);
    expect(dims[0][0] / dims[0][1]).toBeCloseTo(4 / 3, 1);
  });

  it("un PNG opaco se incrusta como JPEG y uno con transparencia sigue siendo PNG", async () => {
    const opaco = new Uint8Array(await sharp({ create: { width: 60, height: 40, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer());
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [archivo("p", "image/png")])] }] };
    expect(filtrosIncrustados(await PDFDocument.load(await armarCuadernillo(e, async () => opaco)))).toEqual(["DCTDecode"]);
    const alfa = await png(60, 40);
    expect(filtrosIncrustados(await PDFDocument.load(await armarCuadernillo(e, async () => alfa)))).not.toContain("DCTDecode");
  });

  it("una portada con título y renglones larguísimos sigue siendo una sola página", async () => {
    const largo = "Título ñ ".repeat(250);
    const e: EntradaCuadernillo = {
      portada: { titulo: largo, lineas: Array.from({ length: 60 }, () => largo) },
      unidades: [{ titulo: "U", clases: [clase(1)] }],
    };
    expect(await paginas(await armarCuadernillo(e, nada))).toBe(3);
  });

  it("un título de clase larguísimo se corta con «…» en el índice y una unidad vacía no suma páginas", async () => {
    const e: EntradaCuadernillo = {
      portada,
      unidades: [{ titulo: "U", clases: [clase(1, [], { titulo: "Título ".repeat(60) })] }, { titulo: "Vacía", clases: [] }],
    };
    const doc = await PDFDocument.load(await armarCuadernillo(e, nada));
    expect(doc.getPageCount()).toBe(3);
    const contenido = Buffer.from(contenidoDePagina(doc, 1)).toString("latin1");
    const hex = [...contenido.matchAll(/<([0-9A-F]+)>\s*Tj/g)].map((m) => m[1]);
    expect(hex).toContain("CD6E64696365"); // la página 2 es el índice (portada, índice, clases)
    expect(hex.some((h) => h.endsWith("85"))).toBe(true); // «…» en WinAnsi
    expect(hex.some((h) => h.startsWith("566163"))).toBe(false); // «Vac…»: la unidad vacía no aparece
  });

  it("una palabra de 5000 letras sin espacios resuelve rápido", async () => {
    const t0 = Date.now();
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [], { temas: "a".repeat(5000) })] }] };
    expect(await paginas(await armarCuadernillo(e, nada))).toBeGreaterThanOrEqual(3);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

it("armarIndice no repite «Unidad N» si la docente ya lo escribió en el título", () => {
  const filas = armarIndice(
    { portada: { titulo: "x", lineas: [] }, unidades: [
      { titulo: "Unidad 1 — Las Ciencias Sociales", clases: [{ numero: 1, titulo: "A", temas: "", tarea: null, paraTraer: null, materiales: [] }] },
      { titulo: "La cámara", clases: [{ numero: 2, titulo: "B", temas: "", tarea: null, paraTraer: null, materiales: [] }] },
    ] },
    [1, 1],
    3,
  );
  expect(filas.filter((f) => f.nivel === "UNIDAD").map((f) => f.texto)).toEqual(["Unidad 1 — Las Ciencias Sociales", "Unidad 2 · La cámara"]);
});
