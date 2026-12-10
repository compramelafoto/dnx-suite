import { describe, expect, it } from "vitest";
import {
  armarIcsDeCobertura,
  enlaceGoogleCalendar,
  horarioQueAplica,
  type EventoParaAgendar,
} from "./calendario";
import { leerHoraLocal } from "./hora-local";

/** Un instante de verdad: el momento en que se baja el archivo. */
const AHORA = new Date("2026-12-10T18:30:00.000Z");

function evento(cambios: Partial<EventoParaAgendar> = {}): EventoParaAgendar {
  return {
    assignmentId: "asg-1",
    institucion: "Club Social",
    tituloCobertura: "Maratón solidaria",
    rol: "Fotógrafo de pista",
    empieza: leerHoraLocal("2026-12-14T09:00")!,
    termina: leerHoraLocal("2026-12-14T13:00")!,
    direccion: "Av. Pellegrini 1200",
    ciudad: "Rosario",
    queLlevar: null,
    enlaceAsignacion: "https://fotoffice.com/portal/coberturas/asignacion/asg-1",
    ...cambios,
  };
}

describe("armarIcsDeCobertura", () => {
  it("escribe las horas en UTC, no los números del reloj", () => {
    const ics = armarIcsDeCobertura(evento(), AHORA);
    expect(ics).toContain("DTSTART:20261214T120000Z");
    expect(ics).toContain("DTEND:20261214T160000Z");
  });

  it("el UID sale de la asignación, así bajarlo dos veces no duplica el evento", () => {
    expect(armarIcsDeCobertura(evento({ assignmentId: "asg-1" }), AHORA)).toContain(
      "UID:cobertura-asg-1@",
    );
  });

  it("escapa las comas, los punto y coma y los saltos de línea del título y la dirección", () => {
    const ics = armarIcsDeCobertura(
      evento({ tituloCobertura: "Cena anual, 2026", direccion: "San Martín 123; piso 2\nTimbre B" }),
      AHORA,
    );
    expect(ics).toContain("Cena anual\\, 2026");
    expect(ics).toContain("San Martín 123\\; piso 2\\nTimbre B");
  });

  it("el título lleva la institución, para reconocerlo en un calendario lleno", () => {
    expect(armarIcsDeCobertura(evento(), AHORA)).toContain("SUMMARY:Maratón solidaria — Club Social");
  });

  it("lleva el rol, qué llevar y el enlace a la pantalla, y NO el briefing privado", () => {
    const ics = armarIcsDeCobertura(evento({ queLlevar: "Cámara y lente 50mm" }), AHORA);
    expect(ics).toContain("Fotógrafo de pista");
    expect(ics).toContain("Cámara y lente 50mm");
    expect(ics).toContain("/portal/coberturas/asignacion/asg-1");
  });

  it("termina cada línea con CRLF y cierra el calendario", () => {
    const ics = armarIcsDeCobertura(evento(), AHORA);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("enlaceGoogleCalendar", () => {
  it("manda las fechas en UTC en el parámetro dates", () => {
    expect(enlaceGoogleCalendar(evento())).toContain("dates=20261214T120000Z%2F20261214T160000Z");
  });

  it("no manda a Google qué hay que llevar ni el enlace de la asignación", () => {
    const url = enlaceGoogleCalendar(evento({ queLlevar: "Cámara y lente 50mm" }));
    expect(url).not.toContain("50mm");
    expect(url).not.toContain("asignacion");
  });

  it("escapa la dirección en el parámetro location", () => {
    expect(enlaceGoogleCalendar(evento({ direccion: "San Martín 123, piso 2" }))).toContain(
      "location=San+Mart%C3%ADn+123%2C+piso+2",
    );
  });
});

describe("horarioQueAplica", () => {
  const cobertura = {
    startsAt: leerHoraLocal("2026-12-14T08:00")!,
    endsAt: leerHoraLocal("2026-12-14T22:00")!,
  };

  it("usa el horario del rol cuando lo tiene", () => {
    const rol = {
      startsAt: leerHoraLocal("2026-12-14T09:00")!,
      endsAt: leerHoraLocal("2026-12-14T13:00")!,
    };
    const { empieza, termina } = horarioQueAplica(rol, cobertura);
    expect([empieza.getTime(), termina.getTime()]).toEqual([
      rol.startsAt.getTime(),
      rol.endsAt.getTime(),
    ]);
  });

  it("cae al de la cobertura cuando el rol no tiene ninguno", () => {
    const { empieza, termina } = horarioQueAplica({ startsAt: null, endsAt: null }, cobertura);
    expect([empieza.getTime(), termina.getTime()]).toEqual([
      cobertura.startsAt.getTime(),
      cobertura.endsAt.getTime(),
    ]);
  });

  it("resuelve cada punta por su lado: inicio del rol, fin de la cobertura", () => {
    const soloInicio = leerHoraLocal("2026-12-14T09:00")!;
    const { empieza, termina } = horarioQueAplica(
      { startsAt: soloInicio, endsAt: null },
      cobertura,
    );
    expect([empieza.getTime(), termina.getTime()]).toEqual([
      soloInicio.getTime(),
      cobertura.endsAt.getTime(),
    ]);
  });

  it("y al revés: inicio de la cobertura, fin del rol", () => {
    const soloFin = leerHoraLocal("2026-12-14T13:00")!;
    const { empieza, termina } = horarioQueAplica({ startsAt: null, endsAt: soloFin }, cobertura);
    expect([empieza.getTime(), termina.getTime()]).toEqual([
      cobertura.startsAt.getTime(),
      soloFin.getTime(),
    ]);
  });
});
