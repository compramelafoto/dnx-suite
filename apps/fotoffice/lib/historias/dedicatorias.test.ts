import { describe, expect, it } from "vitest";
import { dedicatoriasEntre, nacimientoValido, tituloCumple, tituloDedicatoria, type GaleriaFestejo } from "./dedicatorias";

const xv: GaleriaFestejo = {
  id: "xv1", tipo: "XV", fechaEvento: "2025-03-08", fechaFestejo: "2025-03-08",
  nombres: "Lupe", revisar: false, historiasActivas: true,
};
const boda: GaleriaFestejo = {
  id: "b1", tipo: "BODA", fechaEvento: "2023-05-20", fechaFestejo: "2023-05-20",
  nombres: "Ana y Leo", revisar: false, historiasActivas: true,
};

describe("tituloDedicatoria", () => {
  it("XV hasta 20 es «Felices N», después «Feliz cumple»", () => {
    expect(tituloDedicatoria("XV", 1)).toBe("Felices 16");
    expect(tituloDedicatoria("XV", 5)).toBe("Felices 20");
    expect(tituloDedicatoria("XV", 6)).toBe("Feliz cumple");
  });
  it("BODA es aniversario", () => {
    expect(tituloDedicatoria("BODA", 3)).toBe("Feliz aniversario");
  });
});

describe("dedicatoriasEntre", () => {
  it("XV: 08/03/2026 «Felices 16» con nombres", () => {
    const r = dedicatoriasEntre([xv], "2026-03-01", "2026-03-10");
    expect(r).toEqual([
      { galeriaId: "xv1", motivo: "CUMPLE", anio: 2026, fecha: "2026-03-08", titulo: "Felices 16", texto: "Lupe" },
    ]);
  });
  it("XV 2031 es «Feliz cumple»", () => {
    const r = dedicatoriasEntre([xv], "2031-03-01", "2031-03-10");
    expect(r[0].titulo).toBe("Feliz cumple");
  });
  it("nada el mismo año del evento", () => {
    expect(dedicatoriasEntre([xv], "2025-03-01", "2025-03-31")).toEqual([]);
  });
  it("BODA: aniversario cada año", () => {
    const r = dedicatoriasEntre([boda], "2024-05-01", "2024-05-31");
    expect(r[0]).toMatchObject({ motivo: "ANIVERSARIO", anio: 2024, fecha: "2024-05-20", titulo: "Feliz aniversario" });
  });
  it("rango inclusivo y cruzando año", () => {
    const g = { ...boda, fechaFestejo: "2020-01-04", fechaEvento: "2020-01-04" };
    const h = { ...boda, id: "b2", fechaFestejo: "2020-12-28", fechaEvento: "2020-12-28" };
    const r = dedicatoriasEntre([g, h], "2026-12-28", "2027-01-04");
    expect(r.map((x) => x.fecha)).toEqual(["2026-12-28", "2027-01-04"]);
  });
  it("29/02 pasa al 28/02 en años no bisiestos", () => {
    const g = { ...boda, fechaFestejo: "2024-02-29", fechaEvento: "2024-02-29" };
    expect(dedicatoriasEntre([g], "2025-02-27", "2025-03-02")[0].fecha).toBe("2025-02-28");
    expect(dedicatoriasEntre([g], "2028-02-27", "2028-03-02")[0].fecha).toBe("2028-02-29");
  });
  it("excluye revisar e historiasActivas=false; nombres null", () => {
    const gs = [
      { ...boda, id: "a", revisar: true },
      { ...boda, id: "b", historiasActivas: false },
      { ...boda, id: "c", nombres: null },
    ];
    const r = dedicatoriasEntre(gs, "2024-05-01", "2024-05-31");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ galeriaId: "c", texto: null });
  });
  it("XV del 31/12 que pasó la medianoche: el primer cumple es el 01/01 del año siguiente y cumple 16", () => {
    const g = { id: "g", tipo: "XV" as const, fechaEvento: "2025-12-31", fechaFestejo: "2026-01-01", nombres: "Luz", revisar: false, historiasActivas: true };
    expect(dedicatoriasEntre([g], "2025-12-25", "2026-01-10")).toEqual([]);
    expect(dedicatoriasEntre([g], "2026-12-25", "2027-01-10").map((d) => [d.fecha, d.titulo])).toEqual([["2027-01-01", "Felices 16"]]);
  });
});

