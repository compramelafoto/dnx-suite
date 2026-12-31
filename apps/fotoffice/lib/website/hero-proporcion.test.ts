import { describe, expect, it } from "vitest";
import { proporcionDelBanner } from "./hero-proporcion";

/**
 * El alto «según la foto»: el banner toma la proporción de las fotos para no recortarlas.
 *
 * Con varias fotos de distinta forma hay que elegir una sola proporción, y se elige la más
 * angosta (la más alta en relación a su ancho). Al revés, la foto más alta quedaría cortada
 * arriba y abajo, que es exactamente lo que este alto viene a evitar.
 */
describe("proporcionDelBanner", () => {
  it("con una sola foto, toma su proporción", () => {
    expect(proporcionDelBanner([1.5])).toBe(1.5);
  });

  it("con varias, toma la más angosta para que ninguna se recorte", () => {
    expect(proporcionDelBanner([2.4, 1.5, 1.78])).toBe(1.5);
  });

  it("sin fotos medidas todavía, no impone ninguna proporción", () => {
    expect(proporcionDelBanner([])).toBeNull();
  });

  it("ignora medidas imposibles en vez de romper el banner", () => {
    expect(proporcionDelBanner([0, -3, Number.NaN, Infinity, 1.5])).toBe(1.5);
    expect(proporcionDelBanner([0, Number.NaN])).toBeNull();
  });

  /*
    Una foto muy apaisada (una panorámica) daría un banner de 80 píxeles de alto, y una muy
    vertical uno de tres pantallas. Se acota a algo que siga siendo un banner.
  */
  it("no deja un banner ni ridículamente bajo ni más alto que la pantalla", () => {
    expect(proporcionDelBanner([6])).toBe(3);
    expect(proporcionDelBanner([0.3])).toBe(0.75);
  });
});
