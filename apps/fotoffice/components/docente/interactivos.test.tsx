import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotonBorrar } from "@/app/(shell)/registro-docente/planificaciones/_componentes/boton-borrar";
import { AvisoProvider, ConfirmarBorrado, MenuAcciones, Pestanas, useAviso } from "./index";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const noop = () => {};

describe("ConfirmarBorrado", () => {
  it("abierto dibuja título, detalle, Cancelar y Borrar", () => {
    const h = html(<ConfirmarBorrado abierto titulo="¿Borrar la clase 2?" detalle="Se borra de la planificación." onConfirmar={noop} onCancelar={noop} />);
    expect(h).toContain("¿Borrar la clase 2?");
    expect(h).toContain("Se borra de la planificación.");
    expect(h).toContain("Cancelar");
    expect(h).toContain("Borrar</button>");
  });

  it("el botón Borrar queda disabled si está pendiente", () => {
    const h = html(<ConfirmarBorrado abierto titulo="¿Borrar?" pendiente onConfirmar={noop} onCancelar={noop} />);
    expect(h).toMatch(/<button[^>]*disabled[^>]*>Borrar<\/button>/);
  });

  it("cerrado no dibuja nada", () => {
    expect(html(<ConfirmarBorrado abierto={false} titulo="¿Borrar?" onConfirmar={noop} onCancelar={noop} />)).toBe("");
  });
});

describe("Pestanas", () => {
  it("pone aria-current=page solo en la activa", () => {
    const h = html(
      <Pestanas
        etiqueta="Secciones del curso"
        items={[
          { href: "/a", texto: "Padrón", activa: true },
          { href: "/b", texto: "Notas", activa: false },
        ]}
      />,
    );
    expect(h.match(/aria-current="page"/g)).toHaveLength(1);
    expect(h).toContain('aria-label="Secciones del curso"');
    expect(h).toContain("<nav");
  });
});

describe("MenuAcciones", () => {
  it("cerrado dibuja solo el botón con la etiqueta", () => {
    const h = html(<MenuAcciones items={[{ texto: "Duplicar", onClick: noop }]} />);
    expect(h).toContain('aria-label="Más acciones"');
    expect(h).not.toContain("Duplicar");
  });
});

describe("useAviso", () => {
  it("fuera de un proveedor no rompe", () => {
    function Probe() {
      useAviso().mostrar("hola");
      return <span>ok</span>;
    }
    expect(html(<Probe />)).toContain("ok");
  });

  it("el proveedor dibuja la región aria-live", () => {
    expect(html(<AvisoProvider>x</AvisoProvider>)).toContain('aria-live="polite"');
  });
});

describe("BotonBorrar", () => {
  it("cerrado dibuja un botón con aria-label igual a etiqueta y sin texto suelto", () => {
    const h = html(<BotonBorrar etiqueta="Borrar clase" pregunta="¿Borrar la clase?" onConfirmar={noop} />);
    expect(h).toContain('aria-label="Borrar clase"');
    expect(h).not.toMatch(/>\s*Borrar clase\s*</);
    expect(h).toContain("<svg");
  });

  it("usa Borrar por defecto", () => {
    expect(html(<BotonBorrar pregunta="¿Borrar?" onConfirmar={noop} />)).toContain('aria-label="Borrar"');
  });

  it("con conTexto dibuja el texto visible de la etiqueta con ícono", () => {
    const h = html(<BotonBorrar conTexto etiqueta="Borrar la planificación" pregunta="¿Borrar la planificación?" onConfirmar={noop} />);
    expect(h).toMatch(/>Borrar la planificación<\/button>/);
    expect(h).toContain("<svg");
    expect(h).not.toContain("aria-label");
  });

  it("el detalle llega al cuadro de confirmación", () => {
    expect(
      html(<ConfirmarBorrado abierto titulo="¿Borrar la planificación?" detalle="Se borran las unidades." onConfirmar={noop} onCancelar={noop} />),
    ).toContain("Se borran las unidades.");
  });
});
