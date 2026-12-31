import { describe, expect, it } from "vitest";
import {
  DEMORA_POR_OMISION,
  FACTOR_ESTACIONAL_MAX,
  armarRenglones,
  cantidadSugerida,
  consumoDia,
  esUrgente,
  factorEstacional,
  hayQueComprar,
  porqueBase,
  type ItemCompra,
} from "./compra";

function item(cambios: Partial<ItemCompra> = {}): ItemCompra {
  return {
    productId: "p1",
    nombre: "Producto",
    stockQty: 100,
    minStockQty: null,
    unidadesPorCompra: null,
    unidadCompra: null,
    demoraDias: null,
    proveedorId: null,
    costoArs: null,
    consumo28: 0,
    consumoMesAnterior: null,
    consumoMismoMesAnioPasado: null,
    faltanteAbierto: null,
    esSiempre: false,
    ...cambios,
  };
}

const kit = item({
  productId: "kit",
  nombre: "Kit de papel",
  stockQty: 280,
  consumo28: 924,
  unidadesPorCompra: 640,
  unidadCompra: "kit",
  demoraDias: 3,
  proveedorId: "prov",
  costoArs: 50000,
});

describe("hayQueComprar", () => {
  it("compra el kit que alcanza 8 días con demora 3", () => {
    expect(consumoDia(kit)).toBe(33);
    expect(hayQueComprar(kit)).toBe(true);
  });

  it("no pierde un día de cobertura por los decimales", () => {
    // 9 × 28 / 18 = 14 días exactos: con demora 7 no hay que comprar.
    const i = item({ stockQty: 9, consumo28: 18, demoraDias: 7 });
    expect(hayQueComprar(i)).toBe(false);
    expect(porqueBase({ ...i, demoraDias: 8 })).toBe("Te alcanza para 14 días y el proveedor tarda 8.");
  });

  it("no compra con cobertura 30 y sin faltante", () => {
    expect(hayQueComprar(item({ stockQty: 30, consumo28: 28 }))).toBe(false);
  });

  it("usa 3 días de demora por omisión", () => {
    expect(DEMORA_POR_OMISION).toBe(3);
    expect(hayQueComprar(item({ stockQty: 9, consumo28: 28 }))).toBe(true);
    expect(hayQueComprar(item({ stockQty: 10, consumo28: 28 }))).toBe(false);
  });

  it("compra debajo del mínimo, no en el mínimo", () => {
    expect(hayQueComprar(item({ stockQty: 5, minStockQty: 10 }))).toBe(true);
    expect(hayQueComprar(item({ stockQty: 10, minStockQty: 10 }))).toBe(false);
  });

  it("POCO solo no alcanza para comprar", () => {
    expect(hayQueComprar(item({ faltanteAbierto: "POCO" }))).toBe(false);
    expect(hayQueComprar(item({ faltanteAbierto: "AGOTADO" }))).toBe(true);
    expect(hayQueComprar(item({ faltanteAbierto: "PEDIDO_SIN_STOCK" }))).toBe(true);
  });
});

describe("esUrgente", () => {
  it("solo lo de siempre con cobertura menor que demora + 2", () => {
    const base = { consumo28: 28, demoraDias: 3 };
    expect(esUrgente(item({ ...base, stockQty: 4, esSiempre: true }))).toBe(true);
    expect(esUrgente(item({ ...base, stockQty: 5, esSiempre: true }))).toBe(false);
    expect(esUrgente(item({ ...base, stockQty: 4 }))).toBe(false);
    expect(esUrgente(item({ stockQty: 0, esSiempre: true }))).toBe(false);
  });
});

describe("cantidadSugerida", () => {
  it("dos meses menos lo que hay, redondeado a la unidad de compra", () => {
    expect(cantidadSugerida(kit, false)).toBe(1920);
  });

  it("si el redondeo pasa el tope de 3 meses, baja al múltiplo anterior", () => {
    // 10 por día: base 600 - 0 = 600, redondeado a 500 = 1000, tope 900 → 500.
    expect(cantidadSugerida(item({ stockQty: 0, consumo28: 280, unidadesPorCompra: 500 }), false)).toBe(500);
  });

  it("nunca baja de una unidad de compra aunque pase el tope", () => {
    expect(cantidadSugerida(item({ stockQty: 0, consumo28: 28, unidadesPorCompra: 640 }), false)).toBe(640);
  });

  it("el stock negativo también respeta el tope", () => {
    expect(cantidadSugerida(item({ stockQty: -500, consumo28: 28 }), false)).toBe(90);
  });

  it("no suma una unidad por error de decimales", () => {
    // 60 × 7 / 28 = 15 exactos.
    expect(cantidadSugerida(item({ stockQty: 1, consumo28: 7 }), false)).toBe(14);
  });

  it("con consumo y debajo del mínimo, si 2 meses ya están cubiertos completa el mínimo", () => {
    const i = item({ stockQty: 70, minStockQty: 100, consumo28: 28, unidadesPorCompra: 25 });
    expect(hayQueComprar(i)).toBe(true);
    expect(cantidadSugerida(i, false)).toBe(50);
  });

  it("si 2 meses no llegan al mínimo, completa el mínimo", () => {
    expect(cantidadSugerida(item({ stockQty: 5, minStockQty: 10, consumo28: 3 }), false)).toBe(5);
  });

  it("el tope no recorta por debajo del mínimo", () => {
    // 1 por día: tope 90, pero para llegar a 200 faltan 195, en unidades de 50.
    const i = item({ stockQty: 5, minStockQty: 200, consumo28: 28, unidadesPorCompra: 50 });
    expect(cantidadSugerida(i, false)).toBe(200);
  });

  it("sin consumo y con AGOTADO: una unidad de compra", () => {
    const sobres = item({ stockQty: 0, unidadesPorCompra: 100, faltanteAbierto: "AGOTADO" });
    expect(cantidadSugerida(sobres, false)).toBe(100);
  });

  it("sin consumo, mínimo ni unidad y con pedido sin stock: 1", () => {
    expect(cantidadSugerida(item({ stockQty: 0, faltanteAbierto: "PEDIDO_SIN_STOCK" }), false)).toBe(1);
  });

  it("sin consumo y bajo el mínimo: completa el mínimo en unidades de compra", () => {
    expect(cantidadSugerida(item({ stockQty: 5, minStockQty: 10 }), false)).toBe(5);
    expect(cantidadSugerida(item({ stockQty: 5, minStockQty: 10, unidadesPorCompra: 4 }), false)).toBe(8);
  });

  it("aplica la estacionalidad solo si se pide", () => {
    const i = item({ stockQty: 0, consumo28: 28, consumoMesAnterior: 30, consumoMismoMesAnioPasado: 60 });
    expect(cantidadSugerida(i, false)).toBe(60);
    expect(cantidadSugerida(i, true)).toBe(120);
  });
});

