import test from "node:test";
import assert from "node:assert/strict";
import { buscarEnTodo } from "@/lib/busqueda/buscar-en-todo";
import type { DatosDelPanel } from "@/lib/print-batches/panel";
import { escolaresSegunModo, impresionesSegunModo } from "./modo-completo";

const albumInfo = { id: 2047, escuela: { id: 9, nombre: "Escuela" } };
const datos = () => ({ paraImprimir: [{ albumOrderId: 1, albumInfo }], lotes: [{ id: 3, entradas: [{ id: 4, albumInfo }] }], laboratorios: [] }) as unknown as DatosDelPanel;

test("sin el modo completo, buscar un número no encuentra por el álbum", () => {
  const d = impresionesSegunModo(datos(), false);
  assert.equal(buscarEnTodo(d.paraImprimir[0], "2047"), false);
  assert.equal(buscarEnTodo(d.lotes[0], "2047"), false);
  assert.equal(d.paraImprimir[0]!.albumOrderId, 1);
  assert.deepEqual(impresionesSegunModo(datos(), true), datos());
});

const pedidos = () => [{ id: 1, redemptionOrderId: 20, disenos: [{ id: 5, approvedAt: new Date("2026-12-01T12:00:00Z") }] }, { id: 2, redemptionOrderId: null, disenos: [] }];
const fechas = new Map([[20, new Date("2026-12-02T12:00:00Z")]]);

test("sin el modo completo, los pedidos escolares salen como antes", () => {
  assert.deepEqual(escolaresSegunModo(pedidos(), null), [{ id: 1, redemptionOrderId: 20, disenos: [{ id: 5 }] }, { id: 2, redemptionOrderId: null, disenos: [] }]);
});

test("con el modo completo, llevan cuándo se eligieron las fotos", () => {
  const [uno, dos] = escolaresSegunModo(pedidos(), fechas);
  assert.equal((uno!.canjeadoAt as Date).toISOString(), "2026-12-02T12:00:00.000Z");
  assert.equal(dos!.canjeadoAt, null);
  assert.ok((uno!.disenos as Array<{ approvedAt?: Date }>)[0]!.approvedAt);
});
