import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { DocumentoParaImprimir } from "./banco-servidor";
import { maquetarDocumento, type OpcionesImpresion } from "./documento-maqueta";
import {
  MAX_BYTES_LOGO,
  detectarMimeLogo,
  generarPdfDocumento,
  generarPdfVersiones,
  nombreArchivoDocumento,
  sufijoArchivoDocumento,
} from "./documento-pdf";

// PNG de 1x1 válido.
const PNG_1X1 = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
);

function documento(cambios: Partial<DocumentoParaImprimir> = {}): DocumentoParaImprimir {
  return {
    tipo: "PRUEBA",
    titulo: "La luz",
    instrucciones: "Respondé con lapicera.",
    versiones: 1,
    semilla: "semilla",
    materia: "Fotografía",
    anio: "2027",
    items: [
      {
        id: "c1",
        tipo: "DESARROLLO",
        enunciado: "Explicá la luz 👋 ≈ natural",
        opciones: null,
        correcta: null,
        verdadera: null,
        pideJustificacion: false,
        puntosJustificacion: null,
        respuestaJustificacion: null,
        respuestaEsperada: "Algo",
        renglones: 6,
        puntos: 2,
      },
    ],
    puntosTotales: 2,
    materiales: [],
    ...cambios,
  };
}

const op = (cambios: Partial<OpcionesImpresion["encabezado"]> = {}, resto: Partial<OpcionesImpresion> = {}): OpcionesImpresion => ({
  letra: null,
  conClave: false,
  encabezado: { escuela: "Escuela Normal", curso: "3.º A", materia: "Fotografía", docente: "Belén", fecha: null, logo: false, ...cambios },
  ...resto,
});

async function medirReal() {
  const d = await PDFDocument.create();
  const n = await d.embedFont(StandardFonts.Helvetica);
  const b = await d.embedFont(StandardFonts.HelveticaBold);
  return (t: string, tam: number, neg: boolean) => (neg ? b : n).widthOfTextAtSize(t, tam);
}

describe("generarPdfDocumento", () => {
  it("genera un PDF que se abre, con las hojas que da el maquetado", async () => {
    const doc = documento({ items: Array.from({ length: 12 }, (_, i) => ({ ...documento().items[0], id: `c${i}` })) as DocumentoParaImprimir["items"] });
    const bytes = await generarPdfDocumento(doc, op(), null);
    const pdf = await PDFDocument.load(bytes);
    const esperadas = maquetarDocumento(doc, op(), await medirReal()).length;
    expect(esperadas).toBeGreaterThan(1);
    expect(pdf.getPageCount()).toBe(esperadas);
  });

  it("con emoji y símbolos que Helvetica no tiene no tira error", async () => {
    await expect(generarPdfDocumento(documento(), op(), null)).resolves.toBeInstanceOf(Uint8Array);
  });

  it("incrusta un logo PNG de 1x1", async () => {
    const bytes = await generarPdfDocumento(documento(), op({ logo: true }), { bytes: PNG_1X1, mime: "image/png" });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const xobjetos = new TextDecoder("latin1").decode(bytes);
    expect(xobjetos).toContain("/Subtype /Image");
  });

  it("si el logo está roto, sale sin logo y sin error", async () => {
    const roto = { bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), mime: "image/png" as const };
    const bytes = await generarPdfDocumento(documento(), op({ logo: true }), roto);
    expect(new TextDecoder("latin1").decode(bytes)).not.toContain("/Subtype /Image");
  });

  it("sin logo, aunque el encabezado lo pida, no deja hueco ni error", async () => {
    await expect(generarPdfDocumento(documento(), op({ logo: true }), null)).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe("generarPdfVersiones", () => {
  it("junta las versiones una tras otra, cada una en hoja nueva", async () => {
    const doc = documento({ versiones: 3 });
    const ops = (["A", "B", "C"] as const).map((l) => op({}, { letra: l }));
    const medir = await medirReal();
    const esperadas = ops.reduce((s, o) => s + maquetarDocumento(doc, o, medir).length, 0);
    const pdf = await PDFDocument.load(await generarPdfVersiones(doc, ops, null));
    expect(pdf.getPageCount()).toBe(esperadas);
    expect(esperadas).toBeGreaterThanOrEqual(3);
  });
});

describe("detectarMimeLogo", () => {
  it("reconoce PNG y JPEG por los bytes mágicos, no por lo que diga el navegador", () => {
    expect(detectarMimeLogo(PNG_1X1)).toBe("image/png");
    expect(detectarMimeLogo(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
  });
  it("rechaza lo demás", () => {
    expect(detectarMimeLogo(Uint8Array.from(Buffer.from("GIF89a....")))).toBeNull();
    expect(detectarMimeLogo(Uint8Array.from(Buffer.from("<svg></svg>")))).toBeNull();
    expect(detectarMimeLogo(new Uint8Array(0))).toBeNull();
  });
  it("el tope es de 1 MB", () => {
    expect(MAX_BYTES_LOGO).toBe(1024 * 1024);
  });
});

describe("nombreArchivoDocumento", () => {
  it("sin acentos ni espacios, ASCII, con extensión", () => {
    const n = nombreArchivoDocumento("PRUEBA", "Fotografía: ¡La luz & el ñandú!", "A");
    expect(n).toBe("prueba-fotografia-la-luz-el-nandu-A.pdf");
    expect(n).toMatch(/^[a-zA-Z0-9._-]+$/);
  });
  it("un título vacío o sólo símbolos no deja un nombre roto", () => {
    expect(nombreArchivoDocumento("TP", "👋👋", "clave")).toBe("tp-documento-clave.pdf");
  });
  it("acorta los títulos larguísimos", () => {
    expect(nombreArchivoDocumento("GUIA", "a".repeat(300), "A").length).toBeLessThan(100);
  });
  it("sin sufijo no termina en guion, y el sufijo conserva el guion", () => {
    expect(nombreArchivoDocumento("GUIA", "Lectura", "")).toBe("guia-lectura.pdf");
    expect(nombreArchivoDocumento("PRUEBA", "Luz", "clave-B")).toBe("prueba-luz-clave-B.pdf");
  });
  it("no repite el tipo si el título ya lo trae", () => {
    expect(nombreArchivoDocumento("PRUEBA", "Prueba escrita: la luz", "A")).toBe("prueba-la-luz-A.pdf");
    expect(nombreArchivoDocumento("GUIA", "Guía de lectura", "")).toBe("guia-de-lectura.pdf");
  });
});

describe("sufijoArchivoDocumento", () => {
  it("sin versiones (guía, cuadernillo o una sola versión) no lleva letra", () => {
    expect(sufijoArchivoDocumento([null], false)).toBe("");
    expect(sufijoArchivoDocumento([null], true)).toBe("clave");
  });
  it("una versión lleva su letra; todas, «todas»", () => {
    expect(sufijoArchivoDocumento(["B"], false)).toBe("B");
    expect(sufijoArchivoDocumento(["A", "B", "C"], false)).toBe("todas");
  });
  it("la clave de una versión dice cuál es, y la de todas se distingue", () => {
    expect(sufijoArchivoDocumento(["B"], true)).toBe("clave-B");
    expect(sufijoArchivoDocumento(["A", "B"], true)).toBe("claves");
  });
});
