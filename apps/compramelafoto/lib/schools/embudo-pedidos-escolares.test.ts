import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  PASOS_EMBUDO,
  INFO_PASOS,
  conAvisoDeRetiro,
  contarPorPaso,
  disenosParaRevisar,
  esPasoEmbudo,
  pasoDeCopias,
  pasoDeDiseno,
  pasoDeEstadoDiseno,
  pasoDeItemTienda,
  pasoMasAtrasado,
  pedidosParaMandar,
  packsPendientesPorAlbum,
  separarPorCanjear,
  textoCurso,
  ubicarPedido,
} from "./embudo-pedidos-escolares";

describe("pasos del embudo", () => {
  it("son ocho, numerados en orden", () => {
    assert.equal(PASOS_EMBUDO.length, 8);
    PASOS_EMBUDO.forEach((p, i) => assert.equal(INFO_PASOS[p].numero, i + 1));
  });

  it("reconoce un paso válido y rechaza cualquier otra cosa", () => {
    assert.equal(esPasoEmbudo("REVISAR_DISENO"), true);
    assert.equal(esPasoEmbudo("PAGO_PENDIENTE"), false);
    assert.equal(esPasoEmbudo(undefined), false);
  });

  it("el más atrasado gana", () => {
    assert.equal(pasoMasAtrasado(["PARA_IMPRIMIR", "REVISAR_DISENO", "ENTREGADO"]), "REVISAR_DISENO");
    assert.equal(pasoMasAtrasado(["ENTREGADO"]), "ENTREGADO");
  });
});

describe("estado del diseño", () => {
  it("pendiente es revisar; cambios pedidos; aprobado (con o sin archivo) es para imprimir", () => {
    assert.equal(pasoDeEstadoDiseno("PENDING_PHOTOGRAPHER_APPROVAL"), "REVISAR_DISENO");
    assert.equal(pasoDeEstadoDiseno("NEEDS_ADJUSTMENT"), "CAMBIOS_PEDIDOS");
    assert.equal(pasoDeEstadoDiseno("APPROVED_FOR_EXPORT"), "PARA_IMPRIMIR");
    assert.equal(pasoDeEstadoDiseno("EXPORTED"), "PARA_IMPRIMIR");
    assert.equal(pasoDeEstadoDiseno("CUALQUIERA"), null);
    assert.equal(pasoDeEstadoDiseno(null), null);
  });

  it("las fechas de la tanda 2 hacen avanzar a un diseño aprobado", () => {
    const fecha = new Date("2026-10-14T12:00:00Z");
    assert.equal(pasoDeDiseno({ status: "EXPORTED" }), "PARA_IMPRIMIR");
    assert.equal(pasoDeDiseno({ status: "EXPORTED", sentToPrintAt: fecha }), "EN_IMPRENTA");
    assert.equal(pasoDeDiseno({ status: "EXPORTED", sentToPrintAt: fecha, printedAt: fecha }), "PARA_ENTREGAR");
    assert.equal(
      pasoDeDiseno({ status: "APPROVED_FOR_EXPORT", sentToPrintAt: fecha, printedAt: fecha, deliveredAt: fecha }),
      "ENTREGADO",
    );
    // Llegan como texto desde la API.
    assert.equal(pasoDeDiseno({ status: "EXPORTED", printedAt: "2026-10-14T12:00:00Z" }), "PARA_ENTREGAR");
  });

  it("un diseño que volvió a revisión ignora las fechas viejas de imprenta", () => {
    const fecha = new Date();
    assert.equal(
      pasoDeDiseno({ status: "PENDING_PHOTOGRAPHER_APPROVAL", sentToPrintAt: fecha, printedAt: fecha }),
      "REVISAR_DISENO",
    );
    assert.equal(pasoDeDiseno({ status: "NEEDS_ADJUSTMENT", deliveredAt: fecha }), "CAMBIOS_PEDIDOS");
  });
});

