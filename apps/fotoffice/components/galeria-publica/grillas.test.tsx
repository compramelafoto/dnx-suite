import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FotoPublica } from "@/lib/galerias/publico-tipos";
import { FotosGaleria, type PropsFotosGaleria } from "./fotos-galeria";
import { Grilla, type PropsCeldas } from "./grilla";
import { PestanasSecciones } from "./pestanas-secciones";
import { Relato } from "./relato";

/*
 * Armado de las tres grillas y las pestañas sin navegador (lo que manda el servidor). La medida real de la
 * justificada (ResizeObserver) y cómo se ve a 1280px y a 360px se revisan a mano en la página.
 */
const foto = (id: string, seccionId: string | null, extra: Partial<FotoPublica> = {}): FotoPublica => ({
  id,
  thumbUrl: `https://r2.test/${id}.jpg`,
  width: 3000,
  height: 2000,
  tipo: "FOTO",
  seccionId,
  ...extra,
});
const fotos = [foto("a", "s1"), foto("b", "s1", { width: 2000, height: 3000 }), foto("c", "s1"), foto("d", "s2"), foto("e", null, { tipo: "VIDEO", thumbUrl: null, width: null, height: null })];
const secciones = [
  { id: "s1", nombre: "Ceremonia", texto: "El momento del sí." },
  { id: "s2", nombre: "Fiesta", texto: null },
];
const nada = () => {};
const celdas: PropsCeldas = {
  indices: new Map(fotos.map((f, i) => [f.id, i])),
  seleccionadas: new Set(["b"]),
  comentariosPorFoto: new Map(),
  pagadas: new Set(),
  descargables: new Set(),
  editable: true,
  onAbrir: nada,
  onAlternar: nada,
  onDescargar: nada,
};
const galeria = (p: Partial<PropsFotosGaleria> = {}) =>
  renderToStaticMarkup(
    <FotosGaleria {...celdas} fotos={fotos} secciones={secciones} estiloInicial="JUSTIFICADA" textoRelato="Elegir fotos" vacio={<p>Vacía</p>} onAbrir={nada} {...p} />,
  );

describe("grilla cuadrada", () => {
  it("cuadros iguales recortados, con carga perezosa y sin arrastre ni referer", () => {
    const h = renderToStaticMarkup(<Grilla {...celdas} fotos={fotos} estilo="CUADRADA" />);
    expect(h).toContain('data-grilla="CUADRADA"');
    expect(h).toContain("grid-cols-3");
    expect(h).toContain("aspect-square");
    expect(h).toContain("object-cover");
    expect(h).toContain('loading="lazy"');
    expect(h).toContain('draggable="false"');
    expect(h).toContain('referrerPolicy="no-referrer"');
    expect(h.match(/<li\b/g)).toHaveLength(5);
  });
  it("el video lleva la tapa con play y la elegida el anillo verde", () => {
    const h = renderToStaticMarkup(<Grilla {...celdas} fotos={fotos} estilo="CUADRADA" />);
    expect(h).toContain('aria-label="Ver el video 5"');
    expect(h).toContain('role="img" aria-label="Video"');
    expect(h).toContain("ring-[var(--gal-hecho)]");
    expect(h).toContain('aria-label="Quitar la foto 2 de mi selección"');
  });
});

describe("grilla justificada", () => {
  it("antes de medir (servidor) arma filas flexibles con el alto buscado de 140/240px, separación de 6 y cada foto según su proporción", () => {
    const h = renderToStaticMarkup(<Grilla {...celdas} fotos={fotos} estilo="JUSTIFICADA" />);
    expect(h).toContain('data-grilla="JUSTIFICADA"');
    expect(h).toContain("[--alto-fila:140px]");
    expect(h).toContain("lg:[--alto-fila:240px]");
    expect(h).toContain("gap:6px");
    expect(h).toContain("flex-grow:1.5;flex-basis:calc(var(--alto-fila) * 1.5000)");
    expect(h).toContain("flex-basis:calc(var(--alto-fila) * 0.6667)");
    // El hueco final no deja que la última fila se estire.
    expect(h).toContain("after:grow-[999]");
    expect(h).toContain('loading="lazy"');
  });
});

describe("relato", () => {
  const h = renderToStaticMarkup(
    <Relato
      {...celdas}
      grupos={[
        { seccion: secciones[0]!, fotos: fotos.slice(0, 3) },
        { seccion: null, fotos: fotos.slice(3) },
      ]}
      boton={{ texto: "Elegir fotos", onClick: nada }}
    />,
  );
  it("cada sección con su título de 28px y su texto en cursiva gris", () => {
    expect(h).toContain('<h2 class="fo-gal-titulo text-[28px]">Ceremonia</h2>');
    expect(h).toMatch(/<p class="[^"]*italic text-\[var\(--gal-muted\)\][^"]*">El momento del sí\.<\/p>/);
    expect(h.match(/<h2\b/g)).toHaveLength(1);
  });
  it("una grande de 2/3 con dos apiladas, y lo que sobra; el botón «Elegir fotos» arriba", () => {
    expect(h).toContain("grid aspect-[3/2] grid-cols-3 grid-rows-2");
    expect(h).toContain("col-span-2 row-span-2");
    expect(h).toContain(">Elegir fotos</button>");
    expect(h.indexOf("Elegir fotos")).toBeLessThan(h.indexOf("<h2"));
    expect(h).toContain("grid-cols-2");
  });
});

describe("pestañas de secciones", () => {
  it("sin secciones no se muestran", () => {
    expect(renderToStaticMarkup(<PestanasSecciones secciones={[]} activa={null} onCambiar={nada} />)).toBe("");
  });
  it("«Todas · Ceremonia · Fiesta» en rótulo chico; la activa subrayada en el color del texto", () => {
    const h = renderToStaticMarkup(<PestanasSecciones secciones={secciones} activa="s2" onCambiar={nada} />);
    expect(h.match(/fo-gal-cap/g)).toHaveLength(3);
    expect(h).toMatch(/aria-pressed="true" class="[^"]*text-\[var\(--gal-text\)\] underline decoration-1[^"]*">Fiesta</);
    expect(h).toMatch(/aria-pressed="false" class="[^"]*text-\[var\(--gal-muted\)\][^"]*">Todas</);
    expect(h).toContain("·");
  });
});

describe("las fotos de la galería según el estilo", () => {
  it("JUSTIFICADA y CUADRADA: pestañas arriba de la grilla", () => {
    for (const estiloInicial of ["JUSTIFICADA", "CUADRADA"] as const) {
      const h = galeria({ estiloInicial });
      expect(h).toContain('aria-label="Secciones de la galería"');
      expect(h).toContain(`data-grilla="${estiloInicial}"`);
      expect(h).not.toContain("Ver como relato");
    }
  });
  it("RELATO: las secciones son títulos, no pestañas", () => {
    const h = galeria({ estiloInicial: "RELATO" });
    expect(h).toContain('data-grilla="RELATO"');
    expect(h).not.toContain("Secciones de la galería");
    expect(h).toContain(">Ceremonia</h2>");
    expect(h).toContain(">Fiesta</h2>");
    expect(h).toContain(">Elegir fotos</button>");
    expect(galeria({ estiloInicial: "RELATO", textoRelato: "Ver todas" })).toContain(">Ver todas</button>");
  });
  it("sin secciones no hay pestañas; sin fotos, el mensaje de vacío", () => {
    expect(galeria({ secciones: [] })).not.toContain("Secciones de la galería");
    expect(galeria({ fotos: [] })).toContain("<p>Vacía</p>");
  });
});
