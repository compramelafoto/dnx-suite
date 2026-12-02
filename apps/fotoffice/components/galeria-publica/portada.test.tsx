import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ESTILOS_PORTADA } from "@/lib/galerias/presentacion";
import { Portada, type PropsPortada } from "./portada";

/*
 * Armado de las cuatro portadas sin navegador: estructura, textos, foco y el título largo.
 * Lo visual (cómo se ve a 1280px y a 360px) se revisa a mano en la página.
 */
const LARGO = "Sofía Belén & Martín Alejandro · Casamiento en Estancia Santa Rosa";
const base: PropsPortada = {
  estilo: "TAPA",
  imagenUrl: "https://r2.test/portada.jpg?firma",
  foco: "20% 75%",
  nombreEstudio: "DNX Estudio",
  logoUrl: null,
  titulo: LARGO,
  fecha: "14 de marzo de 2026",
  cantidadFotos: 120,
  cantidadSecciones: 3,
  onEntrar: () => {},
};
const html = (p: Partial<PropsPortada> = {}) => renderToStaticMarkup(<Portada {...base} {...p} />);

describe("las cuatro portadas", () => {
  it.each(ESTILOS_PORTADA.map((e) => [e]))("%s: imagen con el punto de foco, sin arrastre ni referer, y el título largo que se parte", (estilo) => {
    const h = html({ estilo });
    expect(h).toContain('src="https://r2.test/portada.jpg?firma"');
    expect(h).toContain("object-position:20% 75%");
    expect(h).toContain('draggable="false"');
    expect(h).toContain('referrerPolicy="no-referrer"');
    expect(h).toMatch(/<h1 class="[^"]*fo-gal-portada-titulo[^"]*"[^>]*style="font-size:clamp\(/);
    expect(h).toContain("Sofía Belén &amp; Martín Alejandro · Casamiento en Estancia Santa Rosa");
    expect(h.match(/<h1\b/g)).toHaveLength(1);
  });

  it("TAPA: estudio · fecha, título grande con clamp y «Ver galería», todo sobre la foto con degradado", () => {
    const h = html({ estilo: "TAPA" });
    expect(h).toContain("DNX Estudio · 14 de marzo de 2026");
    expect(h).toContain("clamp(2.25rem, 7vw, 4.5rem)");
    expect(h).toContain("h-[100svh]");
    expect(h).toContain("fo-gal-portada-degrade");
    expect(h).toContain("fo-gal-portada-sobre");
    expect(h).toContain(">Ver galería</button>");
  });

  it("PARTIDA: dos columnas desde 768px y foto arriba (60svh menos la barra) en pantallas angostas; cursiva, línea, cantidades y «Entrar»", () => {
    const h = html({ estilo: "PARTIDA" });
    expect(h).toContain("md:grid-cols-[1.15fr_1fr]");
    // En el celular la foto descuenta la barra fija para que «Entrar» entre en la primera pantalla.
    expect(h).toContain("h-[max(16rem,calc(60svh_-_var(--gal-barra-alto,0px)))]");
    // La foto va primero en el código: arriba en el celular, a la izquierda desde 768px.
    expect(h.indexOf("<img")).toBeLessThan(h.indexOf("<h1"));
    expect(h).toMatch(/<h1 class="[^"]*italic/);
    expect(h).toContain("fo-gal-portada-linea");
    expect(h).toContain("120 fotos · 3 secciones");
    expect(h).toContain(">Entrar</button>");
    expect(html({ estilo: "PARTIDA", subtitulo: "Casamiento" })).toContain("Casamiento · 14 de marzo de 2026");
  });

  it("MARCO: estudio arriba, foto 4:3 al 58% del ancho desde 768px, título y fecha", () => {
    const h = html({ estilo: "MARCO" });
    expect(h).toContain("aspect-[4/3]");
    expect(h).toContain("md:w-[58%]");
    expect(h.indexOf("DNX Estudio")).toBeLessThan(h.indexOf("<img"));
    expect(h.indexOf("<h1")).toBeLessThan(h.indexOf("14 de marzo de 2026"));
    expect(html({ estilo: "MARCO", logoUrl: "https://logo.test/l.png" })).toContain('src="https://logo.test/l.png"');
  });

  it("NOCHE: fondo #0d0d0f, foto al 55%, «Ver fotos →» y «▶ Presentación» sólo si hay presentación", () => {
    const h = html({ estilo: "NOCHE" });
    expect(h).toContain("fo-gal-portada-noche");
    expect(h).toContain("opacity-[0.55]");
    expect(h).toContain(">Ver fotos →</button>");
    expect(h).not.toContain("Presentación");
    expect(html({ estilo: "NOCHE", onPresentacion: () => {} })).toContain(">▶ Presentación</button>");
  });

  it("sin imagen (0 fotos): portada sólo de texto en los colores del tema, para cualquier estilo", () => {
    for (const estilo of ESTILOS_PORTADA) {
      const h = html({ estilo, imagenUrl: null, cantidadFotos: 0, cantidadSecciones: 0 });
      expect(h).not.toContain("<img");
      expect(h).not.toContain("fo-gal-portada-sobre");
      expect(h).toContain("fo-gal-portada-titulo");
      expect(h).toContain(">Ver galería</button>");
      expect(h).toContain("14 de marzo de 2026");
      expect(h).not.toContain("0 fotos");
    }
  });

  it("sin fecha ni estudio no deja separadores sueltos", () => {
    const h = html({ estilo: "TAPA", fecha: null, nombreEstudio: "" });
    expect(h).not.toMatch(/>\s*·|·\s*</);
  });
});