describe("ítems de la tienda escolar", () => {
  it("la cadena física manda sobre el diseño", () => {
    const aprobado = { status: "EXPORTED" };
    assert.equal(pasoDeItemTienda({ status: "PHYSICAL_IN_PROGRESS", diseno: aprobado }), "EN_IMPRENTA");
    assert.equal(pasoDeItemTienda({ status: "AT_SCHOOL", diseno: aprobado }), "PARA_ENTREGAR");
    assert.equal(pasoDeItemTienda({ status: "DELIVERED", diseno: aprobado }), "ENTREGADO");
  });

  it("EXPORTED del ítem (lo pone la aprobación) es para imprimir, no imprenta", () => {
    assert.equal(pasoDeItemTienda({ status: "EXPORTED", diseno: { status: "EXPORTED" } }), "PARA_IMPRIMIR");
    assert.equal(pasoDeItemTienda({ status: "EXPORTED", diseno: null }), "PARA_IMPRIMIR");
  });

  it("si el diseño se tocó después de aprobarlo, vuelve a revisión aunque el ítem diga EXPORTED", () => {
    assert.equal(
      pasoDeItemTienda({ status: "EXPORTED", diseno: { status: "PENDING_PHOTOGRAPHER_APPROVAL" } }),
      "REVISAR_DISENO",
    );
  });

  it("según el diseño", () => {
    assert.equal(
      pasoDeItemTienda({ status: "READY_TO_DESIGN", diseno: { status: "PENDING_PHOTOGRAPHER_APPROVAL" } }),
      "REVISAR_DISENO",
    );
    assert.equal(pasoDeItemTienda({ status: "READY_TO_DESIGN", diseno: { status: "NEEDS_ADJUSTMENT" } }), "CAMBIOS_PEDIDOS");
  });

  it("sin diseño, según el ítem", () => {
    assert.equal(pasoDeItemTienda({ status: "WAITING_SELFIE", diseno: null }), "POR_CANJEAR");
    assert.equal(pasoDeItemTienda({ status: "WAITING_SELECTION", diseno: null }), "POR_CANJEAR");
    assert.equal(pasoDeItemTienda({ status: "READY_TO_DESIGN", diseno: null }), "REVISAR_DISENO");
    assert.equal(pasoDeItemTienda({ status: "NEEDS_CHANGES", diseno: null }), "CAMBIOS_PEDIDOS");
    assert.equal(pasoDeItemTienda({ status: "APPROVED", diseno: null }), "PARA_IMPRIMIR");
  });
});

