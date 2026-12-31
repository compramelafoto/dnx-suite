import { describe, expect, it } from "vitest";
import { leerCorreosPegados, preseleccionarEstudiante } from "./cuentas-pantalla";

const padron = [
  { estudianteId: "e1", apellido: "PÉREZ", nombre: "Juan" },
  { estudianteId: "e2", apellido: "GÓMEZ DÍAZ", nombre: "Ana Laura" },
  { estudianteId: "e3", apellido: "Ruiz", nombre: "Sol" },
];

describe("leerCorreosPegados", () => {
  it("asigna el correo por apellido y nombre, sin importar tildes ni mayúsculas", () => {
    const r = leerCorreosPegados("Perez Juan\tjuan@x.com\nGOMEZ DIAZ Ana Laura\tana@x.com", padron);
    expect(r.asignaciones).toEqual([
      { estudianteId: "e1", email: "juan@x.com" },
      { estudianteId: "e2", email: "ana@x.com" },
    ]);
    expect(r.noEncontrados).toEqual([]);
  });

  it("acepta «Apellido, Nombre» y reporta los renglones sin coincidencia", () => {
    const r = leerCorreosPegados("Ruiz, Sol\tsol@x.com\nNadie Perdido\tp@x.com\n\nsin correo aca", padron);
    expect(r.asignaciones).toEqual([{ estudianteId: "e3", email: "sol@x.com" }]);
    expect(r.noEncontrados).toEqual(["Nadie Perdido", "sin correo aca"]);
  });

  it("no asigna dos veces al mismo estudiante: gana el último", () => {
    const r = leerCorreosPegados("Ruiz Sol\ta@x.com\nRuiz Sol\tb@x.com", padron);
    expect(r.asignaciones).toEqual([{ estudianteId: "e3", email: "b@x.com" }]);
  });

  it("no adivina cuando dos estudiantes tienen el mismo nombre", () => {
    const dup = [...padron, { estudianteId: "e4", apellido: "Ruiz", nombre: "Sol" }];
    const r = leerCorreosPegados("Ruiz Sol\ta@x.com", dup);
    expect(r.asignaciones).toEqual([]);
    expect(r.noEncontrados).toEqual(["Ruiz Sol"]);
  });
});

describe("preseleccionarEstudiante", () => {
  it("elige al estudiante cuyo nombre coincide con «Apellido, Nombre»", () => {
    expect(preseleccionarEstudiante("Gómez Díaz, Ana Laura", padron)).toBe("e2");
    expect(preseleccionarEstudiante("pérez, juan", padron)).toBe("e1");
  });
  it("devuelve null si no coincide o es ambiguo", () => {
    expect(preseleccionarEstudiante("Otra, Persona", padron)).toBeNull();
    const dup = [...padron, { estudianteId: "e4", apellido: "Ruiz", nombre: "Sol" }];
    expect(preseleccionarEstudiante("Ruiz, Sol", dup)).toBeNull();
  });
});
