import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { clasesTema } from "./tema";

/*
 * La galería del cliente es minimalista: negro, blanco, grises y un verde sobrio para lo «hecho».
 * Sin naranja, sin botones-píldora y sin el color de acento del sitio del estudio.
 */
const DIR = join(process.cwd(), "components", "galeria-publica");
const RAIZ = process.cwd();
const componentes = readdirSync(DIR)
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => ({ nombre: f, fuente: readFileSync(join(DIR, f), "utf8") }));

describe("tema de la galería", () => {
  it("lee todos los componentes de la galería", () => {
    expect(componentes.length).toBeGreaterThanOrEqual(14);
  });

  it.each(componentes.map((c) => [c.nombre, c.fuente]))("%s no usa colores fijos ni el acento del sitio", (_nombre, fuente) => {
    expect(fuente).not.toContain("bg-white");
    expect(fuente).not.toContain("text-neutral-9");
    expect(fuente).not.toContain("bg-neutral-2");
    expect(fuente).not.toMatch(/fo-btn[^"]*rounded-full/);
    expect(fuente).not.toContain("--wsite-primary");
    expect(fuente).not.toMatch(/orange|amber/);
    // El verde de «hecho» como texto no llega al contraste AA sobre el fondo oscuro: el texto usa --gal-hecho-texto.
    expect(fuente).not.toContain("text-[var(--gal-hecho)]");
  });

  it("clasesTema arma las clases de cada tema", () => {
    expect(clasesTema("oscuro")).toContain("fo-gal-oscuro");
    expect(clasesTema("oscuro")).toBe("fo-gal fo-gal-oscuro");
    expect(clasesTema("claro")).toBe("fo-gal fo-gal-claro");
  });

  it("globals.css define el verde de «hecho» y botones rectangulares", () => {
    const css = readFileSync(join(RAIZ, "app", "globals.css"), "utf8");
    expect(css).toContain("--gal-hecho: #2e7d4f");
    const btn = css.match(/\.fo-gal-btn\s*\{[^}]*\}/)?.[0] ?? "";
    expect(btn).toContain("border-radius: 0");
    expect(btn).toMatch(/border:\s*1px solid/);
    expect(btn).toContain("letter-spacing: 0.18em");
    expect(btn).toContain("text-transform: uppercase");
    for (const tema of ["claro", "oscuro"]) {
      const bloque = css.match(new RegExp(`\\.fo-gal-${tema}\\s*\\{[^}]*\\}`))?.[0] ?? "";
      expect(bloque).toMatch(/--gal-hecho-texto:\s*#[0-9a-f]{6}/i);
    }
    expect(css).toMatch(/\.fo-gal-titulo\s*\{[^}]*var\(--font-cormorant\)/);
  });

  it("tema oscuro: el gris de texto llega a 4,5:1 y el borde de los campos a 3:1 sobre la superficie; los campos marcan el foco", () => {
    const css = readFileSync(join(RAIZ, "app", "globals.css"), "utf8");
    const bloque = css.match(/\.fo-gal-oscuro\s*\{[^}]*\}/)?.[0] ?? "";
    const valor = (v: string) => bloque.match(new RegExp(`${v}:\\s*(#[0-9a-f]{6})`, "i"))?.[1] ?? "";
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contraste = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x! + 0.05) / (y! + 0.05);
    };
    const superficie = valor("--gal-superficie");
    expect(superficie).toBe("#222222");
    expect(contraste(valor("--gal-muted"), superficie)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(valor("--gal-line-fuerte"), superficie)).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/\.fo-gal-campo:focus-visible\s*\{[^}]*outline:\s*1px solid var\(--gal-text\);[^}]*outline-offset:\s*2px/);
  });

  it("el marco de la galería carga Cormorant local como --font-cormorant", () => {
    const layout = readFileSync(join(RAIZ, "app", "galeria-cliente", "[workspaceSlug]", "layout.tsx"), "utf8");
    expect(layout).toContain("next/font/local");
    expect(layout).toContain('variable: "--font-cormorant"');
    expect(layout).toContain("cormorant-garamond-400.woff2");
    expect(layout).not.toContain("next/font/google");
  });
});
