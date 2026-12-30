import test from "node:test";
import assert from "node:assert/strict";
import { comparar, type LineaComparada } from "./comparar";
import { juntarFilas, type PedidoEscolar } from "./filas";
import type { DatosDelPanel, EntradaDelPanel, LoteDelPanel, PedidoDelPanel } from "@/lib/print-batches/panel";

const AHORA = new Date("2026-12-30T12:00:00.000Z");
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000).toISOString();

const comun = (id: number, p: Partial<PedidoDelPanel> = {}): PedidoDelPanel => ({
  albumOrderId: id, cliente: "Cliente", album: "Torneo", copias: [], totalCopias: 1, retiraCliente: false, pickupLabContactId: null,
  pagadoAt: hace(1), motivo: null, albumInfo: { id: 5, escuela: null }, ...p,
});
const entrada = (id: number, e: Partial<EntradaDelPanel> = {}): EntradaDelPanel => ({
  id, albumOrderId: 1000 + id, cliente: "Cliente", album: "Torneo", copias: [], totalCopias: 1, retiraCliente: false,
  pickupLabContactId: null, estadoPedido: "CREATED", entregadoAt: null, codigoQr: null, ...e,
});
const lote = (id: number, estado: LoteDelPanel["estado"], entradas: EntradaDelPanel[]): LoteDelPanel => ({
  id, nombre: `Lote ${id}`, estado, entregaPreferida: "RETIRA_FOTOGRAFO", labContactId: 1, laboratorio: null, mensajeAlLab: null,
  fechaPrometida: null, createdAt: hace(5), enviadoAt: hace(4), labAbrioAt: null, labDescargoAt: null, listoAt: null, recibidoAt: null,
  cerradoAt: null, pagadoAlLabAt: null, porFuera: false, entradas,
});
const escolar = (id: number, o: Partial<PedidoEscolar> = {}): PedidoEscolar => ({
  kind: "PACK_EXTERNO", id, redemptionOrderId: 5000 + id, buyerEmail: "", buyerName: "Familia", buyerPhone: null, studentFirstName: null,
  studentLastName: null, createdAt: hace(1), paso: "PARA_IMPRIMIR",
  disenos: [{ id, approvedAt: null, printBatchName: null, sentToPrintAt: null, printedAt: null, deliveredAt: null }],
  album: null, schoolCourse: null, ...o,
});
const datos = (paraImprimir: PedidoDelPanel[], lotes: LoteDelPanel[] = [], recortado = false): DatosDelPanel => ({ paraImprimir, lotes, laboratorios: [], recortado });

function correr(f: { hoy: DatosDelPanel; completo?: DatosDelPanel; escolares?: PedidoEscolar[]; perder?: number }) {
  const escolares = f.escolares ?? [];
  const { filas } = juntarFilas({ comunes: f.completo ?? f.hoy, escolares, lotesEscolares: [] });
  return comparar({ impresiones: f.hoy, escolares, filas: filas.slice(f.perder ?? 0), ahora: AHORA });
}
const linea = (ls: LineaComparada[], paso: LineaComparada["paso"]) => ls.find((l) => l.paso === paso)!;
const sinDudas = (ls: LineaComparada[]) => assert.deepEqual(ls.map((l) => l.sinExplicar), [0, 0, 0, 0]);

test("sin diferencias da cero en los cuatro pasos", () => {
  const ls = correr({
    hoy: datos([comun(1), comun(2, { motivo: "Venció" })], [lote(1, "ENVIADO", [entrada(1), entrada(2, { estadoPedido: "READY_TO_PICKUP" })])]),
    escolares: [escolar(1), escolar(2, { paso: "EN_IMPRENTA" }), escolar(3, { paso: "ENTREGADO" }), escolar(4, { paso: "POR_CANJEAR" }), escolar(5, { paso: "CANCELADO" })],
  });
  assert.deepEqual(ls.map((l) => [l.hoy, l.nueva, l.explicadas.length]), [[2, 2, 0], [2, 2, 0], [1, 1, 0], [1, 1, 0]]);
  sinDudas(ls);
});

