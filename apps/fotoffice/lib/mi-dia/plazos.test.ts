import { describe, expect, it } from "vitest";
import { debeCrearse, fechaAnclada, ocurrenciaSemanal, origenKey } from "./plazos";

const base = { eventDate: "2027-03-20", creadoEn: "2026-12-01", hechoEn: null, hoy: "2026-12-22" };

describe("fechaAnclada", () => {
  it("EVENTO cuenta desde la fecha del evento", () => {
    expect(fechaAnclada({ ancla: "EVENTO", days: -7 }, base)).toEqual({ fecha: "2027-03-13" });
    expect(fechaAnclada({ ancla: "EVENTO", days: -7 }, { ...base, eventDate: null })).toBeNull();
  });

  it("CITA cuenta desde la cita del trabajo, no desde el evento; sin cita espera", () => {
    expect(fechaAnclada({ ancla: "CITA", days: -7 }, { ...base, citaEn: "2027-01-15" })).toEqual({ fecha: "2027-01-08" });
    expect(fechaAnclada({ ancla: "CITA", days: 2 }, { ...base, citaEn: "2027-01-15" })).toEqual({ fecha: "2027-01-17" });
    expect(fechaAnclada({ ancla: "CITA", days: -7 }, { ...base, citaEn: null })).toBeNull();
    expect(fechaAnclada({ ancla: "CITA", days: -7 }, base)).toBeNull();
  });

  it("ETAPA no se calcula acá", () => {
    expect(fechaAnclada({ ancla: "ETAPA", days: 3 }, base)).toBeNull();
  });

  it("AL_CREAR cuenta desde la creación", () => {
    expect(fechaAnclada({ ancla: "AL_CREAR", days: 2 }, base)).toEqual({ fecha: "2026-12-03" });
  });

  it("HECHO cuenta desde que ocurrió", () => {
    const c = { eventDate: null, creadoEn: "2026-12-01", hoy: "2027-01-10" };
    expect(fechaAnclada({ ancla: "HECHO", days: 3 }, { ...c, hechoEn: "2027-01-10" })).toEqual({ fecha: "2027-01-13" });
    expect(fechaAnclada({ ancla: "HECHO", days: 3 }, { ...c, hechoEn: null })).toBeNull();
  });

  it("SI_NO_HECHO sólo cuando venció y sigue sin hacerse", () => {
    const c = { eventDate: "2027-01-01", creadoEn: "2026-12-01", hechoEn: null, hoy: "2027-01-13" };
    expect(fechaAnclada({ ancla: "SI_NO_HECHO", days: 12 }, c)).toEqual({ fecha: "2027-01-13" });
    expect(fechaAnclada({ ancla: "SI_NO_HECHO", days: 12 }, { ...c, hechoEn: "2027-01-05" })).toBeNull();
    expect(fechaAnclada({ ancla: "SI_NO_HECHO", days: 12 }, { ...c, hoy: "2027-01-12" })).toBeNull();
    expect(fechaAnclada({ ancla: "SI_NO_HECHO", days: 12 }, { ...c, eventDate: null })).toBeNull();
  });

  it("ANUAL avisa hasta una semana antes", () => {
    const c = { eventDate: "2025-11-21", creadoEn: "2025-08-01", hechoEn: null };
    const m = { ancla: "ANUAL", days: 0 } as const;
    expect(fechaAnclada(m, { ...c, hoy: "2026-11-15" })).toEqual({ fecha: "2026-11-21", anio: 2026 });
    expect(fechaAnclada(m, { ...c, hoy: "2026-11-14" })).toEqual({ fecha: "2026-11-21", anio: 2026 });
    expect(fechaAnclada(m, { ...c, hoy: "2026-11-21" })).toEqual({ fecha: "2026-11-21", anio: 2026 });
    expect(fechaAnclada(m, { ...c, hoy: "2026-11-10" })).toBeNull();
    expect(fechaAnclada(m, { ...c, hoy: "2026-11-22" })).toBeNull();
  });

  it("ANUAL nunca cae en el año del evento", () => {
    expect(
      fechaAnclada({ ancla: "ANUAL", days: 0 }, { eventDate: "2026-11-21", creadoEn: "2026-08-01", hechoEn: null, hoy: "2026-11-15" }),
    ).toBeNull();
  });

  it("ANUAL cruza el fin de año", () => {
    expect(
      fechaAnclada({ ancla: "ANUAL", days: 0 }, { eventDate: "2025-01-02", creadoEn: "2024-12-01", hechoEn: null, hoy: "2026-12-29" }),
    ).toEqual({ fecha: "2027-01-02", anio: 2027 });
  });

  it("ANUAL pasa el 29/02 al 28/02 en años no bisiestos", () => {
    const c = { eventDate: "2024-02-29", creadoEn: "2024-01-01", hechoEn: null };
    expect(fechaAnclada({ ancla: "ANUAL", days: 0 }, { ...c, hoy: "2027-02-25" })).toEqual({ fecha: "2027-02-28", anio: 2027 });
    expect(fechaAnclada({ ancla: "ANUAL", days: 0 }, { ...c, hoy: "2028-02-25" })).toEqual({ fecha: "2028-02-29", anio: 2028 });
  });
});

