import { describe, expect, it } from "vitest";
import {
  GRIS_DE_ACCION,
  contraste,
  cssDelTema,
  guardarColorDePanel,
  leerColorDePanel,
  normalizarColor,
  temaDelPanel,
  textoSobre,
} from "./tema";

/** El ocre del logo de Foto Positiva. */
const OCRE = "#dfa13d";
/** El amarillo de DNX Estudio, que usa el color de la marca como acento desde el principio. */
const DNX = "#f5a42a";

describe("normalizarColor", () => {
  it.each([
    ["#F5A42A", "#f5a42a"],
    ["f5a42a", "#f5a42a"],
    ["#fa2", "#ffaa22"],
    ["  #000000 ", "#000000"],
  ])("%s → %s", (entrada, salida) => {
    expect(normalizarColor(entrada)).toBe(salida);
  });

  it.each(["", "rojo", "#12345", "#ggg000", "url(x)", null, 3])("%s no es un color", (entrada) => {
    expect(normalizarColor(entrada)).toBeNull();
  });
});

describe("textoSobre", () => {
  it("sobre el amarillo de DNX, negro", () => {
    expect(textoSobre(DNX)).toBe("#111111");
  });

  it("sobre un azul oscuro, blanco", () => {
    expect(textoSobre("#113c50")).toBe("#ffffff");
  });

  it("sobre el gris de acción, blanco", () => {
    expect(textoSobre(GRIS_DE_ACCION)).toBe("#ffffff");
  });
});

describe("leerColorDePanel", () => {
  it("un código solo es el color de acción: lo de siempre", () => {
    expect(leerColorDePanel(DNX)).toEqual({ color: DNX, rol: "acento" });
  });

  it("con el prefijo, el color es sólo una señal", () => {
    expect(leerColorDePanel(`marca:${OCRE}`)).toEqual({ color: OCRE, rol: "marca" });
  });

  it.each(["MARCA:#DFA13D", " marca:dfa13d ", "marca:#fa2"])("%s también se entiende", (entrada) => {
    expect(leerColorDePanel(entrada)?.rol).toBe("marca");
  });

  it.each(["", "   ", "marca:", "marca:rojo", "señal:#dfa13d", null, 7])("%s no es nada", (entrada) => {
    expect(leerColorDePanel(entrada)).toBeNull();
  });

  it("lo guardado se vuelve a leer igual", () => {
    for (const rol of ["acento", "marca"] as const) {
      const entrada = { color: OCRE, rol };
      expect(leerColorDePanel(guardarColorDePanel(entrada))).toEqual(entrada);
    }
  });

  it("el rol de acento se guarda como el código solo, como antes", () => {
    expect(guardarColorDePanel({ color: DNX, rol: "acento" })).toBe(DNX);
  });
});

describe("temaDelPanel, rol acento (lo que ya usan DNX Estudio y los demás)", () => {
  const t = temaDelPanel({ color: DNX, rol: "acento" });

  it("el acento es el color y el menú va negro", () => {
    expect(t.general["--fo-accent"]).toBe(DNX);
    expect(t.general["--fo-on-accent"]).toBe("#111111");
    expect(t.general["--fo-accent-muted"]).toBe("rgba(245, 164, 42, 0.16)");
    expect(t.menu["--fo-bg-elevated"]).toBe("#0d0d0d");
  });

  it("el tono para el paso del mouse es más oscuro que el color", () => {
    expect(t.general["--fo-accent-hover"]).toBe("#d89025");
  });

  it("no define el color de marca aparte: el acento ya es la marca", () => {
    expect(t.general["--fo-marca"]).toBeUndefined();
    expect(t.menu["--fo-accent"]).toBeUndefined();
  });
});

describe("temaDelPanel, rol marca (Foto Positiva)", () => {
  const t = temaDelPanel({ color: OCRE, rol: "marca" });

  it("el color de acción es el gris oscuro, no el de la marca", () => {
    expect(t.general["--fo-accent"]).toBe(GRIS_DE_ACCION);
    expect(t.general["--fo-on-accent"]).toBe("#ffffff");
  });

  it("el color de la marca queda como señal: tonos suaves y borde", () => {
    expect(t.general["--fo-marca"]).toBe(OCRE);
    expect(t.general["--fo-accent-soft"]).toBe("#faf1e2");
    expect(t.general["--fo-accent-muted"]).toBe("rgba(223, 161, 61, 0.3)");
  });

  it("el panel lateral va del gris oscuro, no negro", () => {
    expect(t.menu["--fo-bg-elevated"]).toBe(GRIS_DE_ACCION);
    expect(t.menu["--fo-surface"]).toBe(GRIS_DE_ACCION);
  });

  it("en el menú la marca vuelve a ser la señal de lo seleccionado", () => {
    expect(t.menu["--fo-accent"]).toBe(OCRE);
    expect(t.menu["--fo-accent-muted"]).toBe("rgba(223, 161, 61, 0.26)");
  });
});

