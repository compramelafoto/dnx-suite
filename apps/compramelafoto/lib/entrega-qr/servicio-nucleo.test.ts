import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ejecutarAccionCon, registrarEnEscuelaCon, type AccionesReales, type DbDeEventos } from "./servicio-nucleo";
import type { PedidoDelSobre } from "./resolver";
import type { Paso } from "./reglas";

function pedido(tipo: "COMUN" | "ESCOLAR_TIENDA" | "ESCOLAR_CANJE", paso: Paso, pasoEscolar: string | null, statusComun: string | null = null): PedidoDelSobre {
  return {
    tipo,
    textoDelEstado: "Estado",
    reglas: { tipo, paso, pasoEscolar, retiraCliente: false, statusComun },
    disenos: [],
    interno: { printOrderId: tipo === "COMUN" ? 7 : null, itemTiendaId: tipo === "ESCOLAR_TIENDA" ? 8 : null, orderCanjeId: tipo === "ESCOLAR_CANJE" ? 9 : null },
  } as unknown as PedidoDelSobre;
}

function dbFalsa() {
  const eventos: Array<{ pedidoId: number; evento: string }> = [];
  let movidos = 0;
  const db: DbDeEventos = {
    existeEvento: async (_t, id, ev) => eventos.some((e) => e.pedidoId === id && e.evento === ev),
    crearEvento: async (d) => void eventos.push({ pedidoId: d.pedidoId, evento: d.evento }),
    moverAParaEntregar: async () => void movidos++,
    transaccion: (fn) => fn(db),
  };
  return { db, eventos, movidos: () => movidos };
}

describe("registrarEnEscuelaCon", () => {
  it("la primera vez crea el evento y mueve; la segunda no hace nada", async () => {
    const f = dbFalsa();
    const p = pedido("ESCOLAR_TIENDA", "PARA_IMPRIMIR", "PARA_IMPRIMIR");
    assert.deepEqual(await registrarEnEscuelaCon(f.db, p, 1, true), { registrado: true });
    assert.deepEqual(await registrarEnEscuelaCon(f.db, p, 1, true), { registrado: false });
    assert.equal(f.eventos.length, 1);
    assert.equal(f.movidos(), 1);
  });
  it("sin mover registra pero no mueve", async () => {
    const f = dbFalsa();
    await registrarEnEscuelaCon(f.db, pedido("ESCOLAR_CANJE", "PARA_IMPRIMIR", "REVISAR_DISENO"), 1, false);
    assert.equal(f.eventos.length, 1);
    assert.equal(f.movidos(), 0);
  });
  it("no mueve un pedido entregado o cancelado aunque se pida", async () => {
    for (const paso of ["ENTREGADO", "CANCELADO"] as const) {
      const f = dbFalsa();
      await registrarEnEscuelaCon(f.db, pedido("ESCOLAR_CANJE", paso, "EN_IMPRENTA"), 1, true);
      assert.equal(f.movidos(), 0);
    }
  });
  it("en un pedido común no registra nada", async () => {
    const f = dbFalsa();
    assert.deepEqual(await registrarEnEscuelaCon(f.db, pedido("COMUN", "PREPARACION", null, "CREATED"), 1, true), { registrado: false });
    assert.equal(f.eventos.length, 0);
  });
});

function accionesFalsas() {
  const llamadas: string[] = [];
  const quienes: Array<{ userId?: number; nota: string }> = [];
  const eventos: Array<{ evento: string; nota: string | null; userId: number | null; dispositivoId: number | null }> = [];
  const a: AccionesReales = {
    listoComun: async (_i, q) => void (llamadas.push("listoComun"), quienes.push(q)),
    entregadoComun: async (_i, q) => void llamadas.push(`entregadoComun:${q.nota}`),
    marcarEscolar: async (_p, acc) => (llamadas.push(`escolar:${acc}`), true),
    crearEvento: async (d) => void eventos.push({ evento: d.evento, nota: d.nota, userId: d.userId, dispositivoId: d.dispositivoId }),
  };
  return { a, llamadas, eventos, quienes };
}

