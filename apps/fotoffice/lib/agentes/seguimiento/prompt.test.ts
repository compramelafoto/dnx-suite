import { describe, expect, it } from "vitest";
import { MAX_LARGO_SEGUIMIENTO, parsearSeguimiento, pedidoDeSeguimiento, sistemaDeSeguimiento, type EntradaSeguimiento } from "./prompt";

const entrada: EntradaSeguimiento = {
  estudio: "DNX Estudio",
  datos: { paso: 1, nombre: "Marta Gómez", categoria: "Quince años", fechaEvento: "2027-03-14", vistas: 3, opcionMasElegida: "Cobertura completa" },
  aprendido: { correcciones: [], aprobados: [] },
};

const bloque = (texto: string) => "```json\n" + JSON.stringify({ texto }) + "\n```";

describe("sistemaDeSeguimiento", () => {
  const sistema = sistemaDeSeguimiento("DNX Estudio");

  it("pide un texto corto, sin precios ni promesas y sin enlaces", () => {
    expect(sistema).toContain("de 2 a 4 líneas");
    expect(sistema).toMatch(/sin precios, montos, descuentos ni promesas/i);
    expect(sistema).toMatch(/sin enlaces/i);
    expect(sistema).toContain("el enlace lo agrega el sistema");
  });

  it("distingue cada paso, prohíbe «plata» y firma como el estudio", () => {
    expect(sistema).toMatch(/Paso 1.*retom.*propuesta/i);
    expect(sistema).toMatch(/Paso 2.*reservar la fecha.*dudas/i);
    expect(sistema).toMatch(/nunca.*«plata»/i);
    expect(sistema).toContain("«DNX Estudio»");
  });
});

describe("pedidoDeSeguimiento", () => {
  it("lleva los datos de la consulta", () => {
    const pedido = pedidoDeSeguimiento(entrada);
    expect(pedido).toContain("Paso 1");
    expect(pedido).toContain("Marta Gómez");
    expect(pedido).toContain("Quince años");
    expect(pedido).toContain("14/03/2027");
    expect(pedido).toContain("3 veces");
    expect(pedido).toContain("Cobertura completa");
    expect(pedido).toContain("Escribí el mensaje.");
  });

  it("sin fecha ni opción elegida no las menciona, y una sola vista va en singular", () => {
    const pedido = pedidoDeSeguimiento({ ...entrada, datos: { ...entrada.datos, paso: 2, fechaEvento: null, vistas: 1, opcionMasElegida: null } });
    expect(pedido).toContain("Paso 2");
    expect(pedido).toContain("1 vez");
    expect(pedido).not.toContain("Fecha del evento");
    expect(pedido).not.toContain("más elegida");
  });

  it("suma lo aprendido", () => {
    const pedido = pedidoDeSeguimiento({ ...entrada, aprendido: { correcciones: ["no digas «estimada»"], aprobados: ["Hola Marta, ¿cómo va?"] } });
    expect(pedido).toContain("- no digas «estimada»");
    expect(pedido).toContain("- «Hola Marta, ¿cómo va?»");
  });

  it("al corregir lleva el texto anterior y lo pedido", () => {
    const pedido = pedidoDeSeguimiento({ ...entrada, anterior: { texto: "Hola Marta.", pedido: "más cálido" } });
    expect(pedido).toContain("«Hola Marta.»");
    expect(pedido).toContain("más cálido");
    expect(pedido).not.toContain("Escribí el mensaje.");
  });
});

describe("parsearSeguimiento", () => {
  const prohibido = "El texto no puede traer precios, descuentos ni enlaces";

  it("acepta un texto normal y lo recorta", () => {
    const texto = "Hola Marta, ¿pudiste mirar la propuesta para el 14/03/2027? DNX Estudio";
    expect(parsearSeguimiento(bloque(`  ${texto}\n`))).toEqual({ ok: true, valor: texto });
  });

  it("rechaza lo vacío", () => {
    expect(parsearSeguimiento(bloque("   ")).ok).toBe(false);
    expect(parsearSeguimiento("sin json").ok).toBe(false);
  });

  it("rechaza lo que pasa del largo máximo", () => {
    expect(MAX_LARGO_SEGUIMIENTO).toBe(500);
    expect(parsearSeguimiento(bloque("a".repeat(500))).ok).toBe(true);
    expect(parsearSeguimiento(bloque("a".repeat(501))).ok).toBe(false);
  });

  it.each([
    "Hola Marta, ¿pudiste mirar la propuesta para el 15/01? DNX Estudio",
    "Te esperamos el sábado a las 18 h para charlar de tus XV. DNX Estudio",
    "Sigue en pie la fecha del 14.03.2027 para tus 15 años. DNX Estudio",
    "Quedamos atentos a lo que necesites, Marta. DNX Estudio",
  ])("deja pasar un texto normal (fechas y horas incluidas): %s", (texto) => {
    expect(parsearSeguimiento(bloque(texto))).toEqual({ ok: true, valor: texto });
  });

  it.each([
    "Queda en U$S 900", "Queda en US$900", "Son 900 USD", "Son u$s 900",
    "Te queda en 150 mil", "Son 300 pesos", "Son 200 lucas", "Sale 90k", "Sale 90 K",
    "El total es 150.000", "El total es 1.250.000",
    "Miralo en www.dnxestudio", "Miralo en dnxestudio.com", "Miralo en dnx.com.ar", "Miralo en dnx.net",
  ])("rechaza montos en otras formas y dominios: %s", (texto) => {
    expect(parsearSeguimiento(bloque(texto))).toEqual({ ok: false, error: prohibido });
  });

  it.each(["Queda en $150.000", "Queda en $ 500", "Te hacemos un 10% menos", "Miralo en http://ejemplo.test", "Miralo en HTTPS://ejemplo.test"])(
    "rechaza precios, descuentos y enlaces: %s",
    (texto) => {
      expect(parsearSeguimiento(bloque(texto))).toEqual({ ok: false, error: prohibido });
    },
  );
});
