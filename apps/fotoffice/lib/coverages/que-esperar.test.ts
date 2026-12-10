import { describe, expect, it } from "vitest";
import { leerHoraLocal } from "./hora-local";
import { cuantoFalta, queEsperarDeLaPostulacion } from "./que-esperar";
import { applicationStatusPortalLabel } from "./states";

/** Un instante: la postulación la estampó el sistema. */
const ANOTADA = new Date("2026-12-09T15:00:00.000Z");

describe("queEsperarDeLaPostulacion", () => {
  it("una postulación recién entrada dice cuándo se anotó y que le van a avisar", () => {
    expect(queEsperarDeLaPostulacion("RECIBIDA", new Date("2026-12-09T15:00:00.000Z"))).toBe(
      "Te anotaste el 9 dic. Cuando se arme el equipo te avisamos por correo.",
    );
  });

  it("una preseleccionada dice que la tienen en cuenta", () => {
    expect(queEsperarDeLaPostulacion("PRESELECCIONADA", ANOTADA)).toBe(
      "Te tienen en cuenta. Cuando se arme el equipo te avisamos por correo.",
    );
  });

  it("una seleccionada manda a mirar el bloque de arriba", () => {
    expect(queEsperarDeLaPostulacion("SELECCIONADA", ANOTADA)).toBe(
      "Quedaste. Los detalles están arriba, en «Lo que viene».",
    );
  });

  it("una no seleccionada reusa la frase amable que ya existe", () => {
    expect(queEsperarDeLaPostulacion("NO_SELECCIONADA", ANOTADA)).toBe(
      applicationStatusPortalLabel("NO_SELECCIONADA"),
    );
  });

  it("retirada y vencida tienen su propia frase", () => {
    expect(queEsperarDeLaPostulacion("RETIRADA", ANOTADA)).toBe("Te bajaste de esta convocatoria.");
    expect(queEsperarDeLaPostulacion("VENCIDA", ANOTADA)).toBe(
      "La convocatoria se cerró sin que se armara el equipo.",
    );
  });

  it("en revisión se lee igual que recibida", () => {
    expect(queEsperarDeLaPostulacion("EN_REVISION", ANOTADA)).toBe(
      queEsperarDeLaPostulacion("RECIBIDA", ANOTADA),
    );
  });

  it("un estado que no conoce cae en la etiqueta del portal, sin romper la pantalla", () => {
    expect(queEsperarDeLaPostulacion("ALGO_NUEVO", ANOTADA)).toBe(
      applicationStatusPortalLabel("ALGO_NUEVO"),
    );
  });

  it("la fecha sale de un instante, no de una hora de reloj", () => {
    expect(queEsperarDeLaPostulacion("RECIBIDA", new Date("2026-12-10T01:00:00.000Z"))).toContain(
      "9 dic",
    );
  });
});

describe("cuantoFalta", () => {
  // El evento es hora de reloj argentina; `ahora` es un instante real.
  const alas9 = (dia: string) => leerHoraLocal(`2026-12-${dia}T09:00`)!;
  const alas13 = (dia: string) => leerHoraLocal(`2026-12-${dia}T13:00`)!;

  it("un evento que ya empezó hoy dice «hoy», no «en 0 días»", () => {
    expect(cuantoFalta(alas9("14"), alas13("14"), new Date("2026-12-14T15:00:00.000Z"))).toBe("hoy");
  });

  it("el de mañana dice «mañana»", () => {
    expect(cuantoFalta(alas9("15"), alas13("15"), new Date("2026-12-14T15:00:00.000Z"))).toBe("mañana");
  });

  it("más lejos, cuenta los días", () => {
    expect(cuantoFalta(alas9("19"), alas13("19"), new Date("2026-12-14T15:00:00.000Z"))).toBe("en 5 días");
  });

  it("cuenta por día de calendario argentino, no por horas corridas", () => {
    // 01:00 UTC del 15 es todavía el 14 a las 22 en Argentina: el evento del 15 sigue siendo «mañana».
    expect(cuantoFalta(alas9("15"), alas13("15"), new Date("2026-12-15T01:00:00.000Z"))).toBe("mañana");
  });

  it("un evento pasado lo dice, para la columna de lo que falta entregar", () => {
    expect(cuantoFalta(alas9("08"), alas13("08"), new Date("2026-12-14T15:00:00.000Z"))).toBe("pasó hace 6 días");
  });

  it("un evento de varios días en curso dice «hoy», no «pasó ayer»", () => {
    // Del 12 a las 08:00 al 14 a las 20:00, mirado el 13 a la mañana: todavía está pasando.
    const empieza = leerHoraLocal("2026-12-12T08:00")!;
    const termina = leerHoraLocal("2026-12-14T20:00")!;
    expect(cuantoFalta(empieza, termina, new Date("2026-12-13T13:00:00.000Z"))).toBe("hoy");
  });

  it("el último día de un evento de varios también dice «hoy»", () => {
    const empieza = leerHoraLocal("2026-12-12T08:00")!;
    const termina = leerHoraLocal("2026-12-14T20:00")!;
    expect(cuantoFalta(empieza, termina, new Date("2026-12-14T13:00:00.000Z"))).toBe("hoy");
  });

  it("recién cuando terminó del todo dice que pasó", () => {
    const empieza = leerHoraLocal("2026-12-12T08:00")!;
    const termina = leerHoraLocal("2026-12-14T20:00")!;
    expect(cuantoFalta(empieza, termina, new Date("2026-12-15T13:00:00.000Z"))).toBe(
      "pasó hace 3 días",
    );
  });

  it("el de ayer no dice «pasó hace 1 días»", () => {
    expect(cuantoFalta(alas9("13"), alas13("13"), new Date("2026-12-14T15:00:00.000Z"))).toBe("pasó ayer");
  });
});