describe("ubicar un pedido", () => {
  it("tienda escolar: pago pendiente y cancelados quedan fuera de la línea", () => {
    assert.equal(ubicarPedido({ kind: "TIENDA_ESCOLAR", orderStatus: "CREATED", items: [] }), "PAGO_PENDIENTE");
    assert.equal(
      ubicarPedido({ kind: "TIENDA_ESCOLAR", orderStatus: "CANCELED", items: [{ status: "DELIVERED", diseno: null }] }),
      "CANCELADO",
    );
  });

  it("tienda escolar pagada: el ítem más atrasado", () => {
    assert.equal(
      ubicarPedido({
        kind: "TIENDA_ESCOLAR",
        orderStatus: "PAID_HELD",
        items: [
          { status: "DELIVERED", diseno: { status: "EXPORTED" } },
          { status: "READY_TO_DESIGN", diseno: { status: "PENDING_PHOTOGRAPHER_APPROVAL" } },
        ],
      }),
      "REVISAR_DISENO",
    );
    assert.equal(ubicarPedido({ kind: "TIENDA_ESCOLAR", orderStatus: "PAID_HELD", items: [] }), "POR_CANJEAR");
  });

  it("tienda escolar con el pack ya canjeado: sale de «Por canjear» aunque el ítem no avance", () => {
    // Canje sin librito (p. ej. «Misma foto para todos» con una copia 15x21): el ítem queda en
    // APPROVED_BY_MATCH, pero ya no hay nada para elegir.
    const items = [{ status: "APPROVED_BY_MATCH", diseno: null }];
    assert.equal(
      ubicarPedido({
        kind: "TIENDA_ESCOLAR",
        orderStatus: "PAID_HELD",
        items,
        canje: { disenos: [], tieneCopiasFisicas: true, copias: null },
      }),
      "PARA_IMPRIMIR",
    );
    assert.equal(
      ubicarPedido({
        kind: "TIENDA_ESCOLAR",
        orderStatus: "PAID_HELD",
        items,
        canje: { disenos: [], tieneCopiasFisicas: true, copias: { sentToPrintAt: "2026-12-03" } },
      }),
      "EN_IMPRENTA",
    );
    // Sólo digitales: la familia ya lo descargó.
    assert.equal(
      ubicarPedido({
        kind: "TIENDA_ESCOLAR",
        orderStatus: "PAID_HELD",
        items,
        canje: { disenos: [], tieneCopiasFisicas: false, copias: null },
      }),
      "ENTREGADO",
    );
    // Sin canje sigue esperando que alguien elija.
    assert.equal(ubicarPedido({ kind: "TIENDA_ESCOLAR", orderStatus: "PAID_HELD", items }), "POR_CANJEAR");
  });

  it("tienda escolar canjeada: si el ítem ya avanzó, manda el ítem", () => {
    assert.equal(
      ubicarPedido({
        kind: "TIENDA_ESCOLAR",
        orderStatus: "PAID_HELD",
        items: [{ status: "READY_TO_DESIGN", diseno: { status: "PENDING_PHOTOGRAPHER_APPROVAL" } }],
        canje: { disenos: [], tieneCopiasFisicas: true, copias: null },
      }),
      "REVISAR_DISENO",
    );
  });

  it("pack externo sin canje: por canjear", () => {
    assert.equal(
      ubicarPedido({ kind: "PACK_EXTERNO", canjeado: false, disenos: [], tieneCopiasFisicas: false }),
      "POR_CANJEAR",
    );
  });

  it("pack externo canjeado: según sus libritos, el más atrasado", () => {
    assert.equal(
      ubicarPedido({
        kind: "PACK_EXTERNO",
        canjeado: true,
        disenos: [{ status: "EXPORTED" }, { status: "NEEDS_ADJUSTMENT" }],
        tieneCopiasFisicas: true,
      }),
      "CAMBIOS_PEDIDOS",
    );
    assert.equal(
      ubicarPedido({ kind: "PACK_EXTERNO", canjeado: true, disenos: [{ status: "EXPORTED" }], tieneCopiasFisicas: false }),
      "PARA_IMPRIMIR",
    );
    // Estado desconocido: se trata como "para revisar".
    assert.equal(
      ubicarPedido({ kind: "PACK_EXTERNO", canjeado: true, disenos: [{ status: "RARO" }], tieneCopiasFisicas: false }),
      "REVISAR_DISENO",
    );
  });

  it("pack externo canjeado sin librito: copias impresas para imprimir; sólo digital ya entregado", () => {
    assert.equal(
      ubicarPedido({ kind: "PACK_EXTERNO", canjeado: true, disenos: [], tieneCopiasFisicas: true }),
      "PARA_IMPRIMIR",
    );
    assert.equal(
      ubicarPedido({ kind: "PACK_EXTERNO", canjeado: true, disenos: [], tieneCopiasFisicas: false }),
      "ENTREGADO",
    );
  });

  it("pack externo de sólo copias: avanza con las fechas de sus copias", () => {
    const pedido = (copias: Parameters<typeof pasoDeCopias>[0]) =>
      ubicarPedido({ kind: "PACK_EXTERNO", canjeado: true, disenos: [], tieneCopiasFisicas: true, copias });
    assert.equal(pedido(null), "PARA_IMPRIMIR");
    assert.equal(pedido({ sentToPrintAt: new Date() }), "EN_IMPRENTA");
    assert.equal(pedido({ sentToPrintAt: new Date(), printedAt: new Date() }), "PARA_ENTREGAR");
    assert.equal(pedido({ sentToPrintAt: new Date(), printedAt: new Date(), deliveredAt: new Date() }), "ENTREGADO");
  });

  it("pack externo con librito: las fechas de copias no cuentan, manda el librito", () => {
    assert.equal(
      ubicarPedido({
        kind: "PACK_EXTERNO",
        canjeado: true,
        disenos: [{ status: "EXPORTED" }],
        tieneCopiasFisicas: true,
        copias: { sentToPrintAt: new Date(), printedAt: new Date(), deliveredAt: new Date() },
      }),
      "PARA_IMPRIMIR",
    );
  });

  it("pack externo con fechas de la tanda 2", () => {
    assert.equal(
      ubicarPedido({
        kind: "PACK_EXTERNO",
        canjeado: true,
        disenos: [{ status: "EXPORTED", sentToPrintAt: new Date() }],
        tieneCopiasFisicas: true,
      }),
      "EN_IMPRENTA",
    );
  });
});

