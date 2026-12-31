import { describe, expect, it } from "vitest";
import { claveDelBucketPrivado } from "@/lib/ventas/r2-privado";
import {
  ORIGINAL_EXPOSITOR_MAX_BYTES, claveDeOriginalExpositor, claveDeSubidaExpositor, codificarNombre, contentDispositionDeDescarga,
  decodificarNombre, esClaveDeSubidaExpositor, nombreDeDescarga, problemaDeArchivoOriginal, puedeDescargarOriginales,
  puedeSubirOriginalEnEstado, tamanoLegible, tipoPorFirma, tipoPorNombre,
} from "./original";

describe("claves del original", () => {
  it("la final sale de la muestra y la obra, y entra en el bucket privado", () => {
    const k = claveDeOriginalExpositor("act1", "w_1");
    expect(k).toBe("originales-expositores/act1/w_1");
    expect(claveDelBucketPrivado(k)).toBe(true);
  });
  it("ids sin forma: tira", () => {
    expect(() => claveDeOriginalExpositor("../x", "w1")).toThrow();
    expect(() => claveDeOriginalExpositor("a1", "w/1")).toThrow();
    expect(() => claveDeOriginalExpositor("", "w1")).toThrow();
  });
  it("la de subida es de esa obra y de ninguna otra", () => {
    const k = claveDeSubidaExpositor("a1", "w1", "abcdefghijkl");
    expect(k).toBe("originales-expositores/a1/w1.subida-abcdefghijkl");
    expect(claveDelBucketPrivado(k)).toBe(true);
    expect(esClaveDeSubidaExpositor(k, "a1", "w1")).toBe(true);
    expect(esClaveDeSubidaExpositor(k, "a1", "w2")).toBe(false);
    expect(esClaveDeSubidaExpositor(k, "a2", "w1")).toBe(false);
    expect(esClaveDeSubidaExpositor("originales-expositores/a1/w1", "a1", "w1")).toBe(false);
    expect(esClaveDeSubidaExpositor("originales-expositores/a1/w1.subida-ABC", "a1", "w1")).toBe(false);
    expect(esClaveDeSubidaExpositor("originales-expositores/a1/w1.subida-abcdefghijkl/../x", "a1", "w1")).toBe(false);
    expect(esClaveDeSubidaExpositor(null, "a1", "w1")).toBe(false);
    expect(() => claveDeSubidaExpositor("a1", "w1", "corto")).toThrow();
  });
});