test("explica los viejos escolares, que ahora se ocultan", () => {
  const ls = correr({ hoy: datos([]), escolares: [escolar(1, { canjeadoAt: hace(90) })] });
  assert.deepEqual(linea(ls, "PARA_IMPRIMIR").explicadas.map((e) => e.cantidad), [-1]);
  sinDudas(ls);
});

test("los viejos comunes no se ven en ninguna de las dos", () => {
  sinDudas(correr({ hoy: datos([]), completo: datos([comun(1, { pagadoAt: hace(90) })]) }));
});

test("explica los entregados de un lote abierto y los lotes cerrados hace más de 30 días", () => {
  const abierto = lote(1, "ENVIADO", [entrada(1, { entregadoAt: hace(1) })]);
  const viejo = lote(2, "CERRADO", [entrada(2, { entregadoAt: hace(100) }), entrada(3, { entregadoAt: hace(100) })]);
  const ls = correr({ hoy: datos([], [abierto]), completo: datos([], [abierto, viejo]) });
  assert.deepEqual(linea(ls, "ENTREGADOS").explicadas.map((e) => e.cantidad), [1, 2]);
  sinDudas(ls);
});

test("explica las pruebas y lo que se manda aparte, sin contarlos dos veces", () => {
  const aparte = { kind: "TIENDA_ESCOLAR", redemptionOrderId: null, disenos: [] } as const;
  const ls = correr({ hoy: datos([]), escolares: [
    escolar(1, { isDemo: true }), escolar(2, { isDemo: true, paso: "PARA_ENTREGAR" }), escolar(3, { ...aparte, disenos: [] }),
    escolar(4, { ...aparte, disenos: [], isDemo: true, createdAt: hace(90) }), escolar(5, { ...aparte, disenos: [], createdAt: hace(90) }),
  ] });
  assert.equal(linea(ls, "PARA_IMPRIMIR").nueva, 0);
  sinDudas(ls);
});

test("explica los repetidos, en el paso donde estaban", () => {
  const ls = correr({
    hoy: datos([comun(5001)], [lote(1, "ENVIADO", [entrada(1, { albumOrderId: 5002 }), entrada(2, { albumOrderId: 5002, entregadoAt: hace(1) })])]),
    escolares: [escolar(1), escolar(2, { paso: "EN_IMPRENTA" })],
  });
  assert.deepEqual(linea(ls, "PARA_IMPRIMIR").explicadas.map((e) => e.cantidad), [-1]);
  assert.deepEqual(linea(ls, "EN_LABORATORIO").explicadas.map((e) => e.cantidad), [-1]);
  sinDudas(ls);
});

test("explica los que la pantalla actual no llega a mostrar por su tope", () => {
  sinDudas(correr({ hoy: datos([comun(1)], [], true), completo: datos([comun(1), comun(2)]) }));
  assert.equal(linea(correr({ hoy: datos([comun(1)]), completo: datos([comun(1), comun(2)]) }), "PARA_IMPRIMIR").sinExplicar, 1);
});

test("una fila perdida queda sin explicar", () => {
  assert.equal(linea(correr({ hoy: datos([comun(1), comun(2)]), perder: 1 }), "PARA_IMPRIMIR").sinExplicar, -1);
  assert.equal(linea(correr({ hoy: datos([]), escolares: [escolar(1), escolar(2)], perder: 1 }), "PARA_IMPRIMIR").sinExplicar, -1);
});

test("un repetido en pasos distintos queda sin explicar", () => {
  const enLote = datos([], [lote(1, "ENVIADO", [entrada(1, { albumOrderId: 5001 })])]);
  assert.equal(linea(correr({ hoy: enLote, escolares: [escolar(1)] }), "EN_LABORATORIO").sinExplicar, -1);
  assert.equal(linea(correr({ hoy: datos([comun(5001)]), escolares: [escolar(1, { paso: "REVISAR_DISENO" })] }), "PARA_IMPRIMIR").sinExplicar, -1);
});
