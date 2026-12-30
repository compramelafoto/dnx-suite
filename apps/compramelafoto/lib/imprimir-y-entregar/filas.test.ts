import test from "node:test";
import assert from "node:assert/strict";
import { juntarFilas, type LoteEscolar, type PedidoEscolar } from "./filas";
import type { DatosDelPanel, EntradaDelPanel, LoteDelPanel, PedidoDelPanel } from "@/lib/print-batches/panel";

const FECHA = "2026-12-01T12:00:00.000Z";

const comun = (p: Partial<PedidoDelPanel> = {}): PedidoDelPanel => ({
  albumOrderId: 10, cliente: "Cliente Uno", album: "Torneo", copias: [{ medida: "15x21", acabado: "", cantidad: 2 }], totalCopias: 2,
  retiraCliente: false, pickupLabContactId: null, pagadoAt: FECHA, motivo: null, email: "uno@example.com", telefono: null,
  albumInfo: { id: 5, escuela: null }, ...p,
});
const entrada = (e: Partial<EntradaDelPanel> = {}): EntradaDelPanel => ({
  id: 1, albumOrderId: 20, cliente: "Cliente Dos", album: "Torneo", copias: [], totalCopias: 0, retiraCliente: false,
  pickupLabContactId: null, estadoPedido: "CREATED", entregadoAt: null, codigoQr: null, albumInfo: { id: 5, escuela: null }, ...e,
});
const lote = (l: Partial<LoteDelPanel> = {}): LoteDelPanel => ({
  id: 3, nombre: "Lote 3", estado: "ENVIADO", entregaPreferida: "RETIRA_FOTOGRAFO", labContactId: 1, laboratorio: "Lab Uno", mensajeAlLab: null,
  fechaPrometida: null, createdAt: FECHA, enviadoAt: FECHA, labAbrioAt: null, labDescargoAt: null, listoAt: null, recibidoAt: null,
  cerradoAt: null, pagadoAlLabAt: null, porFuera: false, entradas: [entrada()], ...l,
});
const PIEZA = { printBatchName: null, sentToPrintAt: null, printedAt: null, deliveredAt: null };
const escolar = (o: Partial<PedidoEscolar> = {}): PedidoEscolar => ({
  kind: "PACK_EXTERNO", id: 100, redemptionOrderId: 200, buyerEmail: "familia@example.com", buyerName: "Familia", buyerPhone: null,
  studentFirstName: "Alumno", studentLastName: "Prueba", createdAt: FECHA, isDemo: false, paso: "PARA_IMPRIMIR",
  disenos: [{ id: 1, approvedAt: null, ...PIEZA }], copias: null,
  album: { id: 7, title: "Egresados", school: { id: 9, name: "Escuela Uno" } }, schoolCourse: { name: "7°", division: "A" }, ...o,
});
const juntar = (f: { para?: PedidoDelPanel[]; lotes?: LoteDelPanel[]; escolares?: PedidoEscolar[]; lotesEscolares?: LoteEscolar[] }) =>
  juntarFilas({
    comunes: { paraImprimir: f.para ?? [], lotes: f.lotes ?? [], laboratorios: [] } satisfies DatosDelPanel,
    escolares: f.escolares ?? [], lotesEscolares: f.lotesEscolares ?? [],
  });
const una = (f: Parameters<typeof juntar>[0]) => {
  const { filas } = juntar(f);
  assert.equal(filas.length, 1);
  return filas[0]!;
};

test("un pedido común sin lote está para imprimir", () => {
  const f = una({ para: [comun()] });
  assert.equal(f.paso, "PARA_IMPRIMIR");
  assert.equal(f.lote, null);
  assert.equal(f.pedidoId, 10);
  assert.equal(f.detalle, "2× 15x21");
  assert.equal(f.desde, FECHA);
});

test("un pedido común con motivo sigue en para imprimir, con su motivo", () => {
  const f = una({ para: [comun({ motivo: "El álbum venció." })] });
  assert.equal(f.paso, "PARA_IMPRIMIR");
  assert.equal(f.motivo, "El álbum venció.");
});

test("un lote armado está para imprimir y se marca como sin mandar", () => {
  const f = una({ lotes: [lote({ estado: "ARMADO", enviadoAt: null })] });
  assert.equal(f.paso, "PARA_IMPRIMIR");
  assert.equal(f.lote?.armadoSinMandar, true);
});

test("un lote enviado está en el laboratorio, con su fase", () => {
  const f = una({ lotes: [lote({ labDescargoAt: FECHA })] });
  assert.equal(f.paso, "EN_LABORATORIO");
  assert.equal(f.lote?.fase, "Descargado por el laboratorio");
  assert.equal(f.lote?.laboratorio, "Lab Uno");
  assert.equal(f.lote?.armadoSinMandar, false);
});

