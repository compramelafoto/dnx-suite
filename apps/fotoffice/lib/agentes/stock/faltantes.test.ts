import { describe, expect, it } from "vitest";
import { mostrarFaltaAlgo, demandaSinCargar, esRepetido, normalizarTexto, type FaltanteCorto } from "./faltantes";

/** Un instante en hora argentina. */
const ar = (s: string) => new Date(`${s}-03:00`);
const AHORA = ar("2026-12-31T18:00:00");

const faltante = (d: Partial<FaltanteCorto> = {}): FaltanteCorto => ({
  id: "f1", productId: "p1", texto: null, motivo: "AGOTADO", userId: 20, creadoEn: ar("2026-12-31T09:00:00"), ...d,
});

describe("normalizarTexto", () => {
  it("pasa a minúsculas, quita acentos y junta los espacios", () => {
    expect(normalizarTexto("  Álbum   DE  Comunión\n")).toBe("album de comunion");
  });
});

describe("esRepetido", () => {
  const nuevo = { productId: "p1", motivo: "AGOTADO" as const, userId: 20 };

  it("es repetido con el mismo producto, motivo y persona el mismo día", () => {
    expect(esRepetido(nuevo, [faltante()], AHORA)).toBe(true);
  });

  it("no es repetido si cambia el motivo, el producto o la persona", () => {
    expect(esRepetido({ ...nuevo, motivo: "POCO" }, [faltante()], AHORA)).toBe(false);
    expect(esRepetido({ ...nuevo, productId: "p2" }, [faltante()], AHORA)).toBe(false);
    expect(esRepetido({ ...nuevo, userId: 21 }, [faltante()], AHORA)).toBe(false);
  });

  it("el día es el de Argentina, no el de UTC", () => {
    // 30/12 a las 23:00 en Argentina ya es 31/12 en UTC.
    expect(esRepetido(nuevo, [faltante({ creadoEn: ar("2026-12-30T23:00:00") })], AHORA)).toBe(false);
    // 31/12 a las 22:00 en Argentina ya es 1/1 en UTC.
    expect(esRepetido(nuevo, [faltante()], ar("2026-12-31T22:00:00"))).toBe(true);
  });

  it("sin producto compara el texto normalizado", () => {
    const delDia = [faltante({ productId: null, texto: "Álbum 30x30" })];
    expect(esRepetido({ texto: "album  30X30", motivo: "AGOTADO", userId: 20 }, delDia, AHORA)).toBe(true);
    expect(esRepetido({ texto: "album 20x20", motivo: "AGOTADO", userId: 20 }, delDia, AHORA)).toBe(false);
  });
});

describe("demandaSinCargar", () => {
  const pedido = (texto: string, d: Partial<FaltanteCorto> = {}) =>
    faltante({ productId: null, texto, motivo: "PEDIDO_SIN_STOCK", creadoEn: ar("2026-12-20T10:00:00"), ...d });

  it("agrupa el mismo pedido escrito distinto", () => {
    const lista = [
      pedido("Portarretratos 20x30 Blanco"),
      pedido("portarretratos  20x30 blanco"),
      pedido("PORTARRETRATOS 20x30 BLANCO "),
    ];
    expect(demandaSinCargar(lista, 3, AHORA)).toEqual([{ texto: "Portarretratos 20x30 Blanco", veces: 3 }]);
  });

  it("con dos pedidos no informa nada", () => {
    expect(demandaSinCargar([pedido("Marco"), pedido("marco")], 3, AHORA)).toEqual([]);
  });

  it("no cuenta otros motivos, los que tienen producto ni los de hace más de 30 días", () => {
    const lista = [
      pedido("Marco"),
      pedido("Marco"),
      pedido("Marco", { motivo: "AGOTADO" }),
      pedido("Marco", { productId: "p1" }),
      pedido("Marco", { creadoEn: ar("2026-11-30T10:00:00") }),
    ];
    expect(demandaSinCargar(lista, 3, AHORA)).toEqual([]);
    expect(demandaSinCargar(lista, 2, AHORA)).toEqual([{ texto: "Marco", veces: 2 }]);
  });
});

describe("mostrarFaltaAlgo", () => {
  it("sólo con los agentes vigentes y un responsable de Stock", () => {
    expect(mostrarFaltaAlgo({ vigentes: true, responsableUserId: 7 })).toBe(true);
    expect(mostrarFaltaAlgo({ vigentes: false, responsableUserId: 7 })).toBe(false);
    expect(mostrarFaltaAlgo({ vigentes: true, responsableUserId: null })).toBe(false);
    expect(mostrarFaltaAlgo({ vigentes: false, responsableUserId: null })).toBe(false);
  });
});
