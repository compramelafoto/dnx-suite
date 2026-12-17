import { describe, expect, it } from "vitest";
import {
  DEFAULT_DESIGN_PRESETS,
  parseWebsiteDesignPresets,
  resolvedTypography,
  websiteDesignCssVars,
  websiteFontsHref,
} from "./design-presets";
import {
  baseTypographyLevels,
  compactTypographyLevels,
  getFont,
  googleFontsHref,
  nearestWeight,
  resolveTypographyLevels,
  typographyLevelsSchema,
  WEIGHT_LABELS,
} from "./typography";

describe("tipografía por niveles", () => {
  it("sin cambios, las variables viejas valen lo mismo que antes (los sitios publicados no cambian)", () => {
    const vars = websiteDesignCssVars({ ...DEFAULT_DESIGN_PRESETS, typographyPreset: "institutional" });
    expect(vars["--wsite-heading-font"]).toBe("Georgia, 'Times New Roman', serif");
    expect(vars["--wsite-body-font"]).toBe("-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif");
    expect(vars["--wsite-heading-weight"]).toBe("700");
    expect(vars["--wsite-button-weight"]).toBe("600");
  });

  it("los estilos de partida sólo usan letras del sistema: no se descarga nada", () => {
    for (const typographyPreset of ["institutional", "modern", "editorial", "contemporary", "photographic"] as const) {
      expect(websiteFontsHref({ ...DEFAULT_DESIGN_PRESETS, typographyPreset })).toBeNull();
    }
  });

  it("un cambio en un nivel no toca los demás", () => {
    const t = resolvedTypography({ ...DEFAULT_DESIGN_PRESETS, typographyLevels: { title: { font: "playfair-display", size: "xl" } } });
    expect(t.title).toMatchObject({ font: "playfair-display", size: "xl" });
    expect(t.heading.font).toBe("system-sans");
  });

  it("el grosor se ajusta a lo que trae la letra", () => {
    expect(nearestWeight(getFont("bebas-neue"), 700)).toBe(400);
    const t = resolvedTypography({ ...DEFAULT_DESIGN_PRESETS, typographyLevels: { title: { font: "bebas-neue" } } });
    expect(t.title.weight).toBe(400);
  });

  it("Google Fonts pide sólo las letras y grosores usados, una vez cada una", () => {
    const href = websiteFontsHref({
      ...DEFAULT_DESIGN_PRESETS,
      typographyLevels: {
        title: { font: "playfair-display", weight: 700 },
        heading: { font: "playfair-display", weight: 700 },
        body: { font: "lora" },
      },
    });
    expect(href).toBe("https://fonts.googleapis.com/css2?family=Lora:wght@400&family=Playfair+Display:wght@700&display=swap");
  });

  it("colores: de la paleta por nombre, o un hex; nada más", () => {
    const vars = websiteDesignCssVars({
      ...DEFAULT_DESIGN_PRESETS,
      typographyLevels: { heading: { color: "accent" }, body: { color: "#112233" } },
    });
    expect(vars["--wsite-heading-color"]).toBe("var(--wsite-accent)");
    expect(vars["--wsite-body-color"]).toBe("#112233");
    const malo = parseWebsiteDesignPresets({ typographyLevels: { body: { color: "red; background: url(x)" } } });
    expect(malo.typographyLevels.body).toBeUndefined();
  });

  it("un campo inválido se descarta sin perder el resto del nivel", () => {
    const parsed = typographyLevelsSchema.parse({ title: { font: "no-existe", size: "lg" }, otra: 1 });
    expect(compactTypographyLevels(parsed)).toEqual({ title: { size: "lg" } });
  });

  it("mayúsculas por nivel", () => {
    const vars = websiteDesignCssVars({ ...DEFAULT_DESIGN_PRESETS, typographyLevels: { menu: { uppercase: true } } });
    expect(vars["--wsite-menu-transform"]).toBe("uppercase");
    expect(vars["--wsite-body-transform"]).toBe("none");
  });
});

describe("Jost, la letra fina con cursiva", () => {
  const base = baseTypographyLevels({ typographyPreset: "modern", headingWeight: 700, buttonWeight: 600 });

  it("admite el grosor extra fino 200", () => {
    expect(nearestWeight(getFont("jost"), 200)).toBe(200);
    expect(WEIGHT_LABELS[200]).toBe("Extra fina");
  });

  it("baja recta y cursiva de los grosores que se usan, y nada del sistema", () => {
    const niveles = resolveTypographyLevels(base, {
      title: { font: "jost", weight: 200 },
      body: { font: "jost", weight: 300 },
    });
    expect(googleFontsHref(niveles)).toBe(
      "https://fonts.googleapis.com/css2?family=Jost:ital,wght@0,200;0,300;1,200;1,300&display=swap",
    );
  });

  it("Avant Garde (Adventor) está guardada en el proyecto: no le pide nada a Google", () => {
    const niveles = resolveTypographyLevels(base, {
      title: { font: "avant-garde", weight: 700 },
      heading: { font: "avant-garde", weight: 700 },
      body: { font: "avant-garde", weight: 400 },
    });
    expect(niveles.title.font).toBe("avant-garde");
    expect(getFont("avant-garde").stack).toContain("'TeX Gyre Adventor'");
    expect(googleFontsHref(niveles)).toBeNull();
  });

  it("una letra sin cursiva sigue pidiendo sólo los grosores", () => {
    const niveles = resolveTypographyLevels(base, { title: { font: "montserrat", weight: 300 } });
    expect(googleFontsHref(niveles)).toBe("https://fonts.googleapis.com/css2?family=Montserrat:wght@300&display=swap");
  });
});
