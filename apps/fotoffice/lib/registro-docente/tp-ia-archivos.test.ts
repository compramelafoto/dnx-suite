import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
vi.mock("./tp-almacen", () => ({ leerObjeto: vi.fn() }));

const { adjuntosParaIa, contarPaginasPdf, fotosParaIa, imagenParaIa } = await import("./tp-ia-archivos");
const { MAX_BYTES_PEDIDO_IA } = await import("./tp-ia");

async function pdfDe(paginas: number): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) d.addPage();
  return d.save();
}
const png = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#888" } }).png().toBuffer();

describe("contarPaginasPdf", () => {
  it("cuenta las páginas", async () => {
    expect(await contarPaginasPdf(await pdfDe(3))).toBe(3);
  });
  it("bytes basura → PDF_INVALIDO", async () => {
    await expect(contarPaginasPdf(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow("PDF_INVALIDO");
  });
});

describe("imagenParaIa", () => {
  it("achica una PNG de 3000x2000 a JPEG de 1568x1045", async () => {
    const out = await imagenParaIa(await png(3000, 2000));
    const m = await sharp(out).metadata();
    expect(m.format).toBe("jpeg");
    expect(m.width).toBe(1568);
    expect(Math.abs((m.height ?? 0) - 1045)).toBeLessThanOrEqual(1);
  });
  it("no agranda una imagen chica", async () => {
    const m = await sharp(await imagenParaIa(await png(400, 300))).metadata();
    expect([m.width, m.height]).toEqual([400, 300]);
  });
});

describe("adjuntosParaIa", () => {
  it("el PDF queda como pdf sin tocar; las imágenes pasan por imagenParaIa", async () => {
    const pdf = await pdfDe(1);
    const grande = await png(3000, 2000);
    const leer = vi.fn(async (c: string) => (c === "m.pdf" ? pdf : grande));
    const r = await adjuntosParaIa(
      [
        { clave: "m.pdf", tipo: "application/pdf", titulo: "Apunte" },
        { clave: "m.png", tipo: "image/png", titulo: "Esquema" },
      ],
      [{ clave: "f1" }],
      leer,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.material[0]).toMatchObject({ tipo: "pdf", mediaType: "application/pdf", titulo: "Apunte" });
    expect(r.material[0].base64).toBe(Buffer.from(pdf).toString("base64"));
    expect(r.material[1]).toMatchObject({ tipo: "imagen", mediaType: "image/jpeg" });
    expect(r.fotos).toHaveLength(1);
    const m = await sharp(Buffer.from(r.fotos[0].base64, "base64")).metadata();
    expect(m.width).toBe(1568);
    expect(r.bytes).toBeGreaterThan(pdf.byteLength);
  });
  it("si la suma pasa de 20 MiB → ok:false con motivo que habla de material y fotos", async () => {
    const enorme = new Uint8Array(MAX_BYTES_PEDIDO_IA + 1);
    const r = await adjuntosParaIa([{ clave: "m.pdf", tipo: "application/pdf", titulo: "X" }], [], async () => enorme);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivo).toMatch(/material/);
    expect(r.motivo).toMatch(/fotos/);
  });
});

describe("fotosParaIa", () => {
  const adj = (b: string) => ({ tipo: "imagen" as const, mediaType: "image/jpeg", base64: b });

  it("numera por la posición en el orden y suma epígrafe y datos de toma leídos con cuidado", () => {
    const r = fotosParaIa(
      [adj("A"), adj("B")],
      [
        { epigrafe: "  Atardecer  ", datosToma: { tiempo: "1/250 s", latitud: "-32" }, datosTomaAlumno: { tiempo: "1/60", iso: "" } },
        { epigrafe: null, datosToma: null, datosTomaAlumno: null },
      ],
    );
    expect(r).toEqual([
      { ...adj("A"), numero: 1, epigrafe: "Atardecer", datosToma: { tiempo: "1/250 s" }, datosTomaAlumno: { tiempo: "1/60" } },
      { ...adj("B"), numero: 2, epigrafe: null, datosToma: null, datosTomaAlumno: null },
    ]);
  });

  it("un epígrafe vacío queda null", () => {
    const [f] = fotosParaIa([adj("A")], [{ epigrafe: "   ", datosToma: "basura", datosTomaAlumno: 7 }]);
    expect(f).toMatchObject({ epigrafe: null, datosToma: null, datosTomaAlumno: null });
  });
});
