import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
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
    const rechaza = await armarCuadernillo(e(archivo("b", "application/pdf")), async () => {
      throw new Error("R2");
    });
    expect(await paginas(rechaza)).toBe(4);
    const mime = await armarCuadernillo(e(archivo("c", "application/zip")), async () => new Uint8Array([1]));
    expect(await paginas(mime)).toBe(4);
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

  it("una portada con título y renglones larguísimos sigue siendo una sola página", async () => {
    const largo = "Título ñ ".repeat(250);
    const e: EntradaCuadernillo = {
      portada: { titulo: largo, lineas: Array.from({ length: 60 }, () => largo) },
      unidades: [{ titulo: "U", clases: [clase(1)] }],
    };
    expect(await paginas(await armarCuadernillo(e, nada))).toBe(3);
  });

  it("una palabra de 5000 letras sin espacios resuelve rápido", async () => {
    const t0 = Date.now();
    const e: EntradaCuadernillo = { portada, unidades: [{ titulo: "U", clases: [clase(1, [], { temas: "a".repeat(5000) })] }] };
    expect(await paginas(await armarCuadernillo(e, nada))).toBeGreaterThanOrEqual(3);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
