import { describe, expect, it } from "vitest";
import { leAlcanzaLaConvocatoria, type AlcanceDeConvocatoria } from "./alcance";

/** Una convocatoria abierta a todo el padrón: el caso por defecto. */
function paraTodos(): AlcanceDeConvocatoria {
  return { visibility: "TODOS", visibilityValues: [] };
}

describe("leAlcanzaLaConvocatoria", () => {
  it("`TODOS` le llega a cualquiera, incluso a un perfil vacío", () => {
    expect(leAlcanzaLaConvocatoria(paraTodos(), { coverageZones: [], specialties: [] })).toBe(true);
  });

  it("por zona, le llega a quien cubre esa zona", () => {
    const call = { visibility: "POR_ZONA", visibilityValues: ["Rosario", "Funes"] };
    expect(leAlcanzaLaConvocatoria(call, { coverageZones: ["Funes"], specialties: [] })).toBe(true);
  });

  it("por zona, no le llega a quien cubre otras zonas", () => {
    const call = { visibility: "POR_ZONA", visibilityValues: ["Rosario"] };
    expect(
      leAlcanzaLaConvocatoria(call, { coverageZones: ["Santa Fe"], specialties: [] }),
    ).toBe(false);
  });

  it("por especialidad, mira las especialidades y no las zonas", () => {
    const call = { visibility: "POR_ESPECIALIDAD", visibilityValues: ["Retrato"] };
    expect(
      leAlcanzaLaConvocatoria(call, { coverageZones: ["Retrato"], specialties: ["Deporte"] }),
    ).toBe(false);
    expect(
      leAlcanzaLaConvocatoria(call, { coverageZones: [], specialties: ["Retrato"] }),
    ).toBe(true);
  });

  /**
   * Las dos listas las tipea gente distinta en momentos distintos: la zona de la convocatoria la
   * escribe quien coordina, la del perfil la escribió la voluntaria cuando se dio de alta. Pedir
   * que coincidan carácter por carácter es pedir que se equivoque una de las dos.
   */
  it("compara sin distinguir mayúsculas, acentos ni espacios de sobra", () => {
    const call = { visibility: "POR_ZONA", visibilityValues: ["  CÓRDOBA "] };
    expect(leAlcanzaLaConvocatoria(call, { coverageZones: ["cordoba"], specialties: [] })).toBe(
      true,
    );
  });

  /**
   * El caso que decide si el módulo deja gente afuera por un dato que nadie cargó. Es
   * voluntariado: un perfil incompleto tiene que recibir el aviso igual, y que la persona
   * decida. Mandar un correo de más molesta; no enterarse de que hacía falta gente, no.
   */
  it("un perfil sin zonas cargadas recibe igual una convocatoria por zona", () => {
    const call = { visibility: "POR_ZONA", visibilityValues: ["Rosario"] };
    expect(leAlcanzaLaConvocatoria(call, { coverageZones: [], specialties: [] })).toBe(true);
  });

  it("un perfil sin especialidades cargadas recibe igual una convocatoria por especialidad", () => {
    const call = { visibility: "POR_ESPECIALIDAD", visibilityValues: ["Retrato"] };
    expect(leAlcanzaLaConvocatoria(call, { coverageZones: [], specialties: [] })).toBe(true);
  });

  /**
   * «Por zona» sin ninguna zona elegida no es «para nadie»: es un filtro que quien coordina
   * dejó a medio llenar. Tratarlo como «para nadie» publicaría una convocatoria que no le
   * aparece a una sola persona, sin decirlo en ningún lugar.
   */
  it("un filtro sin valores equivale a `TODOS`", () => {
    expect(
      leAlcanzaLaConvocatoria(
        { visibility: "POR_ZONA", visibilityValues: [] },
        { coverageZones: ["Rosario"], specialties: [] },
      ),
    ).toBe(true);
    expect(
      leAlcanzaLaConvocatoria(
        { visibility: "POR_ZONA", visibilityValues: ["  ", ""] },
        { coverageZones: ["Rosario"], specialties: [] },
      ),
    ).toBe(true);
  });

  /**
   * Un valor que este código no conoce —porque alguien agregó una tercera forma de filtrar y se
   * olvidó de acá— tiene que dejar pasar a todos, no esconder la convocatoria del padrón
   * entero. El modo de fallar de un filtro de difusión es «llegó a más gente», nunca «no llegó
   * a nadie y nadie se enteró».
   */
  it("una forma de filtrar que este código no conoce no esconde la convocatoria", () => {
    expect(
      leAlcanzaLaConvocatoria(
        { visibility: "POR_LO_QUE_SEA", visibilityValues: ["x"] },
        { coverageZones: ["Rosario"], specialties: [] },
      ),
    ).toBe(true);
  });
});
