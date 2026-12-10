import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  ASUNTO_POR_DEFECTO,
  HUECO_DEL_LUGAR,
  MENSAJE_POR_DEFECTO,
  armarCorreoDeRetiro,
  completarMarcas,
  leerPedidosDeRetiro,
  problemaDelAviso,
} from "./aviso-de-retiro";

const datos = {
  familia: "María Laura Pérez",
  alumno: "Juan Pérez",
  curso: "5° A",
  colegio: "Colegio Goethe",
  fotografo: "Cecilia",
};

describe("marcas del aviso de retiro", () => {
  it("reemplaza cada marca por el dato del pedido (la familia, sólo el primer nombre)", () => {
    assert.equal(
      completarMarcas("Hola {familia}: las fotos de {alumno} ({curso}) del {colegio}. {fotografo}", datos),
      "Hola María: las fotos de Juan Pérez (5° A) del Colegio Goethe. Cecilia",
    );
  });

  it("sin el dato, borra la marca y los restos", () => {
    const sinDatos = { familia: null, alumno: "Juan", curso: null, colegio: null, fotografo: null };
    assert.equal(completarMarcas("Hola {familia}:\n\nLas fotos de {alumno} ({curso}).", sinDatos), "Hola:\n\nLas fotos de Juan.");
  });

  it("acepta las marcas con mayúsculas", () => {
    assert.equal(completarMarcas("{Alumno}", datos), "Juan Pérez");
  });
});

describe("validar el aviso", () => {
  it("no deja mandar el mensaje de ejemplo sin decir cuándo y dónde", () => {
    assert.match(problemaDelAviso(ASUNTO_POR_DEFECTO, MENSAJE_POR_DEFECTO) ?? "", /cuándo y dónde/);
    const completo = MENSAJE_POR_DEFECTO.replace(HUECO_DEL_LUGAR, "Se retiran por secretaría.");
    assert.equal(problemaDelAviso(ASUNTO_POR_DEFECTO, completo), null);
  });

  it("pide asunto y mensaje", () => {
    assert.ok(problemaDelAviso("", "hola"));
    assert.ok(problemaDelAviso("Asunto", "   "));
  });
});

describe("correo de retiro", () => {
  it("arma asunto, texto y html con el mensaje del fotógrafo, escapado", () => {
    const c = armarCorreoDeRetiro(
      { asunto: "Fotos de {alumno}", mensaje: "Hola {familia}:\n\nRetiralas el jueves <8:00>\nen secretaría." },
      datos,
    );
    assert.equal(c.subject, "Fotos de Juan Pérez");
    assert.match(c.text, /^Hola María:\n\nRetiralas el jueves <8:00>/);
    assert.match(c.html, /<p>Retiralas el jueves &lt;8:00&gt;<br>en secretaría\.<\/p>/);
  });
});

describe("pedidos que manda la pantalla", () => {
  it("se queda con los válidos, sin repetir", () => {
    assert.deepEqual(
      leerPedidosDeRetiro([
        { kind: "PACK_EXTERNO", id: 3 },
        { kind: "PACK_EXTERNO", id: 3 },
        { kind: "TIENDA_ESCOLAR", id: 9 },
        { kind: "OTRO", id: 1 },
        { kind: "COMPRA_APARTE", id: -2 },
        null,
      ]),
      [
        { kind: "PACK_EXTERNO", id: 3 },
        { kind: "TIENDA_ESCOLAR", id: 9 },
      ],
    );
    assert.deepEqual(leerPedidosDeRetiro("x"), []);
  });
});