describe("cumpleaños con fecha de nacimiento", () => {
  // Nacida el 20/03/2010, fiesta el 08/03/2025 (antes de cumplir los 15).
  const conNac: GaleriaFestejo = { ...xv, fechaNacimiento: "2010-03-20" };

  it("nacimientoValido: entre 14 y 16 años el día de la fiesta", () => {
    expect(nacimientoValido("2010-03-20", "2025-03-08")).toBe(true);
    expect(nacimientoValido("2009-12-24", "2025-03-07")).toBe(true);
    expect(nacimientoValido("2025-09-05", "2025-09-12")).toBe(false); // año mal cargado
    expect(nacimientoValido("2005-01-01", "2025-03-08")).toBe(false);
    expect(nacimientoValido(null, "2025-03-08")).toBe(false);
  });
  it("tituloCumple: «Felices N» hasta 20, después «Feliz cumple»", () => {
    expect(tituloCumple(15)).toBe("Felices 15");
    expect(tituloCumple(20)).toBe("Felices 20");
    expect(tituloCumple(21)).toBe("Feliz cumple");
  });
  it("el saludo sale el día del cumpleaños, no el de la fiesta", () => {
    const r = dedicatoriasEntre([conNac], "2026-03-01", "2026-03-31");
    expect(r).toEqual([
      { galeriaId: "xv1", motivo: "CUMPLE", anio: 2026, fecha: "2026-03-20", titulo: "Felices 16", texto: "Lupe" },
    ]);
  });
  it("si cumple 15 después de la fiesta, ese mismo año sale «Felices 15»", () => {
    const r = dedicatoriasEntre([conNac], "2025-03-01", "2025-03-31");
    expect(r).toEqual([
      { galeriaId: "xv1", motivo: "CUMPLE", anio: 2025, fecha: "2025-03-20", titulo: "Felices 15", texto: "Lupe" },
    ]);
  });
  it("nada el día de la fiesta ni antes", () => {
    const g: GaleriaFestejo = { ...xv, fechaNacimiento: "2010-03-08" };
    expect(dedicatoriasEntre([g], "2025-01-01", "2025-12-31")).toEqual([]);
    expect(dedicatoriasEntre([g], "2026-03-08", "2026-03-08")[0]?.titulo).toBe("Felices 16");
  });
  it("nacida un 29/02: se saluda el 28/02 en los años no bisiestos", () => {
    const g: GaleriaFestejo = { ...xv, fechaFestejo: "2023-03-04", fechaNacimiento: "2008-02-29" };
    expect(dedicatoriasEntre([g], "2025-02-01", "2025-03-01")[0]).toMatchObject({ fecha: "2025-02-28", titulo: "Felices 17" });
  });
  it("una fecha de nacimiento que no cierra se ignora (sale en la fecha de la fiesta)", () => {
    const g: GaleriaFestejo = { ...xv, fechaNacimiento: "2025-03-20" };
    expect(dedicatoriasEntre([g], "2026-03-01", "2026-03-31")[0]).toMatchObject({ fecha: "2026-03-08", titulo: "Felices 16" });
  });
  it("a las bodas no les cambia nada", () => {
    const g: GaleriaFestejo = { ...boda, fechaNacimiento: "1990-01-01" };
    expect(dedicatoriasEntre([g], "2024-05-01", "2024-05-31")[0]).toMatchObject({ fecha: "2024-05-20" });
  });
});