describe("factorEstacional", () => {
  const i = item({ consumoMesAnterior: 30, consumoMismoMesAnioPasado: 60 });

  it("sin un año de historial es 1", () => {
    expect(factorEstacional(i, false)).toBe(1);
  });

  it("el doble que el mes anterior da 2", () => {
    expect(factorEstacional(i, true)).toBe(2);
  });

  it("nunca pasa del triple", () => {
    const raro = item({ stockQty: 1, consumo28: 28, consumoMesAnterior: 1, consumoMismoMesAnioPasado: 40 });
    expect(FACTOR_ESTACIONAL_MAX).toBe(3);
    expect(factorEstacional(raro, true)).toBe(3);
    expect(porqueBase(raro, true)).toContain("El año pasado en este mes se gastó el triple.");
  });

  it("hasta 30 % más, o sin datos, es 1", () => {
    expect(factorEstacional(item({ consumoMesAnterior: 100, consumoMismoMesAnioPasado: 130 }), true)).toBe(1);
    expect(factorEstacional(item({ consumoMesAnterior: 0, consumoMismoMesAnioPasado: 60 }), true)).toBe(1);
    expect(factorEstacional(item({ consumoMesAnterior: 30 }), true)).toBe(1);
  });
});

describe("porqueBase", () => {
  it("cobertura y demora", () => {
    expect(porqueBase(item({ stockQty: 9, consumo28: 28 }))).toBe("Te alcanza para 9 días y el proveedor tarda 3.");
  });

  it("debajo del mínimo sin consumo", () => {
    expect(porqueBase(item({ stockQty: 5, minStockQty: 10 }))).toBe(
      "Está debajo del mínimo (5 de 10). Sin consumo para calcular: decidí vos la cantidad.",
    );
  });

  it("se terminó y un cliente lo pidió, sin repetir", () => {
    expect(porqueBase(item({ stockQty: 0, consumo28: 28, faltanteAbierto: "AGOTADO" }))).toBe("Se terminó.");
    expect(porqueBase(item({ stockQty: 0, faltanteAbierto: "PEDIDO_SIN_STOCK" }))).toBe(
      "Se terminó. Un cliente lo pidió y no había. Sin consumo para calcular: decidí vos la cantidad.",
    );
  });

  it("explica la estacionalidad solo con un año de historial", () => {
    const i = item({ stockQty: 9, consumo28: 28, consumoMesAnterior: 30, consumoMismoMesAnioPasado: 60 });
    expect(porqueBase(i)).not.toContain("año pasado");
    expect(porqueBase(i, true)).toContain("El año pasado en este mes se gastó el doble.");
    expect(porqueBase({ ...i, consumoMismoMesAnioPasado: 45 }, true)).toContain(
      "El año pasado en este mes se gastó un 50 % más.",
    );
  });
});

describe("armarRenglones", () => {
  it("solo lo que hay que comprar: urgentes, después por cobertura y por nombre", () => {
    const items = [
      item({ productId: "no", stockQty: 100 }),
      item({ productId: "sinDato", nombre: "Zeta", faltanteAbierto: "AGOTADO" }),
      item({ productId: "sinDato2", nombre: "Álbum", faltanteAbierto: "AGOTADO" }),
      item({ productId: "dos", stockQty: 2, consumo28: 28 }),
      item({ productId: "urgente", stockQty: 4, consumo28: 28, esSiempre: true }),
    ];
    expect(armarRenglones(items, false).map((r) => r.productId)).toEqual(["urgente", "dos", "sinDato2", "sinDato"]);
  });

  it("arma el renglón completo en unidades de stock", () => {
    expect(armarRenglones([kit], false)).toEqual([
      {
        productId: "kit",
        nombre: "Kit de papel",
        cantidad: 1920,
        unidadCompra: "kit",
        proveedorId: "prov",
        costoArs: 50000,
        porqueBase: "Te alcanza para 8 días y el proveedor tarda 3.",
      },
    ]);
  });
});
