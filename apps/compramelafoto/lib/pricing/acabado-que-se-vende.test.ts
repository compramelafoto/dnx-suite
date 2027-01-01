import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { acabadoQueSeVende } from "./acabado-que-se-vende";

const mate = { id: 775, name: "Copia impresa 15x21", size: "15x21 cm", acabado: "Mate" };
const brillo = { id: 2, name: "Foto impresa", size: "15x21", acabado: "BRILLO" };
const mate2 = { id: 3, name: "Foto impresa", size: "15x21", acabado: "MATE" };

describe("acabadoQueSeVende", () => {
  it("si el álbum sólo vende mate, el «Brillo» por defecto pasa a mate", () => {
    assert.equal(acabadoQueSeVende({ productId: null, size: "15x21 cm", finish: "BRILLO" }, [mate]), "MATE");
    assert.equal(acabadoQueSeVende({ size: "15x21", finish: null }, [mate]), "MATE");
  });

  it("con producto elegido manda el acabado del producto", () => {
    assert.equal(acabadoQueSeVende({ productId: 775, size: "15x21 cm", finish: "BRILLO" }, [mate]), "MATE");
  });

  it("si se venden los dos, respeta lo que eligió el cliente", () => {
    assert.equal(acabadoQueSeVende({ size: "15x21", finish: "BRILLO" }, [mate2, brillo]), "BRILLO");
    assert.equal(acabadoQueSeVende({ size: "15x21", finish: "mate" }, [brillo, mate2]), "MATE");
  });

  it("el nombre del producto acota los acabados", () => {
    const grupal = { id: 9, name: "Foto grupal", size: "15x21", acabado: "Semimate" };
    assert.equal(
      acabadoQueSeVende({ productName: "Foto grupal", size: "15x21", finish: "BRILLO" }, [brillo, grupal]),
      "SEMIMATE"
    );
  });

  it("sin con qué comparar, no toca lo pedido", () => {
    assert.equal(acabadoQueSeVende({ size: "15x21", finish: "BRILLO" }, []), "BRILLO");
    assert.equal(acabadoQueSeVende({ size: "20x30", finish: "BRILLO" }, [mate]), "BRILLO");
    assert.equal(acabadoQueSeVende({ productId: 5000, size: "15x21", finish: "BRILLO" }, [mate]), "BRILLO");
    assert.equal(acabadoQueSeVende({ size: "15x21", finish: "BRILLO" }, [{ ...mate, acabado: null }]), "BRILLO");
  });
});