test("listo para retirar: avisado, salvo que se haya impreso por fuera", () => {
  const entradas = [entrada({ estadoPedido: "READY_TO_PICKUP" })];
  const normal = una({ lotes: [lote({ entradas })] });
  assert.equal(normal.paso, "LISTOS");
  assert.equal(normal.avisado, true);
  const porFuera = una({ lotes: [lote({ entradas, estado: "RECIBIDO", porFuera: true })] });
  assert.equal(porFuera.paso, "LISTOS");
  assert.equal(porFuera.avisado, false);
});

test("un pedido ya entregado de un lote abierto cuenta como entregado", () => {
  assert.equal(una({ lotes: [lote({ entradas: [entrada({ entregadoAt: FECHA })] })] }).paso, "ENTREGADOS");
});

test("los pasos previos escolares no caen en ninguno de los cuatro pasos", () => {
  for (const [paso, previo] of [["POR_CANJEAR", "POR_ELEGIR"], ["REVISAR_DISENO", "PARA_REVISAR"], ["CAMBIOS_PEDIDOS", "ESPERANDO_CAMBIOS"]] as const) {
    const f = una({ escolares: [escolar({ paso })] });
    assert.equal(f.paso, null);
    assert.equal(f.previo, previo);
  }
});

const ENVIO = { laboratorio: "Lab Dos", estado: "EN_PRODUCCION" as const, labAbrioAt: null, labDescargoAt: null };

test("escolar en imprenta: toma el lote del diseño o el de sus copias", () => {
  const enLote = { ...PIEZA, printBatchName: "Lote 3", sentToPrintAt: FECHA };
  const lotesEscolares = [{ nombre: "Lote 3", envio: ENVIO }];
  const conDiseno = una({ escolares: [escolar({ paso: "EN_IMPRENTA", disenos: [{ id: 1, approvedAt: null, ...enLote }] })], lotesEscolares });
  assert.equal(conDiseno.paso, "EN_LABORATORIO");
  assert.equal(conDiseno.lote?.nombre, "Lote 3");
  assert.equal(conDiseno.lote?.laboratorio, "Lab Dos");
  assert.equal(conDiseno.lote?.fase, "En producción");
  const conCopias = una({ escolares: [escolar({ paso: "EN_IMPRENTA", disenos: [], copias: enLote })], lotesEscolares });
  assert.equal(conCopias.lote?.nombre, "Lote 3");
});

test("con piezas en dos lotes, muestra el que todavía se está imprimiendo", () => {
  const disenos = [
    { id: 1, approvedAt: null, ...PIEZA, printBatchName: "Lote 1", sentToPrintAt: FECHA, printedAt: FECHA },
    { id: 2, approvedAt: null, ...PIEZA, printBatchName: "Lote 2", sentToPrintAt: FECHA },
  ];
  assert.equal(una({ escolares: [escolar({ paso: "EN_IMPRENTA", disenos })] }).lote?.nombre, "Lote 2");
});

test("un lote escolar viejo, sin envío registrado, lo dice", () => {
  const disenos = [{ id: 1, approvedAt: null, ...PIEZA, printBatchName: "Viejo", sentToPrintAt: FECHA }];
  const f = una({ escolares: [escolar({ paso: "EN_IMPRENTA", disenos })], lotesEscolares: [{ nombre: "Viejo", envio: null }] });
  assert.equal(f.lote?.fase, "Mandado antes, por fuera del sistema");
});

test("escolar impreso: falta avisar o ya avisado", () => {
  const falta = una({ escolares: [escolar({ paso: "PARA_ENTREGAR" })] });
  assert.deepEqual([falta.paso, falta.avisado], ["LISTOS", false]);
  const avisado = una({ escolares: [escolar({ paso: "LISTO_PARA_RETIRAR" })] });
  assert.deepEqual([avisado.paso, avisado.avisado], ["LISTOS", true]);
  assert.equal(una({ escolares: [escolar({ paso: "ENTREGADO" })] }).paso, "ENTREGADOS");
});

test("lo que no se pagó o se canceló no aparece", () => {
  assert.equal(juntar({ escolares: [escolar({ paso: "PAGO_PENDIENTE" }), escolar({ paso: "CANCELADO" })] }).filas.length, 0);
});

test("un pedido de tienda sin diseño ni copias se manda aparte", () => {
  assert.equal(una({ escolares: [escolar({ kind: "TIENDA_ESCOLAR", redemptionOrderId: null, disenos: [] })] }).aparte, true);
  assert.equal(una({ escolares: [escolar({ kind: "TIENDA_ESCOLAR" })] }).aparte, false);
  assert.equal(una({ escolares: [escolar({ kind: "TIENDA_ESCOLAR", disenos: [], copias: PIEZA })] }).aparte, false);
});

test("el mismo pedido en las dos fuentes sale una vez, como escolar", () => {
  const { filas, repetidos } = juntar({ para: [comun({ albumOrderId: 200 })], escolares: [escolar()] });
  assert.equal(filas.length, 1);
  assert.equal(filas[0]!.origen, "ESCOLAR");
  assert.deepEqual(repetidos, [{ pedidoId: 200, coincide: true }]);
});

