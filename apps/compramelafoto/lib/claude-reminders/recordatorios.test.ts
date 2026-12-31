import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { armarCorreo, nombreDePila } from "./correo";
import {
  clasificar,
  cupoRestante,
  describirOmitidos,
  evaluarPedido,
  limpiarMensaje,
  MAX_CARACTERES,
  vencido,
  venceEl,
  type HechosPedido,
} from "./reglas";
import { enmascarar } from "./enmascarar";

const AHORA = new Date("2026-12-15T15:00:00Z");
const HORA = 3_600_000;

function pedido(over: Partial<HechosPedido> = {}): HechosPedido {
  return {
    id: 10,
    albumOwnerId: 5,
    status: "PENDING",
    isTest: false,
    createdAt: new Date(AHORA.getTime() - 3 * 24 * HORA),
    automaticoEnviadoAt: new Date(AHORA.getTime() - 48 * HORA),
    manualEnviado: false,
    bajaPedida: false,
    superado: false,
    cobroEspecial: false,
    ...over,
  };
}

describe("reglas de los recordatorios", () => {
  it("un pedido pendiente propio, con el automático de hace 2 días, es apto", () => {
    assert.deepEqual(evaluarPedido(pedido(), 5, AHORA), { ok: true });
    assert.deepEqual(evaluarPedido(pedido({ status: "FAILED", automaticoEnviadoAt: null }), 5, AHORA), { ok: true });
  });

  it("omite cada caso con su motivo", () => {
    const casos: Array<[Partial<HechosPedido> | undefined, string]> = [
      [undefined, "no_existe"],
      [{ albumOwnerId: 9 }, "ajeno"],
      [{ status: "PAID" }, "pagado"],
      [{ isTest: true }, "prueba"],
      [{ createdAt: new Date(AHORA.getTime() - 31 * 24 * HORA) }, "viejo"],
      [{ superado: true }, "superado"],
      [{ cobroEspecial: true }, "cobro_especial"],
      [{ manualEnviado: true }, "ya_recordado"],
      [{ bajaPedida: true }, "baja"],
      [{ automaticoEnviadoAt: new Date(AHORA.getTime() - 23 * HORA) }, "automatico_reciente"],
    ];
    for (const [over, motivo] of casos) {
      const r = evaluarPedido(over === undefined ? undefined : pedido(over), 5, AHORA);
      assert.deepEqual(r, { ok: false, motivo }, motivo);
    }
  });

  it("clasifica sin repetir y explica los omitidos", () => {
    const hechos = new Map([
      [10, pedido()],
      [11, pedido({ id: 11, status: "PAID" })],
    ]);
    const c = clasificar([10, 10, 11, 12], hechos, 5, AHORA);
    assert.deepEqual(c.aptos, [10]);
    assert.deepEqual(c.omitidos, [
      { id: 11, motivo: "pagado" },
      { id: 12, motivo: "no_existe" },
    ]);
    assert.equal(describirOmitidos(c.omitidos), "pedido #11 (ya está pagado o cancelado), pedido #12 (no existe)");
  });

  it("limpia el texto: sin enlaces, sin etiquetas y con tope", () => {
    assert.equal(
      limpiarMensaje("Hola!  Entrá a https://malo.com/x o www.otro.net y <b>pagá</b> en pagina.com.ar ya\n\n\n\nGracias"),
      "Hola! Entrá a o y pagá en ya\n\nGracias",
    );
    assert.equal(limpiarMensaje("a".repeat(900)).length, MAX_CARACTERES);
  });

  it("vencimiento del borrador y cupo diario", () => {
    const v = venceEl(AHORA);
    assert.equal(v.getTime() - AHORA.getTime(), 7 * 24 * HORA);
    assert.equal(vencido({ status: "PENDING", expiresAt: v }, AHORA), false);
    assert.equal(vencido({ status: "PENDING", expiresAt: AHORA }, AHORA), true);
    assert.equal(vencido({ status: "SENT", expiresAt: AHORA }, AHORA), false);
    assert.equal(cupoRestante(0), 50);
    assert.equal(cupoRestante(48), 2);
    assert.equal(cupoRestante(70), 0);
  });
});

describe("correo del recordatorio", () => {
  it("nombre de pila sólo si parece un nombre", () => {
    assert.equal(nombreDePila("ana maría pérez"), "Ana");
    assert.equal(nombreDePila("Pérez, Ana"), null);
    assert.equal(nombreDePila("ana@gmail.com"), null);
    assert.equal(nombreDePila("123"), null);
    assert.equal(nombreDePila(null), null);
  });

  it("escapa el texto y lleva el botón y la baja", () => {
    const c = armarCorreo({
      nombre: "Ana",
      fotografo: "DNX Estudio",
      album: "Colación <2026>",
      mensaje: "Te guardé tus fotos & te espero.\n\nGracias",
      enlaceCompra: "https://clf.test/a/x/comprar/resumen?orderId=10",
      enlaceBaja: "https://clf.test/recordatorios/baja/abc",
    });
    assert.equal(c.asunto, "DNX Estudio: tu pedido de fotos de «Colación <2026>» quedó sin terminar");
    assert.match(c.texto, /^Hola Ana,\n\nTe guardé tus fotos & te espero\.\n\nGracias\n\nTerminar mi compra: https:\/\/clf\.test/);
    assert.match(c.texto, /No quiero recibir más recordatorios: https:\/\/clf\.test\/recordatorios\/baja\/abc$/);
    assert.match(c.html, /Te guardé tus fotos &amp; te espero\./);
    assert.match(c.html, /Colación &lt;2026&gt;/);
    assert.ok(!c.html.includes("<2026>"));
    assert.match(c.html, /href="https:\/\/clf\.test\/a\/x\/comprar\/resumen\?orderId=10"/);
    assert.match(c.html, />Terminar mi compra</);
    assert.equal(armarCorreo({ ...{ nombre: null, fotografo: "F", album: "A", mensaje: "m", enlaceCompra: "x", enlaceBaja: "y" } }).texto.split("\n")[0], "Hola,");
  });

  it("enmascara el correo en la página de baja", () => {
    assert.equal(enmascarar("ana@gmail.com"), "a***@gmail.com");
    assert.equal(enmascarar("raro"), "***");
  });
});
