import { describe, expect, it } from "vitest";
import { rutaInternaGaleria } from "./ruta-interna";

describe("rutaInternaGaleria", () => {
  it("lleva el enlace del cliente a la ruta interna sin el marco del sitio", () => {
    expect(rutaInternaGaleria("/w/dnx/galeria/AbC123")).toBe("/galeria-cliente/dnx/AbC123");
    expect(rutaInternaGaleria("/w/dnx/galeria/AbC123/")).toBe("/galeria-cliente/dnx/AbC123");
    expect(rutaInternaGaleria("/w/dnx/galeria/AbC123/descargas")).toBe("/galeria-cliente/dnx/AbC123/descargas");
    expect(rutaInternaGaleria("/w/dnx/galeria/AbC123/imprimir")).toBe("/galeria-cliente/dnx/AbC123/imprimir");
  });
  it("acepta un token real (base64url, con guiones y guiones bajos)", () => {
    expect(rutaInternaGaleria("/w/dnx-estudio/galeria/aB-_9xYz")).toBe("/galeria-cliente/dnx-estudio/aB-_9xYz");
  });
  it("cualquier otra dirección devuelve null", () => {
    expect(rutaInternaGaleria("/w/dnx/blog")).toBeNull();
    expect(rutaInternaGaleria("/w/dnx/galeria")).toBeNull();
    expect(rutaInternaGaleria("/w/dnx/galeria/")).toBeNull();
    expect(rutaInternaGaleria("/w/dnx/galeria/../x")).toBeNull();
    expect(rutaInternaGaleria("/w/dnx/galeria/AbC123/../../x")).toBeNull();
    expect(rutaInternaGaleria("/w/DNX/galeria/AbC123")).toBeNull();
    expect(rutaInternaGaleria("/galeria/AbC123")).toBeNull();
    expect(rutaInternaGaleria("/w/dnx/galerias/AbC123")).toBeNull();
  });
});
