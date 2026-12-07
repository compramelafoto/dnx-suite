import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { agruparFotos, codigoDeLaRuta, ESTADOS_DEL_PEDIDO, textoDelEstadoDelPedido } from "./entrega-del-pedido";

describe("textoDelEstadoDelPedido", () => {
  it("cada estado tiene su nombre y uno desconocido cae en «En preparación»", () => {
    for (const [estado, texto] of Object.entries(ESTADOS_DEL_PEDIDO)) assert.equal(textoDelEstadoDelPedido(estado), texto);
    assert.equal(textoDelEstadoDelPedido("READY_TO_PICKUP"), "Listo para retirar");
    assert.equal(textoDelEstadoDelPedido("RARO"), "En preparación");
  });
});

describe("codigoDeLaRuta", () => {
  it("deja el código tal cual o lo decodifica una vez", () => {
    assert.equal(codigoDeLaRuta("p844.abc_-XYZ"), "p844.abc_-XYZ");
    assert.equal(codigoDeLaRuta("  p844.abc  "), "p844.abc");
    assert.equal(codigoDeLaRuta("p844%2Eabc"), "p844.abc");
  });
  it("un «%» suelto o un código vacío dan null, sin tirar error", () => {
    assert.equal(codigoDeLaRuta("p844.%"), null);
    assert.equal(codigoDeLaRuta("%E0%A4%A"), null);
    assert.equal(codigoDeLaRuta(""), null);
    assert.equal(codigoDeLaRuta(undefined), null);
  });
});

describe("agruparFotos (las fotos que muestra el QR del sobre)", () => {
  it("una entrada por foto, en el orden del pedido, con lo que lleva cada una", () => {
    assert.deepEqual(
      agruparFotos([
        { photoId: 7, size: "13x18", quantity: 2 },
        { photoId: 3, size: "10x15", quantity: 1 },
        { photoId: 7, size: "20x30", quantity: 1 },
      ]),
      [
        { photoId: 7, tipos: ["13x18 ×2", "20x30"] },
        { photoId: 3, tipos: ["10x15"] },
      ],
    );
  });
  it("sin medida dice «Impresa», y saltea ítems sin foto", () => {
    assert.deepEqual(
      agruparFotos([
        { photoId: null, size: "13x18", quantity: 1 },
        { photoId: 5, size: "  ", quantity: 3 },
      ]),
      [{ photoId: 5, tipos: ["Impresa ×3"] }],
    );
  });
  it("sin ítems, sin fotos", () => {
    assert.deepEqual(agruparFotos([]), []);
  });
});
