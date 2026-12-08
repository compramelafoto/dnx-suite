import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  TITULO_LISTA_DE_COBERTURAS,
  textosDelPanelGenerar,
} from "./panel-generar-cobertura";

/**
 * Que el bloque de «generar cobertura» no vuelva a contradecirse.
 *
 * Lo que había: el título distinguía los dos casos, el botón de enviar decía siempre «Generar la
 * cobertura» y la ayuda prometía siempre llevar «a la cobertura recién creada». Tres textos, dos
 * de ellos equivocados cuando la cobertura ya existía, a dos dedos de distancia en la misma
 * tarjeta. Lo encontró Andrés, el coordinador de Foto Positiva, usando el sistema en producción.
 *
 * **Por qué el test también lee el fuente de la pantalla.** La regla de abajo puede estar perfecta
 * y el botón seguir con su frase escrita a mano al lado: es exactamente lo que pasaba. Es el mismo
 * criterio de `criterios-callejones.test.ts` y de `botones-con-variante.test.ts`, que verifican
 * sobre el código lo que no se puede verificar de otra forma. Lo que se lee del panel no es la
 * redacción de ningún texto —esa se va a seguir mejorando— sino que no haya *ninguna* redacción
 * suelta ahí.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PANEL = readFileSync(
  join(RAIZ, "app", "(shell)", "coberturas", "[id]", "generar-cobertura-panel.tsx"),
  "utf8",
);
const FICHA = readFileSync(join(RAIZ, "app", "(shell)", "coberturas", "[id]", "page.tsx"), "utf8");

describe("sin ninguna cobertura generada, el panel pide la primera", () => {
  const textos = textosDelPanelGenerar(false);

  it("arranca abierto: es el paso que sigue", () => {
    expect(textos.arrancaAbierto).toBe(true);
    expect(textos.cerrado).toBeNull();
  });

  it("el título y el botón dicen lo mismo", () => {
    expect(textos.titulo).toBe("Generar la cobertura");
    expect(textos.enviar).toBe(textos.titulo);
  });

  it("no habla de «otra»: todavía no hay ninguna", () => {
    expect(textos.titulo).not.toMatch(/otra/i);
    expect(textos.enviar).not.toMatch(/otra/i);
    expect(textos.despues).not.toMatch(/otra/i);
  });

  it("no ofrece cerrar lo que nunca se abrió a pedido", () => {
    expect(textos.cancelar).toBeNull();
  });
});

describe("con la cobertura ya generada, el panel deja de pedirla", () => {
  const textos = textosDelPanelGenerar(true);

  it("arranca cerrado: generar la segunda es la excepción, no lo que se espera al entrar", () => {
    expect(textos.arrancaAbierto).toBe(false);
    expect(textos.cerrado).not.toBeNull();
  });

  it("el título, el botón y el que abre el formulario dicen los tres «otra»", () => {
    // Es el corazón del arreglo: los tres textos salen del mismo objeto, así que no pueden
    // discrepar. Antes el título decía «otra» y el botón de abajo decía «la».
    expect(textos.titulo).toBe("Generar otra cobertura");
    expect(textos.enviar).toBe(textos.titulo);
    expect(textos.cerrado?.abrir).toBe(textos.titulo);
  });

  it("ningún texto promete llevar a «la cobertura recién creada»", () => {
    // Era la otra mitad de la contradicción: con una cobertura ya hecha, «recién creada» suena a
    // que la que falta es ésta.
    expect(textos.despues).not.toMatch(/recién creada/i);
    expect(textos.despues).toMatch(/la que ya existe no se toca/i);
  });

  it("la tarjeta cerrada dice que la cobertura existe y dónde encontrarla", () => {
    // Quien coordina voluntarios entra cada tanto y no se acuerda en qué quedó: lo primero que
    // tiene que leer es que el paso está hecho, y por dónde seguir.
    expect(textos.cerrado?.titulo).toMatch(/ya tiene su cobertura/i);
    expect(textos.cerrado?.detalle).toContain(TITULO_LISTA_DE_COBERTURAS);
  });

  it("cerrado no es escondido: siempre hay un botón para generar otra, y dice para qué", () => {
    // Un panel que arranca cerrado sin ofrecer cómo abrirlo sería un callejón sin salida de los
    // de `criterios-callejones.test.ts`: la jornada de dos turnos quedaría sin forma de cargarse.
    expect(textos.cerrado?.abrir.trim()).not.toBe("");
    expect(textos.cerrado?.porQue).toMatch(/dos turnos/i);
  });

  it("se puede volver a cerrar sin generar nada", () => {
    expect(textos.cancelar).not.toBeNull();
  });
});

describe("la pantalla usa la regla y no escribe los textos de nuevo", () => {
  it("el panel los pide al módulo", () => {
    expect(PANEL).toContain('from "@/lib/coverages/panel-generar-cobertura"');
  });

  it("no queda ni un «Generar … cobertura» escrito a mano en el panel", () => {
    // La falla original, como test: un botón con su propia frase al lado del título que decía
    // otra cosa. Vale tanto para una cadena (`"Generar la cobertura"`) como para el texto suelto
    // de un JSX (`>Generar la cobertura<`).
    expect(PANEL).not.toMatch(/["'`]\s*Generar (la|otra) cobertura\s*["'`]/);
    expect(PANEL).not.toMatch(/>\s*Generar (la|otra) cobertura\s*</);
  });

  it("el botón que abre el formulario es un botón de verdad, con color y con acción", () => {
    // Si el único camino hacia la segunda cobertura fuera un texto gris o un ícono sin color,
    // estaría ofrecido sólo en el código. `botones-con-variante.test.ts` cuida el color de todos
    // los botones de la aplicación; acá se cuida que éste exista.
    const donde = PANEL.indexOf("cerrado.abrir");
    expect(donde).toBeGreaterThan(-1);
    const elemento = PANEL.slice(PANEL.lastIndexOf("<button", donde), donde);
    expect(elemento).toMatch(/fo-btn-(primary|secondary)/);
    expect(elemento).toMatch(/onClick/);
  });

  it("la ficha sigue mostrando la lista a la que apunta la tarjeta cerrada", () => {
    // El texto cerrado manda a «Coberturas de este pedido», que es un título de la ficha. Si
    // alguna vez se renombra esa tarjeta, este test avisa antes de que el panel mande a una
    // sección que ya no se llama así.
    expect(FICHA).toContain(TITULO_LISTA_DE_COBERTURAS);
  });
});
