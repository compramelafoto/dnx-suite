import { describe, expect, it } from "vitest";
import { textosParaFiesta, tipoDeFiesta, claveDelPedidoOferta, datosDelPedido, esFormaDePago, montosDeOferta, ofertaDelWorkspace, ofertaVigente, saludo, WORKSPACE_DNX_ESTUDIO } from "./oferta";

const oferta = ofertaDelWorkspace(WORKSPACE_DNX_ESTUDIO)!;

describe("oferta del fotolibro: configuración", () => {
  it("sólo DNX Estudio la tiene encendida; otra organización o una apagada no la ven", () => {
    expect(oferta).not.toBeNull();
    expect(ofertaDelWorkspace("otro-ws")).toBeNull();
    expect(ofertaDelWorkspace("toString")).toBeNull();
    expect(ofertaDelWorkspace("ws-1", { "ws-1": { ...oferta, encendida: false } })).toBeNull();
  });

  it("vale hasta el 31/12/2026 inclusive (día de Buenos Aires)", () => {
    expect(ofertaVigente(oferta, "2026-12-07")).toBe(true);
    expect(ofertaVigente(oferta, "2026-12-31")).toBe(true);
    expect(ofertaVigente(oferta, "2027-01-01")).toBe(false);
    expect(oferta.venceTexto).toBe("hasta el 31 de diciembre");
  });
});

describe("oferta del fotolibro: montos", () => {
  const m = montosDeOferta(oferta);
  it("precio normal $670.000; un solo pago con 20% de descuento: $536.000", () => {
    expect(m.precio).toBe(670_000);
    expect(m.unPago).toEqual({ total: 536_000, ahorro: 134_000, descuentoPorcentaje: 20 });
  });

  it("3 pagos sin recargo de $223.333,33 que suman exacto $670.000 (el centavo va en el último)", () => {
    expect(m.cuotas.cantidad).toBe(3);
    expect(m.cuotas.importe).toBe(223_333.33);
    expect(m.cuotas.importes).toEqual([223_333.33, 223_333.33, 223_333.34]);
    expect(Math.round(m.cuotas.importes.reduce((s, x) => s + x, 0) * 100)).toBe(67_000_000);
  });

  it("el pedido: un pago con descuento global del 20% y una cuota hoy; en cuotas, una por mes", () => {
    const uno = datosDelPedido(oferta, "UN_PAGO", "2026-12-07");
    expect(uno.items[0]).toMatchObject({ precioUnitario: 670_000, cantidad: 1, modoPrecio: "LISTA", productId: null });
    expect(uno.descuento).toEqual({ tipo: "PORCENTAJE", valor: 20 });
    expect(uno.opcion).toEqual({ tipo: "CONTADO" });
    expect(uno.plan).toEqual([{ dueDate: "2026-12-07", amountArs: 536_000, suggestedMethod: "TRANSFERENCIA" }]);

    const tres = datosDelPedido(oferta, "CUOTAS", "2026-12-31");
    expect(tres.descuento).toBeNull();
    expect(tres.opcion).toEqual({ tipo: "CUOTAS", cuotas: 3 });
    expect(tres.plan.map((c) => [c.dueDate, c.amountArs])).toEqual([
      ["2026-12-31", 223_333.33],
      ["2027-01-31", 223_333.33],
      ["2027-02-28", 223_333.34],
    ]);
  });
});

describe("oferta del fotolibro: piezas", () => {
  it("forma de pago, clave del alta y saludo", () => {
    expect(esFormaDePago("UN_PAGO")).toBe(true);
    expect(esFormaDePago("CUOTAS")).toBe(true);
    expect(esFormaDePago("GRATIS")).toBe(false);
    expect(claveDelPedidoOferta("gc1")).toBe("fotolibro-oferta-gc1");
    expect(claveDelPedidoOferta("x".repeat(200))).toHaveLength(90);
    expect(saludo("Ana María Gómez")).toBe("Hola, Ana");
    expect(saludo("  ")).toBe("Hola");
    expect(saludo(null)).toBe("Hola");
  });
});