describe("ejecutarAccionCon", () => {
  it("rechaza lo que el actor no puede y no toca nada", async () => {
    const f = accionesFalsas();
    const r = await ejecutarAccionCon(f.a, pedido("ESCOLAR_TIENDA", "PARA_ENTREGAR", "PARA_ENTREGAR"), "ANONIMO", "ENTREGADO", null);
    assert.equal(r.ok, false);
    assert.deepEqual(f.llamadas, []);
    assert.equal(f.eventos.length, 0);
  });
  it("común: listo usa el servicio de lotes y deja evento", async () => {
    const f = accionesFalsas();
    const r = await ejecutarAccionCon(f.a, pedido("COMUN", "PREPARACION", null, "CREATED"), "FOTOGRAFO", "LISTO", 5);
    assert.deepEqual(r, { ok: true });
    assert.deepEqual(f.llamadas, ["listoComun"]);
    assert.equal(f.eventos[0].evento, "LISTO");
  });
  it("común: el cliente que recibe deja nota y evento RECIBIDO", async () => {
    const f = accionesFalsas();
    await ejecutarAccionCon(f.a, pedido("COMUN", "PARA_ENTREGAR", null, "READY_TO_PICKUP"), "CLIENTE", "RECIBIDO", null);
    assert.deepEqual(f.llamadas, ["entregadoComun:Confirmado por el cliente"]);
    assert.equal(f.eventos[0].evento, "RECIBIDO");
  });
  it("escolar: LISTO del laboratorio marca y deja evento (sin aviso: no hay camino de correo)", async () => {
    const f = accionesFalsas();
    const r = await ejecutarAccionCon(f.a, pedido("ESCOLAR_CANJE", "EN_LABORATORIO", "EN_IMPRENTA"), "LAB", "LISTO", null);
    assert.deepEqual(r, { ok: true });
    assert.deepEqual(f.llamadas, ["escolar:LISTO"]);
    assert.equal(f.eventos[0].evento, "LISTO");
  });
  it("escolar: si el paso no lo permite no deja evento", async () => {
    const f = accionesFalsas();
    f.a.marcarEscolar = async () => false;
    const r = await ejecutarAccionCon(f.a, pedido("ESCOLAR_TIENDA", "PARA_ENTREGAR", "PARA_ENTREGAR"), "ESCUELA", "ENTREGADO", 3);
    assert.equal(r.ok, false);
    assert.equal(f.eventos.length, 0);
  });
  it("si el servicio falla devuelve el error y no deja evento", async () => {
    const f = accionesFalsas();
    f.a.listoComun = async () => {
      throw new Error("Ese pedido ya está cerrado.");
    };
    const r = await ejecutarAccionCon(f.a, pedido("COMUN", "PREPARACION", null, "CREATED"), "ADMIN", "LISTO", 1);
    assert.deepEqual(r, { ok: false, error: "Ese pedido ya está cerrado." });
    assert.equal(f.eventos.length, 0);
  });
  it("si el historial falla después de la acción, igual devuelve ok (la acción ya está hecha)", async () => {
    const f = accionesFalsas();
    f.a.crearEvento = async () => {
      throw new Error("relation EntregaEvento does not exist");
    };
    const avisos: unknown[][] = [];
    const original = console.warn;
    console.warn = (...a: unknown[]) => void avisos.push(a);
    try {
      const r = await ejecutarAccionCon(f.a, pedido("COMUN", "PREPARACION", null, "CREATED"), "ADMIN", "LISTO", 1);
      assert.deepEqual(r, { ok: true });
    } finally {
      console.warn = original;
    }
    assert.equal(avisos.length, 1);
    assert.deepEqual(f.llamadas.length, 1);
  });
  describe("celular del equipo", () => {
    const sabina = { id: 3, nombre: "Sabina" };
    const NOTA = "Listo para retirar (celular del equipo: Sabina)";

    it("común: LISTO con dispositivo usa la nota del equipo, sin userId, y guarda dispositivoId", async () => {
      const f = accionesFalsas();
      const r = await ejecutarAccionCon(f.a, pedido("COMUN", "PREPARACION", null, "READY"), "EQUIPO", "LISTO", null, sabina);
      assert.deepEqual(r, { ok: true });
      assert.deepEqual(f.quienes, [{ userId: undefined, nota: NOTA }]);
      assert.equal(f.eventos[0].dispositivoId, 3);
      assert.equal(f.eventos[0].userId, null);
      assert.equal(f.eventos[0].nota, NOTA);
    });
    it("escolar: LISTO con dispositivo deja el evento con la nota y el dispositivoId", async () => {
      const f = accionesFalsas();
      const r = await ejecutarAccionCon(f.a, pedido("ESCOLAR_TIENDA", "PARA_IMPRIMIR", "PARA_IMPRIMIR"), "EQUIPO", "LISTO", null, sabina);
      assert.deepEqual(r, { ok: true });
      assert.deepEqual(f.llamadas, ["escolar:LISTO"]);
      assert.equal(f.eventos[0].nota, NOTA);
      assert.equal(f.eventos[0].dispositivoId, 3);
    });
    it("escolar sin dispositivo: la nota sigue nula y dispositivoId nulo", async () => {
      const f = accionesFalsas();
      await ejecutarAccionCon(f.a, pedido("ESCOLAR_CANJE", "EN_LABORATORIO", "EN_IMPRENTA"), "LAB", "LISTO", null);
      assert.equal(f.eventos[0].nota, null);
      assert.equal(f.eventos[0].dispositivoId, null);
    });
  });
});
