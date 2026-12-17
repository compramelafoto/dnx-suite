import { renderToStaticMarkup } from "react-dom/server";
import { Inbox, Trash2 } from "lucide-react";
import { describe, expect, it } from "vitest";
import {
  Avatar,
  BarraAvance,
  Boton,
  BotonIcono,
  Etiqueta,
  Ayuda,
  PuntosAsistencia,
  Resumen,
  Selector,
  Tarjeta,
  Vacio,
} from "./index";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("BotonIcono", () => {
  it("pone aria-label y title con el mismo texto y no usa fo-btn", () => {
    const h = html(<BotonIcono icono={Trash2} etiqueta="Borrar clase" />);
    expect(h).toContain('aria-label="Borrar clase"');
    expect(h).toContain('title="Borrar clase"');
    expect(h).not.toContain("fo-btn");
  });

  it("con peligro lleva el color --doc-peligro", () => {
    expect(html(<BotonIcono icono={Trash2} etiqueta="Borrar" peligro />)).toContain("text-[var(--doc-peligro)]");
  });

  it("mide 40 px en celular y 30 px desde sm", () => {
    const h = html(<BotonIcono icono={Trash2} etiqueta="Borrar" />);
    expect(h).toContain("size-10");
    expect(h).toContain("sm:size-[30px]");
  });
});

describe("Boton", () => {
  it("no usa fo-btn y muestra el texto", () => {
    const h = html(<Boton variante="primario" icono={Inbox}>Guardar</Boton>);
    expect(h).toContain("Guardar");
    expect(h).not.toContain("fo-btn");
  });
});

describe("Avatar", () => {
  it("muestra las iniciales", () => {
    expect(html(<Avatar nombre="Alonso Ávila, Gerardo" />)).toContain(">AG<");
  });
});

describe("PuntosAsistencia", () => {
  it("dibuja un elemento por estado con su aria-label", () => {
    const h = html(<PuntosAsistencia estados={["P", "T", "A", null]} />);
    for (const t of ["Presente", "Tarde", "Ausente", "Sin dato"]) {
      expect(h).toContain(`aria-label="${t}"`);
    }
    expect(h.match(/role="img"/g)).toHaveLength(4);
    expect(h).toContain('role="group"');
    expect(h).toContain('aria-label="Últimas asistencias"');
  });
});

describe("Selector", () => {
  it("es ancho completo en celular y acotado desde sm", () => {
    const h = html(<Selector><option>Uno</option></Selector>);
    expect(h).toContain("sm:w-auto");
    expect(h).not.toContain("sm:w-full");
  });
});

describe("Vacio", () => {
  it("muestra el título y la acción", () => {
    const h = html(<Vacio icono={Inbox} titulo="Nada por acá" texto="Armá la primera." accion={<button>Crear</button>} />);
    expect(h).toContain("Nada por acá");
    expect(h).toContain("Crear");
  });
});

describe("BarraAvance", () => {
  it("expone role progressbar con valores", () => {
    const h = html(<BarraAvance actual={4} total={12} leyenda="Clase 4 de 12" />);
    expect(h).toContain('role="progressbar"');
    expect(h).toContain('aria-valuenow="4"');
    expect(h).toContain('aria-valuemax="12"');
    expect(h).toContain("Clase 4 de 12");
  });
});

describe("Tarjeta sin título", () => {
  it("con acciones y sin titulo no dibuja un h3 vacío", () => {
    const h = html(<Tarjeta acciones={<i>acc</i>}>cuerpo</Tarjeta>);
    expect(h).toContain("acc");
    expect(h).not.toContain("<h3");
  });
});

describe("Etiqueta, Tarjeta, Resumen y Ayuda", () => {
  it("renderizan su contenido", () => {
    expect(html(<Etiqueta tono="piedra">Regular</Etiqueta>)).toContain("Regular");
    const t = html(<Tarjeta titulo="Padrón" punto="coral" acciones={<i>acc</i>}>cuerpo</Tarjeta>);
    expect(t).toContain("Padrón");
    expect(t).toContain("cuerpo");
    expect(html(<Resumen items={[{ valor: "92 %", leyenda: "Asistencia", tono: "verde" }]} />)).toContain("92 %");
    // Dos columnas en el celular; con tres ítems, tres desde sm.
    const tres = html(
      <Resumen
        items={[
          { valor: "1", leyenda: "a", tono: "verde" },
          { valor: "2", leyenda: "b", tono: "ambar" },
          { valor: "3", leyenda: "c", tono: "coral" },
        ]}
      />,
    );
    expect(tres).toContain("grid-cols-2 sm:grid-cols-3");
    const a = html(<Ayuda resumen="Cómo funciona">detalle</Ayuda>);
    expect(a).toContain("<details");
    expect(a).toContain("Más info");
    // Área tocable de al menos 40 px en el celular (min-h-10), sin cambio desde sm.
    expect(a).toContain("min-h-10");
    expect(a).toContain("sm:min-h-0");
  });
});
