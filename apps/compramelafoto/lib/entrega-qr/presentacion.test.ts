import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  confirmacionDeAccion,
  fechaHoraArt,
  franjaEnEscuela,
  mensajeParaAnonimo,
  separarCopiasSueltas,
  textoDeAccion,
  textoDeAccionHecha,
  tonoDelEstado,
  urlDeInicioDeSesion,
  urlDelSobre,
} from "./presentacion";

describe("textos de las acciones", () => {
  it("usa los nombres decididos", () => {
    assert.equal(textoDeAccion("LISTO"), "Listo para entregar");
    assert.equal(textoDeAccion("ENTREGADO"), "Entregado");
    assert.equal(textoDeAccion("RECIBIDO"), "Confirmar que lo recibí");
  });
  it("avisa al confirmar «Listo» sólo en un pedido común (en el escolar no se avisa a la familia)", () => {
    assert.match(confirmacionDeAccion("LISTO", "COMUN") ?? "", /correo/);
    assert.equal(confirmacionDeAccion("LISTO", "ESCOLAR_TIENDA"), null);
    assert.equal(confirmacionDeAccion("LISTO", "ESCOLAR_CANJE"), null);
    assert.equal(confirmacionDeAccion("ENTREGADO", "COMUN"), null);
  });
  it("tiene un mensaje de «hecho» por acción", () => {
    assert.match(textoDeAccionHecha("RECIBIDO"), /Gracias/);
    assert.match(textoDeAccionHecha("ENTREGADO"), /Entregado/);
    assert.match(textoDeAccionHecha("LISTO", "COMUN"), /avisamos/);
    assert.doesNotMatch(textoDeAccionHecha("LISTO", "ESCOLAR_CANJE"), /avisamos/);
  });
});

describe("fechaHoraArt", () => {
  it("muestra dd/mm hh:mm en hora argentina", () => {
    assert.equal(fechaHoraArt("2026-12-03T17:05:00.000Z"), "03/12 14:05");
  });
  it("cruza el día hacia atrás (00:30 UTC = 21:30 del día anterior)", () => {
    assert.equal(fechaHoraArt("2026-12-04T00:30:00.000Z"), "03/12 21:30");
  });
  it("una fecha inválida no rompe", () => {
    assert.equal(fechaHoraArt("nada"), "");
  });
});

describe("franjaEnEscuela", () => {
  it("arma la franja con nombre abreviado y fecha", () => {
    assert.equal(
      franjaEnEscuela({ nombre: "Ana P.", at: "2026-12-03T17:05:00.000Z" }),
      "En poder de la escuela · Ana P. · 03/12 14:05",
    );
  });
});

describe("tonoDelEstado", () => {
  it("distingue entregado, cancelado y en curso", () => {
    assert.equal(tonoDelEstado("ENTREGADO"), "ENTREGADO");
    assert.equal(tonoDelEstado("CANCELADO"), "CANCELADO");
    assert.equal(tonoDelEstado("PARA_ENTREGAR"), "EN_CURSO");
    assert.equal(tonoDelEstado("PREPARACION"), "EN_CURSO");
  });
});

describe("urlDelSobre", () => {
  it("apunta a /q/<codigo>", () => {
    assert.equal(urlDelSobre("pAB.cd"), "/q/pAB.cd");
  });
});

describe("urlDeInicioDeSesion", () => {
  it("vuelve al QR con el parámetro redirect de /login", () => {
    assert.equal(urlDeInicioDeSesion("pAB.cd"), "/login?redirect=%2Fq%2FpAB.cd");
  });
  it("codifica los códigos raros", () => {
    assert.equal(urlDeInicioDeSesion("a/b"), "/login?redirect=%2Fq%2Fa%252Fb");
  });
});

describe("mensajeParaAnonimo", () => {
  it("no promete nada que no sepamos", () => {
    assert.match(mensajeParaAnonimo(), /Iniciá sesión/);
  });
});

describe("separarCopiasSueltas", () => {
  it("la copia de una foto que también va en el librito sale aparte y la foto sigue en la lista", () => {
    const r = separarCopiasSueltas([
      { photoId: 1, tipos: ["Digital", "Librito"] },
      { photoId: 2, tipos: ["Digital", "Librito", "15x21 cm"] },
    ]);
    assert.deepEqual(r.copias, [{ photoId: 2, tipos: ["15x21 cm"] }]);
    assert.deepEqual(r.resto, [
      { photoId: 1, tipos: ["Digital", "Librito"] },
      { photoId: 2, tipos: ["Digital", "Librito"] },
    ]);
  });
  it("«20x30 cm abierto» es el librito, no una copia; y se conserva la cantidad", () => {
    const r = separarCopiasSueltas([{ photoId: 7, tipos: ["20x30 cm abierto", "15x21 cm ×2"] }]);
    assert.deepEqual(r.copias, [{ photoId: 7, tipos: ["15x21 cm ×2"] }]);
    assert.deepEqual(r.resto, [{ photoId: 7, tipos: ["20x30 cm abierto"] }]);
  });
  it("una foto que va sólo como copia no se repite abajo", () => {
    const r = separarCopiasSueltas([
      { photoId: 1, tipos: ["Librito"] },
      { photoId: 3, tipos: ["15x21 cm"] },
    ]);
    assert.deepEqual(r.copias, [{ photoId: 3, tipos: ["15x21 cm"] }]);
    assert.deepEqual(r.resto, [{ photoId: 1, tipos: ["Librito"] }]);
  });
  it("sin librito no separa nada: todo el sobre son copias", () => {
    const fotos = [{ photoId: 1, tipos: ["Digital", "15x21 cm"] }];
    assert.deepEqual(separarCopiasSueltas(fotos), { copias: [], resto: fotos });
  });
});
