import { describe, expect, it } from "vitest";
import { tipoDeNombre, trabajosQueEsperanLaSeleccion } from "./seleccion-para";

const SESION = { id: "lib-sesion", nombre: "Fotografía o Video de Cumpleaños de 15 - Fotolibro sesión 15 Años" };
const FIESTA = { id: "lib-fiesta", nombre: "Fotografía o Video de Cumpleaños de 15 - Fotolibro de Evento Fiesta de 15" };

describe("tipoDeNombre", () => {
  it("reconoce sesión y evento, sin importar tildes ni mayúsculas", () => {
    expect(tipoDeNombre("SESIÓN Alma")).toBe("SESION");
    expect(tipoDeNombre("Sesión Previa 15 Años")).toBe("SESION");
    expect(tipoDeNombre("Fiesta XV Alma")).toBe("EVENTO");
    expect(tipoDeNombre("Cobertura Fotográfica 15 Años")).toBe("EVENTO");
    expect(tipoDeNombre("Alma")).toBeNull();
  });

  it("un fotolibro de la sesión es de la sesión aunque diga «15 años»", () => {
    expect(tipoDeNombre(SESION.nombre)).toBe("SESION");
    expect(tipoDeNombre(FIESTA.nombre)).toBe("EVENTO");
  });
});

describe("trabajosQueEsperanLaSeleccion", () => {
  it("con un solo fotolibro en el pedido, la selección es para él", () => {
    expect(trabajosQueEsperanLaSeleccion({ nombre: "Alma", trabajoDueno: "Cobertura" }, [FIESTA])).toEqual(["lib-fiesta"]);
  });

  it("la galería de la fiesta mueve sólo el fotolibro de la fiesta (caso Melina)", () => {
    const g = { nombre: "Fiesta XV Alma", trabajoDueno: "Fotografía o Video de Cumpleaños de 15 - Cobertura Fotográfica 15 Años" };
    expect(trabajosQueEsperanLaSeleccion(g, [SESION, FIESTA])).toEqual(["lib-fiesta"]);
  });

  it("la galería de la sesión mueve sólo el fotolibro de la sesión", () => {
    expect(trabajosQueEsperanLaSeleccion({ nombre: "Sesión Alma", trabajoDueno: "Sesión Previa" }, [SESION, FIESTA])).toEqual(["lib-sesion"]);
  });

  it("sin nombre que lo diga, mira el trabajo dueño de la galería", () => {
    expect(trabajosQueEsperanLaSeleccion({ nombre: "Alma", trabajoDueno: "Sesión Previa 15 Años" }, [SESION, FIESTA])).toEqual(["lib-sesion"]);
  });

  it("si no se puede saber cuál es, no mueve ninguno", () => {
    expect(trabajosQueEsperanLaSeleccion({ nombre: "Alma", trabajoDueno: "Fotos" }, [SESION, FIESTA])).toEqual([]);
    const otroDeFiesta = { id: "lib-2", nombre: "Fotolibro fiesta para la abuela" };
    expect(trabajosQueEsperanLaSeleccion({ nombre: "Fiesta", trabajoDueno: "Cobertura" }, [FIESTA, otroDeFiesta])).toEqual([]);
  });
});