describe("listo para retirar", () => {
  it("es el paso entre «Para entregar» y «Entregado»", () => {
    const i = PASOS_EMBUDO.indexOf("LISTO_PARA_RETIRAR");
    assert.equal(PASOS_EMBUDO[i - 1], "PARA_ENTREGAR");
    assert.equal(PASOS_EMBUDO[i + 1], "ENTREGADO");
  });

  it("sólo un pedido «Para entregar» con aviso pasa a «Listo para retirar»", () => {
    assert.equal(conAvisoDeRetiro("PARA_ENTREGAR", true), "LISTO_PARA_RETIRAR");
    assert.equal(conAvisoDeRetiro("PARA_ENTREGAR", false), "PARA_ENTREGAR");
    // Ya entregado, o vuelto a imprenta: el aviso viejo no lo mueve.
    assert.equal(conAvisoDeRetiro("ENTREGADO", true), "ENTREGADO");
    assert.equal(conAvisoDeRetiro("EN_IMPRENTA", true), "EN_IMPRENTA");
    assert.equal(conAvisoDeRetiro("CANCELADO", true), "CANCELADO");
  });
});

describe("contar y recorrer", () => {
  it("cuenta por paso con ceros para los vacíos", () => {
    const c = contarPorPaso(["POR_CANJEAR", "POR_CANJEAR", "ENTREGADO", "CANCELADO"]);
    assert.equal(c.POR_CANJEAR, 2);
    assert.equal(c.ENTREGADO, 1);
    assert.equal(c.CANCELADO, 1);
    assert.equal(c.EN_IMPRENTA, 0);
    assert.equal(c.PAGO_PENDIENTE, 0);
  });

  it("los diseños a revisar salen en el orden de la lista, sin repetir y sólo los pendientes", () => {
    const ids = disenosParaRevisar([
      { disenos: [{ id: 5, status: "PENDING_PHOTOGRAPHER_APPROVAL" }, { id: 6, status: "EXPORTED" }] },
      { disenos: [{ id: null, status: null }] },
      { disenos: [{ id: 2, status: "PENDING_PHOTOGRAPHER_APPROVAL" }, { id: 5, status: "PENDING_PHOTOGRAPHER_APPROVAL" }] },
      { disenos: [{ id: 9, status: "NEEDS_ADJUSTMENT" }] },
    ]);
    assert.deepEqual(ids, [5, 2]);
  });

  it("texto del curso", () => {
    assert.equal(textoCurso({ name: "5°", division: "A" }), "5° A");
    assert.equal(textoCurso({ name: "Sala de 5", division: null }), "Sala de 5");
    assert.equal(textoCurso(null), null);
    assert.equal(textoCurso({ name: "  ", division: "B" }), null);
  });
});

