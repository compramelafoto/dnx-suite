import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { crearCodigo, verificarCodigo, VIGENCIA_CODIGO_MS } from "./confirmacion";

const NOW = new Date("2026-12-22T15:00:00Z");
const enMinutos = (n: number) => new Date(NOW.getTime() + n * 60_000);
const PEDIDO = {
  herramienta: "bloquear_usuario",
  userId: 1,
  tokenId: "tok-1",
  datos: { usuario: 7, motivo: "Fraude" },
  antes: { isBlocked: false, blockedAt: null as Date | null },
};
const venceEn = NOW.getTime() + VIGENCIA_CODIGO_MS;
const codigo = crearCodigo({ ...PEDIDO, etapa: 1, venceEn });
const DISTINTO = { ok: false, motivo: "distinto" };

describe("código de confirmación", () => {
  it("lleva el vencimiento, la etapa y 12 letras o cifras", () => {
    assert.match(codigo, /^[0-9a-z]+\.1\.[0-9a-f]{12}$/);
    assert.equal(codigo.split(".")[0], venceEn.toString(36));
  });

  it("vale a los 9 minutos y vence a los 11", () => {
    assert.deepEqual(verificarCodigo(codigo, PEDIDO, enMinutos(9)), { ok: true, etapa: 1 });
    assert.deepEqual(verificarCodigo(codigo, PEDIDO, enMinutos(11)), { ok: false, motivo: "vencido" });
  });

  it("devuelve la etapa con la que se creó", () => {
    const segundo = crearCodigo({ ...PEDIDO, etapa: 2, venceEn });
    assert.deepEqual(verificarCodigo(segundo, PEDIDO, NOW), { ok: true, etapa: 2 });
  });

  it("no depende del orden de los datos", () => {
    const datos = { motivo: "Fraude", usuario: 7 };
    assert.deepEqual(verificarCodigo(codigo, { ...PEDIDO, datos }, NOW), { ok: true, etapa: 1 });
  });

  it("si cambia cualquier cosa, no vale", () => {
    const cambios = {
      herramienta: { herramienta: "desbloquear_usuario" },
      usuario: { userId: 2 },
      conexión: { tokenId: "tok-2" },
      datos: { datos: { usuario: 8, motivo: "Fraude" } },
      motivo: { datos: { usuario: 7, motivo: "Otro" } },
      antes: { antes: { isBlocked: true, blockedAt: null } },
      "una fecha de antes": { antes: { isBlocked: false, blockedAt: NOW } },
    };
    for (const [nombre, cambio] of Object.entries(cambios)) {
      assert.deepEqual(verificarCodigo(codigo, { ...PEDIDO, ...cambio }, NOW), DISTINTO, nombre);
    }
  });

  it("dos fechas distintas dan códigos distintos", () => {
    const con = (d: Date) => crearCodigo({ ...PEDIDO, antes: { expiresAt: d }, etapa: 1, venceEn });
    assert.notEqual(con(enMinutos(0)), con(enMinutos(1)));
  });

  it("cambiar a mano la etapa o el vencimiento no sirve", () => {
    const [vence, , hash] = codigo.split(".");
    const masTarde = enMinutos(600).getTime().toString(36);
    for (const c of [`${vence}.2.${hash}`, `${masTarde}.1.${hash}`, `0${codigo}`]) {
      assert.deepEqual(verificarCodigo(c, PEDIDO, NOW), DISTINTO, c);
    }
  });

  it("la basura no vale", () => {
    for (const c of ["", "abc", "..", "a.1.", `${codigo}0`, codigo.toUpperCase(), `${"z".repeat(300)}.1.000000000000`]) {
      assert.deepEqual(verificarCodigo(c, PEDIDO, NOW), DISTINTO, c);
    }
  });
});