describe("origenKey", () => {
  it("usa la clave compartida por pedido, o por recorrido si no hay pedido", () => {
    const p = { templateId: "t1", journeyId: "j1", claveCompartida: "pre-evento:confirmar-horarios" };
    expect(origenKey({ ...p, pedidoId: "p1" })).toBe("clave:p1:pre-evento:confirmar-horarios");
    expect(origenKey({ ...p, pedidoId: null })).toBe("clave:j1:pre-evento:confirmar-horarios");
  });

  it("sin clave usa plantilla y recorrido, con el año si viene", () => {
    expect(origenKey({ templateId: "t1", journeyId: "j1", claveCompartida: null, pedidoId: "p1" })).toBe("tpl:t1:j1");
    expect(origenKey({ templateId: "t1", journeyId: "j1", claveCompartida: null, pedidoId: "p1", anio: 2027 })).toBe("tpl:t1:j1:2027");
  });
});

describe("debeCrearse", () => {
  it("no crea tareas vencidas para recorridos anteriores al encendido", () => {
    const p = { hoy: "2026-12-22", encendidoDesde: "2026-12-22" };
    expect(debeCrearse({ ...p, fecha: "2026-12-20", recorridoCreadoEn: "2026-11-01" })).toBe(false);
    expect(debeCrearse({ ...p, fecha: "2026-12-22", recorridoCreadoEn: "2026-11-01" })).toBe(true);
    expect(debeCrearse({ ...p, fecha: "2026-12-20", recorridoCreadoEn: "2026-12-22" })).toBe(true);
  });
});

describe("ocurrenciaSemanal", () => {
  // Viernes 08/01/2027, 15:00 en Argentina = 18:00 UTC.
  const eve = { diaSemana: 4, horaMin: 900, desde: "2027-01-08" };

  it("aparece recién a la hora indicada", () => {
    expect(ocurrenciaSemanal(eve, new Date("2027-01-08T17:59:00Z"))).toBeNull();
    expect(ocurrenciaSemanal(eve, new Date("2027-01-08T18:00:00Z"))?.fecha).toBe("2027-01-08");
  });

  it("respeta «desde» y el día de la semana", () => {
    expect(ocurrenciaSemanal(eve, new Date("2027-01-01T18:30:00Z"))).toBeNull();
    expect(ocurrenciaSemanal(eve, new Date("2027-01-09T18:30:00Z"))).toBeNull();
  });

  it("arma una clave distinta por semana", () => {
    expect(ocurrenciaSemanal(eve, new Date("2027-01-15T18:30:00Z"))?.origenKey("f1")).toBe("fija:f1:2027-01-15");
  });
});
