import { describe, expect, it } from "vitest";
import { fechaHoraArgentina, horaArgentina } from "./format";
import {
  escribirHoraLocal,
  horaLocalDeAhora,
  instanteDeHoraLocal,
  leerHoraLocal,
  partesDeHoraLocal,
} from "./hora-local";
import { parseCoverageRequest } from "./request-form";
import { datetimeLocalValue } from "./generar-cobertura";

/**
 * Que la hora que ve una persona sea la que se cargó.
 *
 * ── Por qué este archivo no depende de la zona de la máquina ──
 *
 * `TZ` no se toca en ningún test de acá, y es a propósito: **ninguna de estas funciones mira
 * la zona de la máquina**, y eso es justamente lo que se está probando. Antes de este arreglo
 * sí dependía: `new Date("2026-12-22T17:30")` daba las 17:30 UTC en Vercel y las 20:30 UTC en
 * una computadora de Rosario. El test `no depende de la zona de la máquina` lo deja explícito
 * comparando contra el viejo camino.
 */

describe("leerHoraLocal", () => {
  it("guarda los números que escribió la persona, sin convertir", () => {
    expect(leerHoraLocal("2026-12-22T17:30")?.toISOString()).toBe("2026-12-22T17:30:00.000Z");
  });

  it("no depende de la zona de la máquina", () => {
    // El viejo camino. En UTC daba 17:30; en cualquier otra zona, otra cosa. La prueba de que
    // dependía de la máquina: si esto corre fuera de UTC, los dos valores NO coinciden.
    const viejo = new Date("2026-12-22T17:30");
    const desfasajeDeLaMaquina = viejo.getTimezoneOffset(); // 0 sólo si la máquina está en UTC
    if (desfasajeDeLaMaquina !== 0) {
      expect(viejo.toISOString()).not.toBe("2026-12-22T17:30:00.000Z");
    }
    // El camino nuevo da lo mismo acá, en Vercel y en Rosario.
    expect(leerHoraLocal("2026-12-22T17:30")?.toISOString()).toBe("2026-12-22T17:30:00.000Z");
  });

  it("un campo `date` sin hora queda a las 00:00", () => {
    expect(leerHoraLocal("2027-01-05")?.toISOString()).toBe("2027-01-05T00:00:00.000Z");
  });

  it("rechaza lo que no es una fecha", () => {
    expect(leerHoraLocal("cuando sea")).toBeNull();
    expect(leerHoraLocal("2026-13-45T99:99")).toBeNull();
    expect(leerHoraLocal("")).toBeNull();
    expect(leerHoraLocal(undefined)).toBeNull();
  });

  it("rechaza un día que no existe en vez de correrlo de mes", () => {
    // `Date.UTC(2026, 1, 31)` no falla: se va al 3 de marzo. Una cobertura agendada tres días
    // después en silencio es peor que un aviso de error.
    expect(leerHoraLocal("2026-02-31T10:00")).toBeNull();
  });
});

describe("escribirHoraLocal", () => {
  it("es la vuelta exacta de leerHoraLocal", () => {
    const texto = "2026-12-22T17:30";
    expect(escribirHoraLocal(leerHoraLocal(texto)!)).toBe(texto);
  });

  it("rellena con cero", () => {
    expect(escribirHoraLocal(new Date("2026-01-05T08:05:00.000Z"))).toBe("2026-01-05T08:05");
  });
});

describe("partesDeHoraLocal", () => {
  it("devuelve los números de reloj guardados", () => {
    expect(partesDeHoraLocal(new Date("2026-12-22T17:30:00.000Z"))).toEqual({
      anio: 2026,
      mes: 12,
      dia: 22,
      hora: 17,
      minuto: 30,
    });
  });
});

/**
 * EL CASO QUE IMPORTA, de punta a punta: lo que la organización escribe, lo que queda
 * guardado, lo que vuelve al formulario y lo que se ve en pantalla y en el correo.
 *
 * El testigo es real: la cobertura SC-2026-0002 de producción tiene `2026-12-22 17:30` a
 * `21:30` y la organización escribió a mano, en «Momentos clave», «Lo más imp es de 18 a 20».
 * Si la pantalla mostrara 14:30 a 18:30 —lo que mostraba— esa franja quedaría afuera del
 * horario: no se cubre «de 18 a 20» una actividad que termina 18:30.
 */
