import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { esPasoEmbudo } from "@/lib/schools/embudo-pedidos-escolares";
import { getBulkLabOrders, PANELES_DE_IMPRESION } from "./orders-bulk-helpers";
import type { PhotographerOrderRow } from "./photographer-order-types";

function pedido(id: number, cambios: Partial<PhotographerOrderRow> = {}): PhotographerOrderRow {
  return {
    id, customerName: null, customerEmail: null, customerPhone: null, pickupBy: "PHOTOGRAPHER", labName: "-",
    createdAtText: "", statusUpdatedAtText: "", itemsCount: 1, currency: "ARS", total: 0,
    status: "PAID", source: "ALBUM_ORDER", fulfillmentKind: "PRINT", ...cambios,
  };
}

describe("«Mandar al laboratorio» desde Pedidos", () => {
  it("cuenta sólo pedidos de álbum pagados y con copias", () => {
    const elegidos = getBulkLabOrders([
      pedido(1),
      pedido(2, { fulfillmentKind: "MIXED" }),
      pedido(3, { fulfillmentKind: "DIGITAL" }),
      pedido(4, { status: "PENDING" }),
      pedido(5, { isDemo: true }),
      pedido(6, { source: "PRINT_ORDER", paymentStatus: "PAID" }),
    ]);
    assert.deepEqual(elegidos.map((o) => o.id), [1, 2]);
  });

  it("el enlace escolar abre un paso que existe", () => {
    const escolar = PANELES_DE_IMPRESION.find((p) => p.href.startsWith("/fotografo/escuelas/pedidos"));
    assert.ok(esPasoEmbudo(new URL(escolar!.href, "https://x.test").searchParams.get("paso")));
  });
});
