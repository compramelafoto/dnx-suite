import { describe, expect, it } from "vitest";
import { confirmacionFalta, leerBotonFalta, puedeCambiarFaltante, responderFalta, TEXTOS_FALTA } from "./telegram";

const F = "cmjfaltante000000000000001";
const a = { id: "cmjproducto00000000000000a", name: "Sobre 19x24" };
const b = { id: "cmjproducto00000000000000b", name: "Sobre 13x18" };
const datos = (botones: { text: string; callback_data?: string }[][]) => botones.flat().map((x) => [x.text, "callback_data" in x ? x.callback_data : null]);

describe("responderFalta", () => {
  it("sin texto pide qué falta y no trae botones", () => {
    expect(responderFalta("", [])).toEqual({ texto: "Escribí qué falta, por ejemplo: /falta sobres 19x24", botones: [] });
    expect(responderFalta("   ", [a], F).texto).toBe(TEXTOS_FALTA.sinTexto);
  });

  it("con dos parecidos: un botón por producto, «Ninguno» y los tres motivos", () => {
    const r = responderFalta("sobre", [a, b], F);
    expect(r.texto).toBe("Anotado: sobre · Queda poco\n¿Es alguno de estos? Si se terminó o un cliente lo pidió y no había, tocá abajo.");
    expect(datos(r.botones)).toEqual([
      ["Sobre 19x24", `st:fp:${F}:${a.id}`],
      ["Sobre 13x18", `st:fp:${F}:${b.id}`],
      ["Ninguno, anotar así", `st:fn:${F}`],
      ["Queda poco", `st:fm:${F}:P`],
      ["Se terminó", `st:fm:${F}:A`],
      ["Un cliente lo pidió y no había", `st:fm:${F}:C`],
    ]);
    for (const fila of r.botones) for (const x of fila) expect(Buffer.byteLength("callback_data" in x ? x.callback_data : "")).toBeLessThanOrEqual(64);
  });

  it("con texto y sin id de la anotación lanza: nunca arma «st:fm::P»", () => {
    expect(() => responderFalta("sobre", [a], "")).toThrow();
    expect(() => (responderFalta as (x: string, c: unknown[]) => unknown)("sobre", [])).toThrow();
  });

  it("con un solo parecido queda unido a ese producto: sólo los motivos", () => {
    const r = responderFalta("sobres 19", [a], F);
    expect(r.texto).toBe("Anotado: Sobre 19x24 · Queda poco\nSi se terminó o un cliente lo pidió y no había, tocá abajo.");
    expect(r.botones).toHaveLength(3);
  });

  it("sin parecidos queda con el texto y lo dice", () => {
    const r = responderFalta("  cuadro   VGO 30x40 ", [], F);
    expect(r.texto).toBe("Anotado: cuadro VGO 30x40 · Queda poco (no está cargado como producto)\nSi se terminó o un cliente lo pidió y no había, tocá abajo.");
    expect(r.botones).toHaveLength(3);
  });
});

describe("leerBotonFalta", () => {
  it("lee los tres botones", () => {
    expect(leerBotonFalta(`st:fm:${F}:A`)).toEqual({ accion: "MOTIVO", faltanteId: F, motivo: "AGOTADO", ultimo: false });
    expect(leerBotonFalta(`st:fm:${F}:P`)).toEqual({ accion: "MOTIVO", faltanteId: F, motivo: "POCO", ultimo: false });
    expect(leerBotonFalta(`st:fm:${F}:C`)).toEqual({ accion: "MOTIVO", faltanteId: F, motivo: "PEDIDO_SIN_STOCK", ultimo: false });
    expect(leerBotonFalta(`st:fp:${F}:${a.id}`)).toEqual({ accion: "PRODUCTO", faltanteId: F, productId: a.id, ultimo: false });
    expect(leerBotonFalta(`st:fn:${F}`)).toEqual({ accion: "NINGUNO", faltanteId: F, ultimo: false });
  });

  it("la marca «:1» dice que la otra elección ya se hizo", () => {
    expect(leerBotonFalta(`st:fm:${F}:A:1`)).toEqual({ accion: "MOTIVO", faltanteId: F, motivo: "AGOTADO", ultimo: true });
    expect(leerBotonFalta(`st:fp:${F}:${a.id}:1`)).toEqual({ accion: "PRODUCTO", faltanteId: F, productId: a.id, ultimo: true });
    expect(leerBotonFalta(`st:fn:${F}:1`)).toEqual({ accion: "NINGUNO", faltanteId: F, ultimo: true });
    expect(Buffer.byteLength(`st:fp:${F}:${a.id}:1`)).toBeLessThanOrEqual(64);
  });

  it("lo que no es de /falta: null", () => {
    for (const d of [`st:fm:${F}:X`, `st:fm:${F}`, `st:fp:${F}`, `st:fn:${F}:x`, `st:xx:${F}`, `co:fm:${F}:A`, "st:fm::A", `st:fm:${F}:A:extra`, `st:fm:${F}:A:1:1`, `st:fn:${F}:2`]) {
      expect(leerBotonFalta(d)).toBeNull();
    }
  });
});

describe("confirmación y permisos", () => {
  it("confirma con el nombre y el motivo", () => {
    expect(confirmacionFalta("Sobres 19x24", "AGOTADO")).toBe("Anotado: Sobres 19x24 · Se terminó");
  });

  it("Daniel puede siempre; una persona, sólo lo que anotó ella", () => {
    expect(puedeCambiarFaltante(7, { esDaniel: true, userId: null })).toBe(true);
    expect(puedeCambiarFaltante(null, { esDaniel: true, userId: null })).toBe(true);
    expect(puedeCambiarFaltante(7, { esDaniel: false, userId: 7 })).toBe(true);
    expect(puedeCambiarFaltante(7, { esDaniel: false, userId: 8 })).toBe(false);
    expect(puedeCambiarFaltante(null, { esDaniel: false, userId: 8 })).toBe(false);
  });
});
