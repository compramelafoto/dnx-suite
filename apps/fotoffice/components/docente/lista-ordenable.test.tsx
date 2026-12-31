import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListaOrdenable } from "./index";

const items = [
  { id: "a", nombre: "Clase A" },
  { id: "b", nombre: "Clase B" },
  { id: "c", nombre: "Clase C" },
];

const dibujar = (habilitada: boolean) =>
  renderToStaticMarkup(
    <ListaOrdenable
      items={items}
      habilitada={habilitada}
      onMover={() => {}}
      render={(item, manija) => (
        <div>
          {manija}
          <span>{item.nombre}</span>
        </div>
      )}
    />,
  );

describe("ListaOrdenable", () => {
  it("con habilitada dibuja una manija por ítem con su aria-label", () => {
    const html = dibujar(true);
    expect(html.match(/aria-label="Arrastrar para reordenar"/g)).toHaveLength(3);
    expect(html).toContain("touch-none");
    expect(html).toContain("cursor-grab");
  });

  it("sin habilitada no dibuja ninguna manija pero sí los ítems", () => {
    const html = dibujar(false);
    expect(html).not.toContain("Arrastrar para reordenar");
    expect(html).toContain("Clase A");
    expect(html).toContain("Clase C");
  });

  it("respeta el orden recibido", () => {
    const html = dibujar(true);
    expect(html.indexOf("Clase A")).toBeLessThan(html.indexOf("Clase B"));
    expect(html.indexOf("Clase B")).toBeLessThan(html.indexOf("Clase C"));
  });
});
