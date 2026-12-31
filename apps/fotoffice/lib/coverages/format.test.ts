import { describe, expect, it } from "vitest";
import {
  fechaArgentina,
  fechaDeInstante,
  fechaHoraArgentina,
  fechaHoraDeInstante,
  horaArgentina,
  horaDeInstante,
} from "./format";

/**
 * Las fechas como se escriben acá.
 *
 * `26.09.2026`, con puntos. El formato lo fija el diseño y no es decorativo: una fecha leída
 * al revés —26 de septiembre contra 9 de junio— manda a un fotógrafo el día equivocado.
 *
 * Hay dos familias y se leen distinto. `fechaArgentina` y compañía muestran **horarios
 * cargados en un formulario**, que la columna guarda como hora de reloj argentina sin zona y
 * por lo tanto no se convierten. `fechaDeInstante` y compañía muestran **instantes que estampó
 * el sistema** (`createdAt`), que son UTC de verdad y sí se convierten, a la zona de Argentina
 * y no a la del servidor: Vercel corre en UTC y una postulación de las 22 h aparecería al día
 * siguiente. La regla completa, con la evidencia de producción, en `./hora-local.ts`.
 */
describe("fechaArgentina (horarios cargados)", () => {
  it("escribe con puntos, día primero", () => {
    expect(fechaArgentina(new Date("2026-09-26T17:00:00Z"))).toBe("26.09.2026");
  });

  it("rellena con cero los días y meses de un dígito", () => {
    expect(fechaArgentina(new Date("2026-01-05T15:00:00Z"))).toBe("05.01.2026");
  });

  it("no corre el día: muestra el que se cargó", () => {
    // Una cobertura cargada a las 22:30 del 26 queda en la columna como `2026-09-26 22:30`.
    // Convertirla de UTC la mostraba a las 19:30; leerla como hora de reloj la deja donde va.
    expect(fechaArgentina(new Date("2026-09-26T22:30:00Z"))).toBe("26.09.2026");
    expect(horaArgentina(new Date("2026-09-26T22:30:00Z"))).toBe("22:30");
  });
});

describe("horaArgentina (horarios cargados)", () => {
  it("escribe la hora en 24 h", () => {
    expect(horaArgentina(new Date("2026-09-26T17:00:00Z"))).toBe("17:00");
  });

  it("la medianoche es 00:00", () => {
    expect(horaArgentina(new Date("2026-09-26T00:00:00Z"))).toBe("00:00");
  });
});

describe("fechaHoraArgentina (horarios cargados)", () => {
  it("junta las dos", () => {
    expect(fechaHoraArgentina(new Date("2026-09-26T17:00:00Z"))).toBe("26.09.2026, 17:00");
  });
});

/**
 * EL TESTIGO. La cobertura SC-2026-0002 de producción.
 *
 * La organización cargó «de 17:30 a 21:30» y escribió a mano, en «Momentos clave»:
 * «Lo más imp es de 18 a 20». En la columna hay `2026-12-22 17:30`, que Prisma devuelve como
 * un `Date` cuyo `toISOString()` es `2026-12-22T17:30:00.000Z`.
 *
 * Si la pantalla dijera 14:30 a 18:30 —lo que decía— la frase de la organización quedaría
 * afuera del horario mostrado: no se puede cubrir «de 18 a 20» una actividad que termina
 * 18:30. La frase es la prueba de que los números de la columna YA SON hora argentina.
 */
describe("el testigo de producción", () => {
  it("muestra la hora que cargó la organización, no tres horas antes", () => {
    const startsAt = new Date("2026-12-22T17:30:00.000Z"); // lo que hay en la columna
    const endsAt = new Date("2026-12-22T21:30:00.000Z");
    expect(fechaHoraArgentina(startsAt)).toBe("22.12.2026, 17:30");
    expect(horaArgentina(endsAt)).toBe("21:30");
  });
});

/**
 * Los instantes del sistema sí se convierten. Son la otra familia, y mezclarlas es lo que
 * corría la hora tres horas.
 */
describe("fechaDeInstante / horaDeInstante (instantes del sistema)", () => {
  it("convierte de UTC a hora argentina", () => {
    expect(horaDeInstante(new Date("2026-09-26T17:00:00Z"))).toBe("14:00");
    expect(fechaHoraDeInstante(new Date("2026-09-26T17:00:00Z"))).toBe("26.09.2026, 14:00");
  });

  it("usa la zona de Argentina, no la del servidor", () => {
    // 2026-09-27T01:30 UTC son las 22:30 del 26 en Argentina: una postulación creada de noche
    // no tiene que aparecer con la fecha del día siguiente.
    expect(fechaDeInstante(new Date("2026-09-27T01:30:00Z"))).toBe("26.09.2026");
  });

  it("la medianoche es 00:00 y no 24:00", () => {
    expect(horaDeInstante(new Date("2026-09-26T03:00:00Z"))).toBe("00:00");
  });
});