describe("de la carga a la pantalla", () => {
  const campos = {
    orgName: "Manos a la Obra",
    contactName: "María Pérez",
    contactEmail: "contacto@manos.org",
    contactPhone: "3415551234",
    eventTitle: "Maratón solidaria",
    city: "Rosario",
    startsAt: "2026-12-22T17:30",
    endsAt: "2026-12-22T21:30",
    keyMoments: "Lo más imp es de 18 a 20",
  };

  it("la hora que ve una persona es la que cargó la organización", () => {
    const r = parseCoverageRequest(campos);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    // 1. Lo que se guarda: los mismos números que hay hoy en producción.
    expect(r.data.startsAt.toISOString()).toBe("2026-12-22T17:30:00.000Z");
    expect(r.data.endsAt.toISOString()).toBe("2026-12-22T21:30:00.000Z");
    expect(r.data.durationMinutes).toBe(240);

    // 2. Lo que se ve en pantalla y en el correo (los dos usan estos helpers).
    expect(fechaHoraArgentina(r.data.startsAt)).toBe("22.12.2026, 17:30");
    expect(horaArgentina(r.data.endsAt)).toBe("21:30");

    // 3. Lo que la frase de la organización exige: «de 18 a 20» cae adentro.
    const inicio = partesDeHoraLocal(r.data.startsAt).hora;
    const fin = partesDeHoraLocal(r.data.endsAt).hora;
    expect(inicio).toBeLessThanOrEqual(18);
    expect(fin).toBeGreaterThanOrEqual(20);

    // 4. Lo que vuelve al formulario del panel: igual a lo que se cargó.
    expect(datetimeLocalValue(r.data.startsAt)).toBe(campos.startsAt);
    expect(datetimeLocalValue(r.data.endsAt)).toBe(campos.endsAt);
  });

  it("las coberturas históricas se leen con el mismo criterio", () => {
    // SC-2016-0001, importada de la planilla de Foto Positiva. La nota de importación dice
    // «17.45hs» y la columna dice `2016-02-26 17:45`: la planilla anotaba hora de reloj, igual
    // que el formulario. Así que el arreglo las acomoda, no las corre al revés.
    expect(fechaHoraArgentina(new Date("2016-02-26T17:45:00.000Z"))).toBe("26.02.2016, 17:45");
    // SC-2016-0002, «21 hs». Con la lectura vieja aparecía a las 18:00.
    expect(fechaHoraArgentina(new Date("2016-04-02T21:00:00.000Z"))).toBe("02.04.2016, 21:00");
  });
});

describe("instanteDeHoraLocal", () => {
  it("las 9:00 de reloj argentino son las 12:00 UTC", () => {
    const relojNueveDeLaManana = leerHoraLocal("2026-12-14T09:00")!;
    expect(instanteDeHoraLocal(relojNueveDeLaManana).toISOString()).toBe("2026-12-14T12:00:00.000Z");
  });

  it("la medianoche de reloj cae el mismo día a las 03:00 UTC", () => {
    expect(instanteDeHoraLocal(leerHoraLocal("2026-12-14T00:00")!).toISOString()).toBe(
      "2026-12-14T03:00:00.000Z",
    );
  });
});

describe("horaLocalDeAhora", () => {
  it("es la inversa exacta de instanteDeHoraLocal", () => {
    const reloj = leerHoraLocal("2026-12-14T09:00")!;
    expect(horaLocalDeAhora(instanteDeHoraLocal(reloj)).getTime()).toBe(reloj.getTime());
  });

  it("a las 01:00 UTC el reloj argentino todavía marca el día anterior", () => {
    const partes = partesDeHoraLocal(horaLocalDeAhora(new Date("2026-12-15T01:00:00.000Z")));
    expect([partes.dia, partes.hora]).toEqual([14, 22]);
  });
});
