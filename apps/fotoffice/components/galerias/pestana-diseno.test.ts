import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Prueba de fuente de la pestaña «Diseño» (como `componentes-cliente.test.ts`): es un componente de cliente, no
 * arrastra módulos de servidor y muestra las cinco partes que el estudio tiene que encontrar.
 */
const ARCHIVO = join(__dirname, "pestana-diseno.tsx");
const fuente = () => readFileSync(ARCHIVO, "utf8");

describe("pestaña Diseño", () => {
  it("existe y es un componente de cliente", () => {
    expect(existsSync(ARCHIVO)).toBe(true);
    expect(fuente()).toMatch(/^\s*["']use client["']/);
  });

  it("no importa módulos de servidor", () => {
    const f = fuente();
    expect(f).not.toMatch(/["']server-only["']/);
    expect(f).not.toMatch(/from ["']@repo\/db["']/);
    expect(f).not.toMatch(/from ["']@aws-sdk\//);
  });

  it.each(["Portada", "Grilla", "Foto de portada", "Secciones", "Música"])("muestra «%s»", (texto) => {
    expect(fuente()).toContain(texto);
  });

  it("guarda con las acciones ya hechas y usa el punto de foco", () => {
    const f = fuente();
    for (const nombre of [
      "guardarPresentacionGaleriaAction", "establecerPortadaAction", "pedirSubidaPortadaAction", "quitarPortadaSubidaAction",
      "pedirSubidaMusicaAction", "confirmarMusicaAction", "quitarMusicaAction",
      "crearSeccionAction", "editarSeccionAction", "borrarSeccionAction", "ordenarSeccionesAction", "posicionDeFoco",
    ]) {
      expect(f).toContain(nombre);
    }
    expect(f).toContain("/portada/confirmar");
  });

  it("exporta PestanaDiseno", () => {
    expect(fuente()).toMatch(/export function PestanaDiseno\(/);
  });
});
