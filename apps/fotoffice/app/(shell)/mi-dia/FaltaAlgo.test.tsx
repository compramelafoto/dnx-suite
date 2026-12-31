import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./acciones", () => ({ anotarFaltanteAccion: vi.fn(), buscarParaFaltante: vi.fn() }));

const { DialogoFaltaAlgo, FaltaAlgo, OPCIONES_DE_MOTIVO } = await import("./FaltaAlgo");

describe("Falta algo", () => {
  it("cada opción corresponde a su motivo", () => {
    expect(OPCIONES_DE_MOTIVO.map((o) => [o.texto, o.motivo])).toEqual([
      ["Queda poco", "POCO"],
      ["Se terminó", "AGOTADO"],
      ["Un cliente lo pidió y no había", "PEDIDO_SIN_STOCK"],
    ]);
  });

  it("el botón y las tres partes del diálogo", () => {
    expect(renderToStaticMarkup(createElement(FaltaAlgo))).toContain("Falta algo");
    const html = renderToStaticMarkup(createElement(DialogoFaltaAlgo, { onCerrar: () => {} }));
    for (const texto of ["¿Qué falta?", "¿Qué pasó?", "Comentario", "opcional", "Queda poco", "Se terminó", "Un cliente lo pidió y no había"]) {
      expect(html).toContain(texto);
    }
  });
});
