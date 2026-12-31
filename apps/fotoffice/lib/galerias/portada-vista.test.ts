import { describe, expect, it } from "vitest";
import { elegirFuentePortada, fechaDePortada, textoCantidades } from "./portada-vista";

const foto = (id: string, extra: Partial<{ viewKey: string | null; tipo: "FOTO" | "VIDEO" }> = {}) => ({
  id,
  viewKey: `v/${id}`,
  tipo: "FOTO" as const,
  ...extra,
});

describe("elegirFuentePortada", () => {
  it("con portada subida aparte usa la subida aunque haya una foto elegida", () => {
    expect(elegirFuentePortada({ coverUploadKey: "p/subida.jpg", coverFotoId: "f2" }, [foto("f1"), foto("f2")])).toEqual({ tipo: "subida", clave: "p/subida.jpg" });
  });

  it("sin subida usa la vista de la foto elegida", () => {
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: "f2" }, [foto("f1"), foto("f2")])).toEqual({ tipo: "foto", clave: "v/f2" });
  });

  it("si la foto elegida ya no está lista (o no tiene vista), pasa a la primera foto lista", () => {
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: "borrada" }, [foto("f1"), foto("f2")])).toEqual({ tipo: "foto", clave: "v/f1" });
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: "f2" }, [foto("f1"), foto("f2", { viewKey: null })])).toEqual({ tipo: "foto", clave: "v/f1" });
  });

  it("sin ninguna de las dos, usa la primera FOTO con vista y saltea los videos", () => {
    const fotos = [foto("v1", { tipo: "VIDEO" }), foto("f0", { viewKey: null }), foto("f1"), foto("f2")];
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: null }, fotos)).toEqual({ tipo: "foto", clave: "v/f1" });
  });

  it("un video elegido como portada no sirve: pasa a la primera foto", () => {
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: "v1" }, [foto("v1", { tipo: "VIDEO" }), foto("f1")])).toEqual({ tipo: "foto", clave: "v/f1" });
  });

  it("con 0 fotos (o sólo videos) la portada es sólo de texto", () => {
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: null }, [])).toEqual({ tipo: "texto" });
    expect(elegirFuentePortada({ coverUploadKey: null, coverFotoId: null }, [foto("v1", { tipo: "VIDEO" })])).toEqual({ tipo: "texto" });
  });

  it("una clave subida vacía no cuenta", () => {
    expect(elegirFuentePortada({ coverUploadKey: "", coverFotoId: null }, [])).toEqual({ tipo: "texto" });
  });
});

describe("fechaDePortada", () => {
  it("la fecha del evento (columna de sólo día) se lee tal cual, sin correrse por la zona horaria", () => {
    // Prisma devuelve una columna DATE como medianoche UTC: en hora argentina sería el día anterior.
    expect(fechaDePortada(new Date("2026-03-14T00:00:00.000Z"), new Date("2026-10-01T15:00:00.000Z"))).toBe("14 de marzo de 2026");
  });

  it("sin fecha de evento usa la de publicación, en hora argentina", () => {
    // 01:30 UTC del 2 de octubre son las 22:30 del 1 de octubre en Buenos Aires.
    expect(fechaDePortada(null, new Date("2026-10-02T01:30:00.000Z"))).toBe("1 de octubre de 2026");
  });

  it("sin ninguna, no hay fecha", () => {
    expect(fechaDePortada(null, null)).toBeNull();
  });
});

describe("textoCantidades", () => {
  it("arma «n fotos · s secciones» con singular y sin secciones si no hay", () => {
    expect(textoCantidades(120, 3)).toBe("120 fotos · 3 secciones");
    expect(textoCantidades(1, 1)).toBe("1 foto · 1 sección");
    expect(textoCantidades(1500, 0)).toBe("1.500 fotos");
    expect(textoCantidades(0, 0)).toBeNull();
  });
});
