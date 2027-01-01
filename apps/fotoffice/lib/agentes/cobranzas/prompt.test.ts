import { describe, expect, it } from "vitest";
import { MAX_LARGO_COBRANZA, parsearCobranza, pedidoDeCobranza, sistemaDeCobranzas, type EntradaCobranza } from "./prompt";

const entrada: EntradaCobranza = {
  estudio: "DNX Estudio",
  datos: { paso: 1, nombre: "Marta Gómez", trabajo: "XV de Sofía", fechaEvento: "2026-11-14", cuotasPagadas: 2, cuotasTotales: 3, diasDeAtraso: 9 },
  aprendido: { correcciones: [], aprobados: [] },
};

const bloque = (texto: string) => "```json\n" + JSON.stringify({ texto }) + "\n```";

describe("sistemaDeCobranzas", () => {
  const sistema = sistemaDeCobranzas("DNX Estudio");

  it("pide un texto corto, sin cifras ni datos bancarios, firmado por el estudio", () => {
    expect(sistema).toContain("de 3 a 5 líneas");
    expect(sistema).toMatch(/sin montos/i);
    expect(sistema).toMatch(/números de cuenta/i);
    expect(sistema).toMatch(/alias/i);
    expect(sistema).toContain("los agrega el sistema");
    expect(sistema).toContain("«DNX Estudio»");
  });

  it("distingue el tono de cada paso y prohíbe decir «plata»", () => {
    expect(sistema).toMatch(/Paso 1.*amable/);
    expect(sistema).toMatch(/Paso 2.*más claro.*fecha de pago/);
    expect(sistema).toMatch(/nunca.*«plata»/i);
  });
});

describe("pedidoDeCobranza", () => {
  it("lleva los datos del reclamo", () => {
    const pedido = pedidoDeCobranza(entrada);
    expect(pedido).toContain("Marta Gómez");
    expect(pedido).toContain("XV de Sofía");
    expect(pedido).toContain("14/11/2026");
    expect(pedido).toContain("2 de 3");
    expect(pedido).toContain("9 días de atraso");
    expect(pedido).toContain("Paso 1");
    expect(pedido).toContain("Escribí el mensaje.");
  });

  it("sin fecha del evento no la menciona, y un solo día va en singular", () => {
    const pedido = pedidoDeCobranza({ ...entrada, datos: { ...entrada.datos, paso: 2, fechaEvento: null, diasDeAtraso: 1 } });
    expect(pedido).not.toContain("Fecha del evento");
    expect(pedido).toContain("1 día de atraso");
    expect(pedido).toContain("Paso 2");
  });

  it("suma lo aprendido", () => {
    const pedido = pedidoDeCobranza({ ...entrada, aprendido: { correcciones: ["no digas «estimada»"], aprobados: ["Hola Marta, ¿cómo va?"] } });
    expect(pedido).toContain("- no digas «estimada»");
    expect(pedido).toContain("- «Hola Marta, ¿cómo va?»");
  });

  it("al corregir lleva el texto anterior y lo pedido", () => {
    const pedido = pedidoDeCobranza({ ...entrada, anterior: { texto: "Hola Marta.", pedido: "más cálido" } });
    expect(pedido).toContain("«Hola Marta.»");
    expect(pedido).toContain("más cálido");
    expect(pedido).not.toContain("Escribí el mensaje.");
  });
});

describe("parsearCobranza", () => {
  const sinCifras = "El texto no puede traer montos ni datos bancarios";

  it("acepta un texto normal y lo recorta", () => {
    const texto = "Hola Marta, llevás 2 de 3 cuotas. La del 14/11/2026 quedó pendiente.";
    expect(parsearCobranza(bloque(`  ${texto}\n`))).toEqual({ ok: true, valor: texto });
  });

  it("rechaza lo vacío", () => {
    expect(parsearCobranza(bloque("   ")).ok).toBe(false);
    expect(parsearCobranza("sin json").ok).toBe(false);
  });

  it("rechaza lo que pasa del largo máximo", () => {
    expect(parsearCobranza(bloque("a".repeat(MAX_LARGO_COBRANZA))).ok).toBe(true);
    expect(parsearCobranza(bloque("a".repeat(MAX_LARGO_COBRANZA + 1))).ok).toBe(false);
  });

  it.each(["Son $150.000 en total", "Son $ 500", "Transferí al 0000003100010000000001 cuando puedas"])("rechaza cifras: %s", (texto) => {
    expect(parsearCobranza(bloque(texto))).toEqual({ ok: false, error: sinCifras });
  });
});