describe("oferta del fotolibro: tipo de fiesta", () => {
  const pedido = (...nombres: (string | { nombre: string; opcional?: boolean })[]) => ({
    status: "CONFIRMADO",
    items: nombres.map((n) => (typeof n === "string" ? { nombre: n, opcional: false } : n)),
  });

  it.each([
    ["Cobertura 15 años full", "QUINCE"],
    ["Cobertura fiesta de 15", "QUINCE"],
    ["Cobertura boda civil", "CASAMIENTO"],
    ["Cobertura Casamiento completo", "CASAMIENTO"],
    ["Cobertura cumple 50", "CUMPLEANOS"],
    ["Cobertura cumpleaños infantil", "CUMPLEANOS"],
    ["Cobertura Bautismo", "BAUTISMO"],
    ["Cobertura evento corporativo", "FIESTA"],
  ])("%s → %s", (nombre, tipo) => {
    expect(tipoDeFiesta([pedido(nombre)])).toBe(tipo);
  });

  it("sin pedidos, o sólo con video, opcionales, cancelados u otros productos: «tu fiesta»", () => {
    expect(tipoDeFiesta([])).toBe("FIESTA");
    expect(tipoDeFiesta([pedido("Cobertura video 15 años")])).toBe("FIESTA");
    expect(tipoDeFiesta([pedido({ nombre: "Cobertura boda", opcional: true })])).toBe("FIESTA");
    expect(tipoDeFiesta([{ ...pedido("Cobertura boda"), status: "CANCELADO" }])).toBe("FIESTA");
    expect(tipoDeFiesta([pedido("Fotolibro 15 años", "Álbum boda")])).toBe("FIESTA");
    expect(tipoDeFiesta([{ status: "CONFIRMADO", items: null }])).toBe("FIESTA");
  });

  it("gana el primer pedido reconocido (el más nuevo) y el video de al lado no molesta", () => {
    expect(tipoDeFiesta([pedido("Cobertura video boda", "Cobertura foto boda"), pedido("Cobertura 15")])).toBe("CASAMIENTO");
  });

  it("los textos se adaptan y nunca dicen «XV» ni quedan marcadores", () => {
    const cas = textosParaFiesta(oferta.textos, "CASAMIENTO");
    expect(cas.titulo).toBe("Tu casamiento, en un fotolibro para siempre");
    expect(cas.bajada).toMatch(/^Las fotos de tu casamiento merecen/);
    expect(cas.item).toMatch(/^Fotolibro del casamiento — /);
    expect(textosParaFiesta(oferta.textos, "QUINCE").titulo).toBe("Tu fiesta de 15, en un fotolibro para siempre");
    expect(textosParaFiesta(oferta.textos, "CUMPLEANOS").bajada).toMatch(/^Las fotos del cumpleaños/);
    expect(textosParaFiesta(oferta.textos, "BAUTISMO").titulo).toBe("El bautismo, en un fotolibro para siempre");
    const fiesta = textosParaFiesta(oferta.textos, "FIESTA");
    expect(fiesta.titulo).toBe("Tu fiesta, en un fotolibro para siempre");
    expect(fiesta.item).toMatch(/^Fotolibro de la fiesta — /);
    for (const t of ["QUINCE", "CASAMIENTO", "CUMPLEANOS", "BAUTISMO", "FIESTA"] as const) {
      const x = textosParaFiesta(oferta.textos, t);
      const todo = [x.item, x.etiquetaPedido, x.titulo, x.bajada, ...x.incluye].join(" ");
      expect(todo).not.toMatch(/\{|\}|XV/);
    }
  });

  it("el ítem del pedido usa el tipo de fiesta", () => {
    expect(datosDelPedido(oferta, "UN_PAGO", "2026-12-07", "QUINCE").items[0]!.nombre).toMatch(/^Fotolibro de la fiesta de 15 — /);
  });
});