describe("tipo y tamaño al pedir la subida", () => {
  it("JPG, PNG y TIFF de hasta 100 MB", () => {
    expect(problemaDeArchivoOriginal({ mime: "image/jpeg", bytes: 1000 })).toBeNull();
    expect(problemaDeArchivoOriginal({ mime: "image/png", bytes: 1 })).toBeNull();
    expect(problemaDeArchivoOriginal({ mime: "image/tiff", bytes: ORIGINAL_EXPOSITOR_MAX_BYTES })).toBeNull();
  });
  it("otros tipos, vacíos o más pesados: no", () => {
    expect(problemaDeArchivoOriginal({ mime: "image/webp", bytes: 10 })).toMatch(/JPG, TIFF o PNG/);
    expect(problemaDeArchivoOriginal({ mime: "toString", bytes: 10 })).toMatch(/JPG, TIFF o PNG/);
    expect(problemaDeArchivoOriginal({ mime: "image/jpeg", bytes: 0 })).toMatch(/vacío/);
    expect(problemaDeArchivoOriginal({ mime: "image/jpeg", bytes: 1.5 })).toMatch(/vacío/);
    expect(problemaDeArchivoOriginal({ mime: "image/jpeg", bytes: "10" })).toMatch(/vacío/);
    expect(problemaDeArchivoOriginal({ mime: "image/jpeg", bytes: ORIGINAL_EXPOSITOR_MAX_BYTES + 1 })).toMatch(/100 MB/);
  });
  it("el tipo por la extensión, cuando el navegador no lo dice", () => {
    expect(tipoPorNombre("foto.TIF")).toBe("image/tiff");
    expect(tipoPorNombre("foto.tiff")).toBe("image/tiff");
    expect(tipoPorNombre("foto.jpeg")).toBe("image/jpeg");
    expect(tipoPorNombre("foto.png")).toBe("image/png");
    expect(tipoPorNombre("foto.psd")).toBeNull();
    expect(tipoPorNombre("foto")).toBeNull();
  });
  it("el formato real por la firma del archivo", () => {
    expect(tipoPorFirma(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(tipoPorFirma(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(tipoPorFirma(new Uint8Array([0x49, 0x49, 0x2a, 0x00]))).toBe("image/tiff");
    expect(tipoPorFirma(new Uint8Array([0x4d, 0x4d, 0x00, 0x2a]))).toBe("image/tiff");
    expect(tipoPorFirma(new Uint8Array([0x4d, 0x4d, 0x00, 0x2b]))).toBe("image/tiff");
    expect(tipoPorFirma(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeNull(); // WebP/RIFF
    expect(tipoPorFirma(new TextEncoder().encode("<html>"))).toBeNull();
    expect(tipoPorFirma(new Uint8Array([]))).toBeNull();
  });
});

describe("nombre de descarga", () => {
  it("el nombre original, tal cual", () => {
    expect(nombreDeDescarga({ nombreOriginal: "Silos al amanecer.tif", autor: "Ana", titulo: "Silos", mime: "image/tiff" })).toBe("Silos al amanecer.tif");
  });
  it("sin extensión reconocible, le suma la del formato real", () => {
    expect(nombreDeDescarga({ nombreOriginal: "DSC_0001", autor: "Ana", titulo: "Silos", mime: "image/jpeg" })).toBe("DSC_0001.jpg");
  });
  it("sin nombre original: <Autor> - <Título>.<ext>", () => {
    expect(nombreDeDescarga({ nombreOriginal: null, autor: "Ana Pérez", titulo: "Río / Paraná", mime: "image/png" })).toBe("Ana Pérez - Río Paraná.png");
    expect(nombreDeDescarga({ nombreOriginal: null, autor: "Ana", titulo: "", mime: "image/tiff" })).toBe("Ana.tif");
    expect(nombreDeDescarga({ nombreOriginal: "  ", autor: "", titulo: "", mime: null })).toBe("obra.jpg");
  });
  it("saca lo que rompe un nombre de archivo", () => {
    expect(nombreDeDescarga({ nombreOriginal: 'a\\b:c*"d"<e>|f\n.jpg', autor: "", titulo: "", mime: "image/jpeg" })).toBe("a b c d e f .jpg");
  });
  it("Content-Disposition: adjunto, con nombre ASCII y el completo en UTF-8", () => {
    const h = contentDispositionDeDescarga("Ana Pérez - Río (1).tif");
    expect(h).toBe(`attachment; filename="Ana Perez - Rio (1).tif"; filename*=UTF-8''Ana%20P%C3%A9rez%20-%20R%C3%ADo%20%281%29.tif`);
  });
  it("el nombre ida y vuelta por la metadata (sólo ASCII)", () => {
    const v = codificarNombre("Ñandú en el río.jpg");
    expect(/^[\x20-\x7e]+$/.test(v)).toBe(true);
    expect(decodificarNombre(v)).toBe("Ñandú en el río.jpg");
    expect(decodificarNombre("%E0%A4%A")).toBeNull();
    expect(decodificarNombre(undefined)).toBeNull();
  });
});

describe("permisos", () => {
  it("quien expone sube mientras la obra sigue en juego; sacada, no", () => {
    for (const s of ["DRAFT", "SUBMITTED", "CHANGES_REQUESTED", "APPROVED"]) expect(puedeSubirOriginalEnEstado(s)).toBe(true);
    expect(puedeSubirOriginalEnEstado("REMOVED")).toBe(false);
    expect(puedeSubirOriginalEnEstado("OTRO")).toBe(false);
  });
  it("descargan dueño, coorganización y super admin; el resto del equipo, no", () => {
    expect(puedeDescargarOriginales({ esSuperAdmin: false, role: "OWNER" })).toBe(true);
    expect(puedeDescargarOriginales({ esSuperAdmin: false, role: "CO_ORGANIZER" })).toBe(true);
    expect(puedeDescargarOriginales({ esSuperAdmin: true, role: null })).toBe(true);
    expect(puedeDescargarOriginales({ esSuperAdmin: false, role: null })).toBe(false);
    expect(puedeDescargarOriginales({ esSuperAdmin: false, role: "TEXT_EDITOR" })).toBe(false);
  });
});

describe("tamaño legible", () => {
  it("en MB con coma decimal, o en KB si es chico", () => {
    expect(tamanoLegible(Math.round(24.3 * 1024 * 1024))).toBe("24,3 MB");
    expect(tamanoLegible(850 * 1024)).toBe("850 KB");
  });
});
