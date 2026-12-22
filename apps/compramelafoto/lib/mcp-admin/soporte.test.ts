import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estadisticasSoporte, gravedadDeCaso, type FilaEstadistica } from "./soporte";

const NOW = new Date("2026-12-22T15:00:00Z");
const hace = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

type Caso = Parameters<typeof gravedadDeCaso>[0];
const caso = (cambios: Partial<Caso> = {}): Caso => ({
  status: "OPEN",
  createdAt: hace(2),
  slaDesde: null,
  pedidoPagado: false,
  categoria: null,
  ...cambios,
});

describe("gravedadDeCaso", () => {
  it("abierto con un pedido pagado es grave", () => {
    assert.deepEqual(gravedadDeCaso(caso({ pedidoPagado: true }), NOW), {
      gravedad: "grave",
      motivo: "hay un pedido pagado",
    });
  });

  it("un probable error de la plataforma es grave", () => {
    assert.equal(gravedadDeCaso(caso({ categoria: "PROBABLE_ERROR_CODIGO" }), NOW).gravedad, "grave");
    assert.equal(gravedadDeCaso(caso({ categoria: "OPERATIVO" }), NOW).gravedad, "normal");
  });

  it("según las horas sin respuesta: 73 grave, 25 atención, 2 normal", () => {
    assert.deepEqual(gravedadDeCaso(caso({ createdAt: hace(73) }), NOW), {
      gravedad: "grave",
      motivo: "lleva más de 3 días sin respuesta",
    });
    assert.equal(gravedadDeCaso(caso({ createdAt: hace(25), status: "IN_PROGRESS" }), NOW).gravedad, "atencion");
    assert.equal(gravedadDeCaso(caso(), NOW).gravedad, "normal");
  });

  it("los que esperan al cliente o ya se resolvieron son normales", () => {
    for (const status of ["WAITING_CUSTOMER", "RESOLVED", "CLOSED"] as const) {
      const r = gravedadDeCaso(caso({ status, createdAt: hace(240), pedidoPagado: true }), NOW);
      assert.equal(r.gravedad, "normal", status);
    }
  });

  it("si el reloj volvió a arrancar, cuenta desde ahí y no desde que se abrió", () => {
    assert.equal(gravedadDeCaso(caso({ createdAt: hace(240), slaDesde: hace(2) }), NOW).gravedad, "normal");
    assert.equal(gravedadDeCaso(caso({ createdAt: hace(240), slaDesde: hace(30) }), NOW).gravedad, "atencion");
  });
});

type Mensaje = FilaEstadistica["messages"][number];
const mensaje = (h: number, cambios: Partial<Mensaje> = {}): Mensaje => ({
  createdAt: hace(h),
  isInternal: false,
  origen: "ADMIN",
  author: null,
  ...cambios,
});
const fila = (cambios: Partial<FilaEstadistica> = {}): FilaEstadistica => ({
  status: "OPEN",
  reason: "OTHER",
  createdAt: hace(100),
  slaDesde: null,
  resolvedAt: null,
  messages: [],
  ...cambios,
});

describe("estadisticasSoporte", () => {
  it("sin casos: ceros y medianas en null", () => {
    assert.deepEqual(estadisticasSoporte([], NOW), {
      abiertos: 0,
      resueltos: 0,
      medianaPrimeraRespuestaHs: null,
      medianaResolucionHs: null,
      motivos: [],
      vencidos: 0,
    });
  });

  it("mediana con cantidad impar y par de casos", () => {
    const filas = [2, 4, 30].map((h) =>
      fila({ status: "RESOLVED", resolvedAt: hace(100 - h * 2), messages: [mensaje(100 - h)] }),
    );
    const impar = estadisticasSoporte(filas, NOW);
    assert.equal(impar.medianaPrimeraRespuestaHs, 4);
    assert.equal(impar.medianaResolucionHs, 8);
    const par = estadisticasSoporte(filas.slice(0, 2), NOW);
    assert.equal(par.medianaPrimeraRespuestaHs, 3);
    assert.equal(par.medianaResolucionHs, 6);
  });

  it("sólo cuenta como primera respuesta la del equipo", () => {
    const noCuentan = [
      mensaje(99, { isInternal: true }),
      mensaje(98, { origen: "SISTEMA" }),
      mensaje(97, { origen: "BOT" }),
      mensaje(96, { origen: "CLIENTE_PANEL" }),
      mensaje(95, { origen: null, author: { role: "PHOTOGRAPHER" } }),
      mensaje(94, { origen: null }),
    ];
    assert.equal(estadisticasSoporte([fila({ messages: noCuentan })], NOW).medianaPrimeraRespuestaHs, null);
    // El panel viejo guarda las respuestas del equipo sin origen; el orden de los mensajes no importa.
    const vieja = mensaje(90, { origen: null, author: { role: "ADMIN" } });
    const filas = [fila({ messages: [mensaje(80), vieja, ...noCuentan] })];
    assert.equal(estadisticasSoporte(filas, NOW).medianaPrimeraRespuestaHs, 10);
  });

  it("cuenta abiertos, resueltos, vencidos y motivos de más a menos", () => {
    const r = estadisticasSoporte(
      [
        fila({ reason: "ORDER_STATUS" }),
        fila({ reason: "PAYMENT_FAILED", createdAt: hace(1) }),
        fila({ reason: "PAYMENT_FAILED", status: "WAITING_CUSTOMER" }),
        fila({ reason: "PAYMENT_FAILED", status: "CLOSED", resolvedAt: hace(1) }),
        fila({ reason: "Ana Pérez 3415551234" }),
        fila({ reason: "OTHER" }),
      ],
      NOW,
    );
    assert.equal(r.abiertos, 5);
    assert.equal(r.resueltos, 1);
    assert.equal(r.vencidos, 3);
    // Un motivo escrito a mano puede traer datos: se cuenta como «Otro motivo».
    assert.deepEqual(r.motivos, [
      { motivo: "Problema con el pago", cantidad: 3 },
      { motivo: "Otro motivo", cantidad: 2 },
      { motivo: "Estado del pedido", cantidad: 1 },
    ]);
  });
});