test("si el escolar está cancelado, el pedido común no se pierde", () => {
  const { filas, repetidos } = juntar({ para: [comun({ albumOrderId: 200 })], escolares: [escolar({ paso: "CANCELADO" })] });
  assert.equal(filas.length, 1);
  assert.equal(filas[0]!.origen, "COMUN");
  assert.deepEqual(repetidos, []);
});

test("lugar: la escuela junta packs y copias sueltas", () => {
  const { filas } = juntar({ para: [comun({ albumInfo: { id: 7, escuela: { id: 9, nombre: "Escuela Uno" } } })], escolares: [escolar()] });
  assert.deepEqual(filas.map((f) => f.lugar), Array(2).fill({ clave: "escuela-9", nombre: "Escuela Uno", tipo: "COLEGIO" }));
});

test("lugar: un álbum sin escuela es un evento con su título", () => {
  assert.deepEqual(una({ para: [comun()] }).lugar, { clave: "album-5", nombre: "Torneo", tipo: "EVENTO" });
});

test("lugar: escolar sin escuela vinculada va por su álbum, y sus copias sueltas también", () => {
  const { filas } = juntar({
    para: [comun({ album: "Egresados", albumInfo: { id: 7, escuela: null } })],
    escolares: [escolar({ album: { id: 7, title: "Egresados", school: { id: 0, name: "Escuela Escrita" } } })],
  });
  assert.deepEqual(filas.map((f) => f.lugar), Array(2).fill({ clave: "album-7", nombre: "Escuela Escrita", tipo: "COLEGIO" }));
});

test("un pedido escolar sin álbum igual se muestra", () => {
  const f = una({ escolares: [escolar({ album: null })] });
  assert.equal(f.lugar.tipo, "COLEGIO");
  assert.equal(f.lugar.nombre, "Sin colegio");
});

test("la antigüedad escolar corre desde la última aprobación del diseño", () => {
  const disenos = ["2026-12-10T00:00:00.000Z", "2026-12-12T00:00:00.000Z"].map((approvedAt, id) => ({ id, approvedAt, ...PIEZA }));
  assert.equal(una({ escolares: [escolar({ disenos })] }).desde, "2026-12-12T00:00:00.000Z");
  assert.equal(una({ escolares: [escolar({ canjeadoAt: FECHA })] }).desde, FECHA);
});

test("nombre, curso, prueba y claves que no se pisan", () => {
  const f = una({ escolares: [escolar({ isDemo: true })] });
  assert.deepEqual([f.nombre, f.curso, f.esPrueba, f.pedidoId], ["Alumno Prueba", "7° A", true, 200]);
  assert.equal(una({ escolares: [escolar({ studentFirstName: null, studentLastName: null })] }).nombre, "Familia");
  const { filas } = juntar({ para: [comun({ albumOrderId: 100 })], escolares: [escolar(), escolar({ kind: "TIENDA_ESCOLAR", redemptionOrderId: null })] });
  assert.equal(new Set(filas.map((x) => x.clave)).size, 3);
});

test("un canje recién elegido espera desde que se eligió, no desde que se pagó el pack", () => {
  const f = una({ escolares: [escolar({ createdAt: "2026-06-01T12:00:00.000Z", canjeadoAt: FECHA, disenos: [], copias: PIEZA })] });
  assert.equal(f.desde, FECHA);
  assert.equal(una({ escolares: [escolar({ disenos: [], copias: PIEZA })] }).desde, null);
});

test("una preventa de prueba de la tienda es un pedido de prueba", () => {
  assert.equal(una({ escolares: [escolar({ kind: "TIENDA_ESCOLAR", isDemo: false, isTest: true })] }).esPrueba, true);
});

test("si el pedido repetido está en otro paso, lo marca una sola vez", () => {
  const { repetidos } = juntar({
    lotes: [lote({ entradas: [entrada({ albumOrderId: 200 }), entrada({ id: 2, albumOrderId: 200 })] })], escolares: [escolar()],
  });
  assert.deepEqual(repetidos, [{ pedidoId: 200, coincide: false }]);
  assert.deepEqual(juntar({ para: [comun({ albumOrderId: 200 })], escolares: [escolar({ paso: "REVISAR_DISENO" })] }).repetidos, [{ pedidoId: 200, coincide: false }]);
});

test("con un librito mandado y otro sin mandar, está para imprimir y no dentro del lote", () => {
  const disenos = [
    { id: 1, approvedAt: FECHA, ...PIEZA, printBatchName: "Lote 1", sentToPrintAt: FECHA, printedAt: FECHA },
    { id: 2, approvedAt: FECHA, ...PIEZA },
  ];
  const f = una({ escolares: [escolar({ disenos })] });
  assert.equal(f.lote, null);
  assert.equal(f.detalle, "2 libritos · una parte ya fue en Lote 1");
  assert.ok(f.buscable.includes("Lote 1"));
});
