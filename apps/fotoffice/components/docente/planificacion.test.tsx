import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EncabezadoUnidad, FichaClase } from "./index";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("FichaClase", () => {
  it("con un título de 150 caracteres lo trunca y deja el texto completo en title", () => {
    const largo = "A".repeat(150);
    const h = html(<FichaClase numero={1} titulo={largo} tipo="CLASE" />);
    expect(h).toContain("truncate");
    // En el celular el título puede ocupar 2 líneas; el truncado a una línea vale desde sm.
    expect(h).toContain("line-clamp-2");
    expect(h).toContain("sm:truncate");
    expect(h).toContain(`title="${largo}"`);
  });

  it("TP muestra la etiqueta «TP» y franja coral", () => {
    const h = html(<FichaClase numero={2} titulo="Retrato" tipo="TP" />);
    expect(h).toContain(">TP<");
    expect(h).toContain("bg-[var(--doc-peligro-acento)]");
  });

  it("TAREA muestra la etiqueta «Tarea»", () => {
    expect(html(<FichaClase numero={3} titulo="Luz" tipo="TAREA" />)).toContain(">Tarea<");
  });

  it("CLASE no muestra etiqueta", () => {
    const h = html(<FichaClase numero={1} titulo="Intro" tipo="CLASE" />);
    expect(h).not.toContain(">TP<");
    expect(h).not.toContain(">Tarea<");
  });

  it("con href el título es un enlace; sin href no", () => {
    expect(html(<FichaClase numero={1} titulo="Intro" tipo="CLASE" href="/x/1" />)).toContain('href="/x/1"');
    expect(html(<FichaClase numero={1} titulo="Intro" tipo="CLASE" />)).not.toContain("<a");
  });

  it("dibuja manija y acciones", () => {
    const h = html(
      <FichaClase numero={1} titulo="Intro" tipo="CLASE" manija={<i>MANIJA</i>} acciones={<b>ACCION</b>} />,
    );
    expect(h.indexOf("MANIJA")).toBeLessThan(h.indexOf("ACCION"));
  });
});

describe("EncabezadoUnidad", () => {
  it("con 1 clase dice «1 clase» en singular", () => {
    const h = html(<EncabezadoUnidad numero={1} titulo="Luz" clases={1} />);
    expect(h).toContain("Unidad 1 · 1 clase");
    expect(h).not.toContain("1 clases");
  });

  it("con varias clases dice «3 clases» y usa el degradé", () => {
    const h = html(<EncabezadoUnidad numero={2} titulo="Luz" clases={3} descripcion="Intro" />);
    expect(h).toContain("3 clases");
    expect(h).toContain("from-[var(--doc-primario)]");
    expect(h).toContain("to-[var(--doc-primario-claro)]");
    expect(h).toContain("Intro");
  });
});
