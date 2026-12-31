import { describe, expect, it } from "vitest";
import { dentroDelHorario, horarioSugerido, textoDelHorario, type HorarioPunto } from "./horario";

const LAVALLE: HorarioPunto = { horaDesde: 8, horaHasta: 19, dias: [1, 2, 3, 4, 5, 6] };

describe("horario del punto de recepción", () => {
  it("jueves 17 h está dentro del horario", () => {
    expect(dentroDelHorario(LAVALLE, new Date("2026-12-10T20:00:00Z"))).toBe(true);
  });
  it("domingo 10 h está fuera (no abre)", () => {
    expect(dentroDelHorario(LAVALLE, new Date("2026-12-13T13:00:00Z"))).toBe(false);
  });
  it("respeta la hora de apertura y de cierre", () => {
    expect(dentroDelHorario(LAVALLE, new Date("2026-12-10T22:30:00Z"))).toBe(false); // 19:30
    expect(dentroDelHorario(LAVALLE, new Date("2026-12-10T10:30:00Z"))).toBe(false); // 7:30
    expect(dentroDelHorario(LAVALLE, new Date("2026-12-10T21:30:00Z"))).toBe(true); // 18:30
  });
  it("sugiere el lunes a las 8 h si el pedido cae en domingo", () => {
    const s = horarioSugerido(LAVALLE, new Date("2026-12-13T13:00:00Z"), new Date("2026-12-10T15:00:00Z"));
    expect(s.toISOString()).toBe("2026-12-14T11:00:00.000Z");
  });
  it("si el horario pedido es válido y futuro, lo redondea hacia arriba a la hora en punto", () => {
    const s = horarioSugerido(LAVALLE, new Date("2026-12-10T20:20:00Z"), new Date("2026-12-10T15:00:00Z"));
    expect(s.toISOString()).toBe("2026-12-10T21:00:00.000Z");
    const justo = horarioSugerido(LAVALLE, new Date("2026-12-10T20:00:00Z"), new Date("2026-12-10T15:00:00Z"));
    expect(justo.toISOString()).toBe("2026-12-10T20:00:00.000Z");
  });
  it("nunca sugiere algo que ya pasó", () => {
    const s = horarioSugerido(LAVALLE, new Date("2026-12-10T12:00:00Z"), new Date("2026-12-10T20:10:00Z"));
    expect(s.toISOString()).toBe("2026-12-10T21:00:00.000Z");
  });
  it("describe el horario", () => {
    expect(textoDelHorario(LAVALLE)).toBe("de lunes a sábado, de 8 a 19 h");
  });
  it("el sábado usa su propio horario si lo tiene; si no, el de la semana", () => {
    const conSabado: HorarioPunto = { ...LAVALLE, horaDesdeSabado: 9, horaHastaSabado: 14 };
    // Sábado 12/12/2026.
    expect(dentroDelHorario(conSabado, new Date("2026-12-12T16:00:00Z"))).toBe(true); // 13 h
    expect(dentroDelHorario(conSabado, new Date("2026-12-12T18:00:00Z"))).toBe(false); // 15 h
    expect(dentroDelHorario(conSabado, new Date("2026-12-12T11:00:00Z"))).toBe(false); // 8 h
    expect(dentroDelHorario(LAVALLE, new Date("2026-12-12T18:00:00Z"))).toBe(true); // 15 h, sin horario propio
    expect(dentroDelHorario(conSabado, new Date("2026-12-10T21:30:00Z"))).toBe(true); // jueves 18:30, no cambia
    // Pedido el sábado a las 16 h: el siguiente turno es el lunes a las 8.
    expect(horarioSugerido(conSabado, new Date("2026-12-12T19:00:00Z"), new Date("2026-12-10T15:00:00Z")).toISOString()).toBe("2026-12-14T11:00:00.000Z");
    expect(textoDelHorario(conSabado)).toBe("de lunes a sábado, de 8 a 19 h (el sábado, de 9 a 14 h)");
    expect(textoDelHorario({ ...conSabado, dias: [1, 2, 3, 4, 5] })).toBe("de lunes a viernes, de 8 a 19 h");
  });
});
