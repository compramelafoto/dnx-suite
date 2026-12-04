import { describe, expect, it } from "vitest";
import { SEGUNDOS_POR_DIAPOSITIVA, idsAPrecargar, siguienteIndice } from "./presentacion-diapositivas";

describe("presentación de diapositivas", () => {
  it("dura 4 segundos por foto", () => {
    expect(SEGUNDOS_POR_DIAPOSITIVA).toBe(4);
  });

  it("siguienteIndice avanza y vuelve a 0 al final", () => {
    expect(siguienteIndice(4, 5)).toBe(0);
    expect(siguienteIndice(1, 5)).toBe(2);
    expect(siguienteIndice(0, 1)).toBe(0);
    expect(siguienteIndice(0, 0)).toBe(0);
  });

  it("idsAPrecargar toma las próximas en forma circular, sin repetir ni incluir la actual", () => {
    expect(idsAPrecargar(4, ["a", "b", "c", "d", "e"])).toEqual(["a", "b", "c"]);
    expect(idsAPrecargar(0, ["a", "b", "c", "d", "e"])).toEqual(["b", "c", "d"]);
    expect(idsAPrecargar(0, ["a"])).toEqual([]);
    expect(idsAPrecargar(0, ["a", "b"])).toEqual(["b"]);
    expect(idsAPrecargar(0, [])).toEqual([]);
  });
});

import { VIDA_VISTA_MS, idsAPedir, vistaVencida } from "./presentacion-diapositivas";

describe("vigencia de las vistas y pedido por lotes", () => {
  const ids = Array.from({ length: 30 }, (_, i) => `f${i}`);
  const T = 1_000_000;

  it("vistaVencida: sin dato o con 50 minutos o más", () => {
    expect(vistaVencida(undefined, T)).toBe(true);
    expect(vistaVencida(T, T + VIDA_VISTA_MS - 1)).toBe(false);
    expect(vistaVencida(T, T + VIDA_VISTA_MS)).toBe(true);
  });

  it("al empezar pide un lote de 12 desde la actual", () => {
    const r = idsAPedir({ actual: 0, ids, llegadas: {}, enCamino: new Set(), ahora: T });
    expect(r).toEqual(ids.slice(0, 12));
  });

  it("con la actual y las 3 próximas vigentes no pide nada (nada de un pedido por diapositiva)", () => {
    const llegadas = Object.fromEntries(ids.slice(0, 12).map((id) => [id, T]));
    for (let a = 0; a <= 8; a++) expect(idsAPedir({ actual: a, ids, llegadas, enCamino: new Set(), ahora: T + 1000 })).toEqual([]);
  });

  it("cuando quedan menos de 3 por delante, pide otro lote completo y no repite lo vigente", () => {
    const llegadas = Object.fromEntries(ids.slice(0, 12).map((id) => [id, T]));
    const r = idsAPedir({ actual: 9, ids, llegadas, enCamino: new Set(), ahora: T + 1000 });
    expect(r).toHaveLength(12);
    expect(r[0]).toBe("f12");
    expect(r).not.toContain("f9");
  });

  it("renueva las vencidas y respeta las que ya están en camino", () => {
    const llegadas = { f0: T, f1: T, f2: T, f3: T };
    const ahora = T + VIDA_VISTA_MS + 1;
    const r = idsAPedir({ actual: 0, ids, llegadas, enCamino: new Set(["f1"]), ahora, lote: 3 });
    expect(r).toEqual(["f0", "f2", "f3"]);
  });

  it("circular y con pocas fotos", () => {
    expect(idsAPedir({ actual: 1, ids: ["a", "b"], llegadas: {}, enCamino: new Set(), ahora: T })).toEqual(["b", "a"]);
    expect(idsAPedir({ actual: 0, ids: [], llegadas: {}, enCamino: new Set(), ahora: T })).toEqual([]);
  });

  it("una foto que el servidor no devolvió no se vuelve a pedir (ni frena el pedido de las demás)", () => {
    const llegadas = Object.fromEntries(ids.slice(0, 12).filter((id) => id !== "f2").map((id) => [id, T]));
    const sin = new Set(["f2"]);
    expect(idsAPedir({ actual: 0, ids, llegadas, enCamino: new Set(), noDisponibles: sin, ahora: T })).toEqual([]);
    expect(idsAPedir({ actual: 0, ids, llegadas: {}, enCamino: new Set(), noDisponibles: sin, ahora: T })).not.toContain("f2");
  });
});
