import { describe, expect, it } from "vitest";
import { conSufijo, nombreDeAlbumDeCobertura, urlNameDeTitulo } from "./nombres";

describe("urlNameDeTitulo", () => {
  it("arranca con mayúscula, como exige SmugMug", () => {
    expect(urlNameDeTitulo("jornada de salud")).toBe("Jornada-de-salud");
  });

  it("cambia los espacios por guiones y no deja dos seguidos", () => {
    expect(urlNameDeTitulo("Feria   del  libro")).toBe("Feria-del-libro");
  });

  it("saca los acentos y la eñe", () => {
    expect(urlNameDeTitulo("Día del niño en Añatuya")).toBe("Dia-del-nino-en-Anatuya");
  });

  it("saca todo lo que no sea letra, número o guión", () => {
    expect(urlNameDeTitulo("Colecta 2026: ¡vamos!")).toBe("Colecta-2026-vamos");
  });

  it("no deja guiones al principio ni al final", () => {
    expect(urlNameDeTitulo("—  cierre  —")).toBe("Cierre");
  });

  it("cuando no queda nada usable, deja un nombre que SmugMug acepta", () => {
    expect(urlNameDeTitulo("¿?¡!")).toBe("Album");
    expect(urlNameDeTitulo("")).toBe("Album");
  });

  it("cuando empieza con número, le antepone una letra", () => {
    // SmugMug exige que el primer carácter sea una letra mayúscula.
    expect(urlNameDeTitulo("2026 colecta")).toBe("A2026-colecta");
  });

  it("no pasa de 60 caracteres y no corta dejando un guión colgado", () => {
    const largo = urlNameDeTitulo("a".repeat(80));
    expect(largo.length).toBe(60);
    const conCorte = urlNameDeTitulo(`${"a".repeat(59)} bbbb`);
    expect(conCorte.length).toBeLessThanOrEqual(60);
    expect(conCorte.endsWith("-")).toBe(false);
  });
});

describe("conSufijo", () => {
  it("suma el número al final", () => {
    expect(conSufijo("Jornada-de-salud", 2)).toBe("Jornada-de-salud-2");
  });

  it("recorta para que el total siga entrando en 60", () => {
    const base = "A".repeat(60);
    const r = conSufijo(base, 10);
    expect(r.length).toBe(60);
    expect(r.endsWith("-10")).toBe(true);
  });
});

describe("nombreDeAlbumDeCobertura", () => {
  it("lleva el título del evento y su fecha", () => {
    expect(
      nombreDeAlbumDeCobertura({
        titulo: "Jornada de salud",
        inicio: new Date("2026-03-15T13:00:00.000Z"),
      }),
    ).toBe("Jornada de salud — 15/03/2026");
  });

  it("usa la fecha en hora de Argentina, no la del servidor", () => {
    // 00:30 UTC del 16 es todavía el 15 a la noche en Argentina (UTC-3).
    expect(
      nombreDeAlbumDeCobertura({
        titulo: "Cena",
        inicio: new Date("2026-03-16T00:30:00.000Z"),
      }),
    ).toBe("Cena — 15/03/2026");
  });

  it("recorta un título larguísimo sin perder la fecha", () => {
    const r = nombreDeAlbumDeCobertura({
      titulo: "x".repeat(200),
      inicio: new Date("2026-03-15T13:00:00.000Z"),
    });
    expect(r.endsWith(" — 15/03/2026")).toBe(true);
    expect(r.length).toBeLessThanOrEqual(100);
  });

  it("sin título usable, igual dice de qué día es", () => {
    expect(
      nombreDeAlbumDeCobertura({ titulo: "   ", inicio: new Date("2026-03-15T13:00:00.000Z") }),
    ).toBe("Cobertura — 15/03/2026");
  });
});
