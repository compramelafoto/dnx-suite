import { describe, expect, it } from "vitest";
import { horarioDelRol, renglonDeRol, rolesParaElAviso } from "./convocatoria-en-palabras";

/**
 * El horario propio de un rol.
 *
 * El caso que lo pide: «el fotógrafo de la apertura va de 8:30 a 9:30 y el del cierre de 12 a
 * 14». Las columnas `CoverageRole.startsAt` y `endsAt` existían desde el principio y estaban
 * siempre vacías porque no había pantalla.
 *
 * Lo delicado no es guardarlas: es **cuándo callarlas**. El formulario las precarga con el
 * horario del evento —para que quien gestiona el evento sólo corrija el rol que va en otro
 * tramo— y el efecto es que la mayoría de los roles quedan guardados con la hora del evento. Si
 * eso se imprimiera, cada aviso diría dos veces la misma hora y el voluntario tendría que
 * compararlas para descubrir que son la misma.
 *
 * Y las horas son el otro punto delicado: estas columnas son hora de reloj argentina SIN ZONA
 * (ver `hora-local.ts`), así que acá los `Date` se escriben con la hora que una persona tipeó y
 * se espera leer esa misma hora, no una corrida tres horas.
 */

const EVENTO = {
  startsAt: new Date("2026-12-11T08:30:00Z"),
  endsAt: new Date("2026-12-11T09:30:00Z"),
};

describe("el horario propio de un rol", () => {
  it("calla cuando el rol va todo el evento", () => {
    // El caso más común, justamente por la precarga del formulario.
    expect(
      horarioDelRol({
        roleStartsAt: EVENTO.startsAt,
        roleEndsAt: EVENTO.endsAt,
        coverageStartsAt: EVENTO.startsAt,
        coverageEndsAt: EVENTO.endsAt,
      }),
    ).toBeNull();
  });

  it("calla cuando el rol no tiene horario cargado", () => {
    expect(
      horarioDelRol({
        roleStartsAt: null,
        roleEndsAt: null,
        coverageStartsAt: EVENTO.startsAt,
        coverageEndsAt: EVENTO.endsAt,
      }),
    ).toBeNull();
  });

  it("dice sólo las horas cuando es el mismo día, con la hora que se cargó", () => {
    // Si leyera los campos locales en vez de los UTC, en una máquina de Rosario esto diría
    // «de 09:00 a 11:00» y en Vercel otra cosa. La hora cargada es la que vale.
    expect(
      horarioDelRol({
        roleStartsAt: new Date("2026-12-11T12:00:00Z"),
        roleEndsAt: new Date("2026-12-11T14:00:00Z"),
        coverageStartsAt: EVENTO.startsAt,
        coverageEndsAt: EVENTO.endsAt,
      }),
    ).toBe("de 12:00 a 14:00 hs");
  });

  it("agrega la fecha cuando el rol cruza la medianoche", () => {
    // Sin la fecha, «de 22:00 a 02:00» no dice de qué día es cada punta.
    const salida = horarioDelRol({
      roleStartsAt: new Date("2026-12-11T22:00:00Z"),
      roleEndsAt: new Date("2026-12-12T02:00:00Z"),
      coverageStartsAt: new Date("2026-12-11T20:00:00Z"),
      coverageEndsAt: new Date("2026-12-12T03:00:00Z"),
    });
    expect(salida).toContain("11.12.2026");
    expect(salida).toContain("12.12.2026");
  });

  it("con una sola punta cargada dice lo que sabe y no inventa la otra", () => {
    expect(
      horarioDelRol({
        roleStartsAt: new Date("2026-12-11T12:00:00Z"),
        roleEndsAt: null,
        coverageStartsAt: EVENTO.startsAt,
        coverageEndsAt: EVENTO.endsAt,
      }),
    ).toBe("desde las 12:00 hs");
    expect(
      horarioDelRol({
        roleStartsAt: null,
        roleEndsAt: new Date("2026-12-11T14:00:00Z"),
        coverageStartsAt: EVENTO.startsAt,
        coverageEndsAt: EVENTO.endsAt,
      }),
    ).toBe("hasta las 14:00 hs");
  });

  it("habla cuando el rol empieza igual pero termina antes", () => {
    // Media coincidencia no es coincidencia: si se callara por el inicio igual, quien se anota
    // creería que se queda hasta el final del evento.
    expect(
      horarioDelRol({
        roleStartsAt: EVENTO.startsAt,
        roleEndsAt: new Date("2026-12-11T09:00:00Z"),
        coverageStartsAt: EVENTO.startsAt,
        coverageEndsAt: EVENTO.endsAt,
      }),
    ).toBe("de 08:30 a 09:00 hs");
  });
});

describe("el horario del rol en el aviso", () => {
  const rolBase = {
    name: "Fotógrafos",
    vacancies: 2,
    requirements: null,
    minExperience: null,
    equipmentRequired: "flash",
    assignments: [] as { status: string }[],
  };

  it("va antes de qué hay que llevar", () => {
    // El horario decide si la persona puede ir; el equipo, cómo va. Primero lo que descarta.
    const [rol] = rolesParaElAviso(
      [
        {
          ...rolBase,
          startsAt: new Date("2026-12-11T12:00:00Z"),
          endsAt: new Date("2026-12-11T14:00:00Z"),
        },
      ],
      EVENTO,
    );
    const renglon = renglonDeRol(rol!);
    expect(renglon).toContain("Horario: de 12:00 a 14:00 hs");
    expect(renglon.indexOf("Horario:")).toBeLessThan(renglon.indexOf("Hace falta llevar:"));
  });

  it("no aparece cuando el rol va todo el evento", () => {
    const [rol] = rolesParaElAviso(
      [{ ...rolBase, startsAt: EVENTO.startsAt, endsAt: EVENTO.endsAt }],
      EVENTO,
    );
    expect(renglonDeRol(rol!)).not.toContain("Horario:");
    // Y lo demás sigue saliendo igual.
    expect(renglonDeRol(rol!)).toContain("Hace falta llevar: flash");
  });
});