describe("packsPendientesPorAlbum (aviso a un curso)", () => {
  const pack = (id: number, albumId: number, extra: Record<string, unknown> = {}) => ({
    id,
    kind: "PACK_EXTERNO",
    isDemo: false,
    redemptionOrderId: null as number | null,
    album: { id: albumId } as { id: number } | null,
    ...extra,
  });
  it("agrupa por álbum sólo los packs de la lista que faltan canjear", () => {
    const r = packsPendientesPorAlbum([
      pack(4339, 1106),
      pack(4340, 1106),
      pack(4341, 1106, { redemptionOrderId: 9000 }),
      pack(5023, 1106, { isDemo: true }),
      pack(77, 2),
      { id: 12, kind: "TIENDA_ESCOLAR", album: { id: 1106 } },
      pack(4339, 1106),
      pack(1, 3, { album: null }),
    ]);
    assert.deepEqual(
      [...r.entries()],
      [
        [1106, [4339, 4340]],
        [2, [77]],
      ],
    );
  });
  it("incluye los packs pagados en la web, con el id del pack y no el de la pre-compra (álbum 1901)", () => {
    const web = (id: number, packOrderIds: number[], extra: Record<string, unknown> = {}) => ({
      id,
      kind: "TIENDA_ESCOLAR",
      isDemo: false,
      packOrderIds,
      album: { id: 1901 },
      eligeQuien: "FAMILIA" as const,
      ...extra,
    });
    const r = packsPendientesPorAlbum([
      web(883, [8633]),
      web(884, [8634, 8635]),
      web(885, [8636], { redemptionOrderId: 9000 }),
      web(886, [8637], { eligeQuien: "FOTOGRAFO" }),
      web(887, []),
      { ...pack(8700, 1901), packOrderIds: [8700] },
    ]);
    assert.deepEqual([...r.entries()], [[1901, [8633, 8634, 8635, 8700]]]);
  });
  it("lista vacía → nada que avisar", () => {
    assert.equal(packsPendientesPorAlbum([]).size, 0);
  });
});

describe("separarPorCanjear (quién elige las fotos)", () => {
  const fila = (id: number, paso: string, eligeQuien?: "FAMILIA" | "FOTOGRAFO" | null) => ({ id, paso, eligeQuien });

  it("reparte los pedidos por canjear entre la familia y el fotógrafo", () => {
    const r = separarPorCanjear([fila(1, "POR_CANJEAR", "FAMILIA"), fila(2, "POR_CANJEAR", "FOTOGRAFO")]);
    assert.deepEqual(r.familia.map((f) => f.id), [1]);
    assert.deepEqual(r.fotografo.map((f) => f.id), [2]);
  });

  it("ignora los que ya no están por canjear", () => {
    const r = separarPorCanjear([fila(1, "REVISAR_DISENO", "FOTOGRAFO"), fila(2, "ENTREGADO", null)]);
    assert.equal(r.familia.length + r.fotografo.length, 0);
  });

  it("sin dato de quién elige, le toca a la familia", () => {
    const r = separarPorCanjear([fila(1, "POR_CANJEAR"), fila(2, "POR_CANJEAR", null)]);
    assert.deepEqual(r.familia.map((f) => f.id), [1, 2]);
  });
});

describe("packsPendientesPorAlbum no avisa a quien no elige", () => {
  it("deja afuera los packs que elige el fotógrafo", () => {
    const filas = [
      { id: 1, kind: "PACK_EXTERNO", isDemo: false, redemptionOrderId: null, album: { id: 7 }, eligeQuien: "FOTOGRAFO" as const },
      { id: 2, kind: "PACK_EXTERNO", isDemo: false, redemptionOrderId: null, album: { id: 7 }, eligeQuien: "FAMILIA" as const },
    ];
    assert.deepEqual(packsPendientesPorAlbum(filas).get(7), [2]);
  });
});

describe("pedidos para mandar al laboratorio", () => {
  const real = { id: 1 };
  const prueba = { id: 2, isDemo: true };
  it("sin marcar nada van todos menos los de prueba", () => {
    assert.deepEqual(pedidosParaMandar([], [real, prueba]), [real]);
  });
  it("uno de prueba marcado a mano sí va", () => {
    assert.deepEqual(pedidosParaMandar([prueba], [real, prueba]), [prueba]);
  });
});
