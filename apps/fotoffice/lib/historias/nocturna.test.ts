import { describe, expect, it } from "vitest";
import { UMBRAL_BRILLO_NOCHE, esNocturna, horaDeExif } from "./nocturna";

describe("horaDeExif", () => {
  it("lee la hora del texto EXIF tal cual, sin zona horaria", () => {
    expect(horaDeExif("2025:03:08 23:41:02")).toBe(23);
    expect(horaDeExif("2025:03:09 00:05:00")).toBe(0);
    expect(horaDeExif("2025-03-09T07:30:00")).toBe(7);
  });

  it("null si no hay texto o no tiene hora", () => {
    expect(horaDeExif(undefined)).toBeNull();
    expect(horaDeExif(null)).toBeNull();
    expect(horaDeExif("")).toBeNull();
    expect(horaDeExif("0000:00:00 99:00:00")).toBeNull();
    expect(horaDeExif("sin fecha")).toBeNull();
  });
});

describe("esNocturna", () => {
  it("por la hora de la cámara: desde las 19 y antes de las 7 es de noche", () => {
    expect(esNocturna([{ exifFecha: "2025:03:08 21:00:00" }, { exifFecha: "2025:03:08 22:10:00" }])).toBe(true);
    expect(esNocturna([{ exifFecha: "2025:03:09 02:00:00" }])).toBe(true);
    expect(esNocturna([{ exifFecha: "2025:03:08 19:00:00" }])).toBe(true);
    expect(esNocturna([{ exifFecha: "2025:03:08 18:59:59" }])).toBe(false);
    expect(esNocturna([{ exifFecha: "2025:03:08 07:00:00" }])).toBe(false);
    expect(esNocturna([{ exifFecha: "2025:03:08 16:30:00" }, { exifFecha: "2025:03:08 17:10:00" }])).toBe(false);
  });

  it("la hora manda sobre el brillo: una sesión de tarde oscura sigue siendo de día", () => {
    expect(esNocturna([{ exifFecha: "2025:03:08 16:00:00", brillo: 20 }, { exifFecha: "2025:03:08 17:00:00", brillo: 25 }])).toBe(false);
  });

  it("decide la mayoría de las fotos con hora", () => {
    const tarde = { exifFecha: "2025:03:08 17:00:00" };
    const noche = { exifFecha: "2025:03:08 20:00:00" };
    expect(esNocturna([tarde, tarde, noche])).toBe(false);
    expect(esNocturna([tarde, noche, noche])).toBe(true);
  });

  it("sin hora en ninguna, usa la mediana del brillo contra el umbral", () => {
    expect(UMBRAL_BRILLO_NOCHE).toBeGreaterThan(40);
    expect(UMBRAL_BRILLO_NOCHE).toBeLessThan(130);
    expect(esNocturna([{ brillo: 40 }, { brillo: 50 }, { brillo: 200 }])).toBe(true);
    expect(esNocturna([{ brillo: 150 }, { brillo: 160 }, { brillo: 20 }])).toBe(false);
    expect(esNocturna([{ exifFecha: "basura", brillo: 30 }])).toBe(true);
  });

  it("sin datos: de día", () => {
    expect(esNocturna([])).toBe(false);
    expect(esNocturna([{}, { exifFecha: null, brillo: null }])).toBe(false);
  });
});