describe("contraste de la paleta", () => {
  const t = temaDelPanel({ color: OCRE, rol: "marca" });

  it("el texto sobre el ocre de la marca se lee (4,5:1)", () => {
    // Nunca blanco encima del ocre: con blanco da 2,26:1 y no se lee.
    expect(textoSobre(OCRE)).toBe("#111111");
    expect(contraste(OCRE, "#111111")).toBeGreaterThanOrEqual(4.5);
    expect(contraste(OCRE, "#ffffff")).toBeLessThan(4.5);
    // Es el texto que el menú pone encima de los contadores de la marca.
    expect(contraste(OCRE, t.menu["--fo-on-accent"]!)).toBeGreaterThanOrEqual(4.5);
  });

  it("el texto de los botones principales se lee sobre el gris de acción", () => {
    expect(contraste(t.general["--fo-accent"]!, t.general["--fo-on-accent"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(t.general["--fo-accent-hover"]!, t.general["--fo-on-accent"]!)).toBeGreaterThanOrEqual(4.5);
  });

  it("todos los textos del menú se leen sobre el gris del panel lateral", () => {
    for (const clave of ["--fo-text", "--fo-text-secondary", "--fo-muted", "--fo-muted-soft"]) {
      expect(contraste(t.menu[clave]!, GRIS_DE_ACCION), clave).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("los textos oscuros se leen sobre el tono suave de la marca", () => {
    const suave = t.general["--fo-accent-soft"]!;
    expect(contraste(suave, t.general["--fo-text"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(suave, t.general["--fo-accent-hover"]!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("cssDelTema", () => {
  it("arma las dos reglas", () => {
    const css = cssDelTema({ color: DNX, rol: "acento" });
    expect(css.startsWith(":root{--fo-accent:#f5a42a;")).toBe(true);
    expect(css).toContain("#fo-shell-nav{--fo-bg-elevated:#0d0d0d;");
  });

  it("el CSS del rol acento es letra por letra el de antes de separar los dos papeles", () => {
    // Si este texto cambia, a DNX Estudio y a los demás negocios que ya tienen su color
    // prendido les cambia la pantalla sin aviso. No se toca sin decidirlo con ellos.
    expect(cssDelTema({ color: DNX, rol: "acento" })).toBe(
      ":root{--fo-accent:#f5a42a;--fo-accent-hover:#d89025;--fo-accent-soft:#fef1df;" +
        "--fo-accent-muted:rgba(245, 164, 42, 0.16);--fo-on-accent:#111111;--fo-bg:#f5f5f4;" +
        "--fo-surface-hover:#f0f0ef;--fo-surface-muted:#e7e7e5;--fo-border:#e4e4e2;" +
        "--fo-border-strong:#d4d4d2;--fo-border-muted:#f0f0ef;--fo-text:#111111;" +
        "--fo-text-secondary:#3a3a3a;--fo-muted:#6b6b6b;--fo-muted-soft:#9a9a9a;" +
        "--fo-code-bg:#f0f0ef;}" +
        "#fo-shell-nav{--fo-bg-elevated:#0d0d0d;--fo-bg:#171717;--fo-surface:#171717;" +
        "--fo-surface-hover:#1f1f1f;--fo-border:#262626;--fo-border-strong:#333333;" +
        "--fo-text:#f5f5f5;--fo-text-secondary:#d4d4d4;--fo-muted:#a3a3a3;" +
        "--fo-muted-soft:#737373;--fo-accent-muted:rgba(245, 164, 42, 0.18);}",
    );
  });

  it("en el rol marca, el acento general es el gris y el del menú la marca", () => {
    const css = cssDelTema({ color: OCRE, rol: "marca" });
    expect(css.startsWith(`:root{--fo-accent:${GRIS_DE_ACCION};`)).toBe(true);
    expect(css).toContain(`--fo-marca:${OCRE};`);
    expect(css).toContain(`#fo-shell-nav{--fo-bg-elevated:${GRIS_DE_ACCION};`);
    expect(css).toContain(`--fo-accent:${OCRE};`);
  });
});
