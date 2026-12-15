import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buyerLabel,
  connectionLabel,
  daysUntil,
  emptyText,
  formatDiaAR,
  formatFechaAR,
  formatHaceCuanto,
  formatPesos,
} from "./format";

describe("buyerLabel", () => {
  it("muestra solo el nombre de pila de un pedido pagado", () => {
    assert.equal(
      buyerLabel({ id: 7, buyerName: "Ana María Pérez", status: "PAID" }, false),
      "Ana",
    );
  });

  it("oculta el comprador de un pedido no pagado si no se permite revelarlo", () => {
    const pending = { id: 7, buyerName: "Ana María Pérez", status: "PENDING" as const };
    assert.equal(buyerLabel(pending, false), "Pedido #7");
  });

  it("muestra el nombre de un pedido no pagado si se permite revelarlo", () => {
    const pending = { id: 7, buyerName: "Ana María Pérez", status: "PENDING" as const };
    assert.equal(buyerLabel(pending, true), "Ana");
  });

  it("cae a «Pedido #id» si no hay nombre usable", () => {
    assert.equal(buyerLabel({ id: 7, buyerName: null, status: "PAID" }, false), "Pedido #7");
    assert.equal(buyerLabel({ id: 7, buyerName: "   ", status: "PAID" }, false), "Pedido #7");
  });

  it("no muestra el apellido cuando el nombre viene como «Apellido, Nombre»", () => {
    assert.equal(
      buyerLabel({ id: 7, buyerName: "Pérez, Ana", status: "PAID" }, false),
      "Pedido #7",
    );
  });

  it("cae a «Pedido #id» si la primera palabra no tiene letras", () => {
    assert.equal(
      buyerLabel({ id: 7, buyerName: "😀 Ana", status: "PAID" }, false),
      "Pedido #7",
    );
  });

  it("quita la puntuación que rodea al nombre", () => {
    assert.equal(
      buyerLabel({ id: 7, buyerName: "(Ana)", status: "PAID" }, false),
      "Ana",
    );
  });

  it("nunca muestra un email ni un nombre con dígitos", () => {
    assert.equal(
      buyerLabel({ id: 7, buyerName: "ana@gmail.com", status: "PAID" }, false),
      "Pedido #7",
    );
    assert.equal(
      buyerLabel({ id: 7, buyerName: "Ana2 Pérez", status: "PAID" }, false),
      "Pedido #7",
    );
  });
});

describe("formatPesos", () => {
  it("formatea montos en pesos con separador de miles", () => {
    assert.equal(formatPesos(84000), "$84.000");
  });

  it("formatea cero y negativos sin espacio tras el «$»", () => {
    assert.equal(formatPesos(0), "$0");
    assert.equal(formatPesos(-84000), "-$84.000");
  });
});

describe("formatFechaAR", () => {
  it("muestra día, mes, hora y minutos en hora de Buenos Aires", () => {
    assert.equal(formatFechaAR(new Date("2026-12-15T17:30:00Z")), "15/12 14:30");
  });

  it("muestra medianoche como 00:00 y no como 24:00", () => {
    assert.equal(formatFechaAR(new Date("2026-12-15T03:00:00Z")), "15/12 00:00");
  });
});

describe("emptyText", () => {
  it("devuelve el texto de ventas vacías", () => {
    assert.equal(emptyText("ventas"), "Todavía no tenés ventas en este período.");
  });

  it("devuelve los textos de álbumes, pedidos y oportunidades", () => {
    assert.equal(emptyText("albumes"), "No encontré álbumes con ese filtro.");
    assert.equal(emptyText("pedidos"), "No hay pedidos sin pagar en este momento.");
    assert.equal(
      emptyText("oportunidades"),
      "Por ahora no veo oportunidades claras. Todo en orden.",
    );
  });
});

describe("daysUntil", () => {
  const now = new Date("2026-12-15T12:00:00Z");

  it("redondea hacia arriba los días que faltan", () => {
    assert.equal(daysUntil(new Date("2026-12-17T00:00:00Z"), now), 2);
  });

  it("devuelve negativo cuando la fecha ya pasó", () => {
    assert.equal(daysUntil(new Date("2026-12-13T12:00:00Z"), now), -2);
  });
});

describe("formatDiaAR", () => {
  it("devuelve sólo el día y el mes en hora argentina", () => {
    assert.equal(formatDiaAR(new Date("2026-12-15T17:30:00Z")), "15/12");
    // 02:00 UTC del 16 todavía es 15 en Buenos Aires
    assert.equal(formatDiaAR(new Date("2026-12-16T02:00:00Z")), "15/12");
  });
});

describe("formatHaceCuanto", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const antes = (ms: number) => new Date(now.getTime() - ms);
  it("sin fecha: sin uso todavía", () => {
    assert.equal(formatHaceCuanto(null, now), "sin uso todavía");
  });
  it("menos de un minuto", () => {
    assert.equal(formatHaceCuanto(antes(30_000), now), "hace un momento");
    assert.equal(formatHaceCuanto(antes(-5_000), now), "hace un momento");
  });
  it("minutos, horas y días", () => {
    assert.equal(formatHaceCuanto(antes(5 * 60_000), now), "hace 5 min");
    assert.equal(formatHaceCuanto(antes(59 * 60_000), now), "hace 59 min");
    assert.equal(formatHaceCuanto(antes(2 * 3600_000 + 10 * 60_000), now), "hace 2 h");
    assert.equal(formatHaceCuanto(antes(23 * 3600_000), now), "hace 23 h");
    assert.equal(formatHaceCuanto(antes(24 * 3600_000), now), "hace 1 día");
    assert.equal(formatHaceCuanto(antes(3 * 24 * 3600_000), now), "hace 3 días");
  });
});

describe("connectionLabel", () => {
  it("Claude si el nombre lo contiene; si no, el nombre registrado", () => {
    assert.equal(connectionLabel("Claude"), "Claude");
    assert.equal(connectionLabel("Claude Desktop (Mac)"), "Claude");
    assert.equal(connectionLabel("Otro cliente"), "Otro cliente");
  });
});
