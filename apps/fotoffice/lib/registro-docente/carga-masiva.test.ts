import { describe, expect, it } from "vitest";
import { claveDeUnidad, leerTextoDeClases, loteDeRespuestaIa, MAX_CLASES_POR_CARGA, textoDeLote } from "./carga-masiva";

const leer = (t: string) => {
  const r = leerTextoDeClases(t);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("leerTextoDeClases", () => {
  it("una clase por renglón, sin unidades: van a una unidad sin título", () => {
    const r = leer("Las invasiones inglesas\n\nEl Cabildo abierto\n");
    expect(r.clases).toBe(2);
    expect(r.lote.unidades).toEqual([
      {
        titulo: null,
        clases: [
          { titulo: "Las invasiones inglesas", temas: "", tarea: null, paraTraer: null },
          { titulo: "El Cabildo abierto", temas: "", tarea: null, paraTraer: null },
        ],
      },
    ]);
  });

  it("unidades con número, temas con guion o sangría, tarea y para traer", () => {
    const r = leer(
      [
        "Unidad 1: La Revolución de Mayo",
        "Clase 1: Las invasiones inglesas",
        "- Causas",
        "  Consecuencias",
        "Tarea: leer páginas 12 a 15",
        "Traer: mapa político de América",
        "2. El Cabildo abierto",
        "UNIDAD II - Las guerras de independencia",
        "San Martín y el cruce de los Andes",
      ].join("\n"),
    );
    expect(r.clases).toBe(3);
    const [u1, u2] = r.lote.unidades;
    expect(u1.titulo).toBe("La Revolución de Mayo");
    expect(u1.clases[0]).toEqual({
      titulo: "Las invasiones inglesas",
      temas: "Causas\nConsecuencias",
      tarea: "leer páginas 12 a 15",
      paraTraer: "mapa político de América",
    });
    expect(u1.clases[1].titulo).toBe("El Cabildo abierto");
    expect(u2.titulo).toBe("Las guerras de independencia");
    expect(u2.clases.map((c) => c.titulo)).toEqual(["San Martín y el cruce de los Andes"]);
  });

  it("«Unidad 3» sola lleva ese nombre; «Unidades de medida», «Eje cafetero» y «25 de Mayo» son clases", () => {
    const r = leer("Unidad 3\nUnidades de medida\nEje cafetero\n25 de Mayo");
    expect(r.lote.unidades[0].titulo).toBe("Unidad 3");
    expect(r.lote.unidades[0].clases.map((c) => c.titulo)).toEqual(["Unidades de medida", "Eje cafetero", "25 de Mayo"]);
  });

  it("una lista pegada con viñetas: cada viñeta es una clase, y lo que tiene sangría es su tema", () => {
    const r = leer("- Presentación de la materia\n    - Normas de convivencia\n- Diagnóstico\n• Repaso");
    expect(r.lote.unidades[0].clases.map((c) => c.titulo)).toEqual(["Presentación de la materia", "Diagnóstico", "Repaso"]);
    expect(r.lote.unidades[0].clases[0].temas).toBe("Normas de convivencia");
  });

  it("sin clases o con demasiadas, explica qué pasa", () => {
    const vacio = leerTextoDeClases("\n  \nUnidad 1: Sola\n");
    expect(vacio).toEqual({ ok: false, error: "No encontramos ninguna clase. Escribí una clase por renglón." });
    const muchas = leerTextoDeClases(Array.from({ length: MAX_CLASES_POR_CARGA + 1 }, (_, i) => `Clase ${i + 1}: tema`).join("\n"));
    expect(muchas.ok).toBe(false);
  });

  it("textoDeLote y leer de nuevo dan el mismo lote", () => {
    const r = leer("Unidad 1: Mayo\nInvasiones\n- Causas\nTarea: leer\nTraer: mapa\nUnidad 2: Independencia\nSan Martín");
    expect(leer(textoDeLote(r.lote)).lote).toEqual(r.lote);
  });
});

describe("claveDeUnidad", () => {
  it("ignora mayúsculas, acentos y el «Unidad N:» de adelante", () => {
    expect(claveDeUnidad("Unidad 2: La Revolución")).toBe(claveDeUnidad("la revolucion"));
  });
});

describe("loteDeRespuestaIa", () => {
  it("valida la forma y descarta lo que no sirve", () => {
    const lote = loteDeRespuestaIa({
      unidades: [
        { titulo: "Unidad 1: Mayo", clases: [{ titulo: " Invasiones ", temas: ["Causas", "", "Consecuencias"], tarea: "", paraTraer: "Mapa" }, { titulo: "" }, 3] },
        "basura",
        { titulo: "", clases: [] },
      ],
    });
    expect(lote).toEqual({
      unidades: [{ titulo: "Mayo", clases: [{ titulo: "Invasiones", temas: "Causas\nConsecuencias", tarea: null, paraTraer: "Mapa" }] }],
    });
    expect(loteDeRespuestaIa({ unidades: [] })).toBeNull();
    expect(loteDeRespuestaIa("hola")).toBeNull();
  });
});
