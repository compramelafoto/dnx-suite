import { describe, expect, it } from "vitest";
import { avisoPersona, botonesAjena, botonesPropia, lista, leerBotonVigia, tarjetaAjena, tarjetaPropia, type DatosTarjeta } from "./tarjetas";

const AHORA = new Date("2026-12-28T18:00:00.000Z"); // 15:00 en Argentina
const datos = (p: Partial<DatosTarjeta> = {}): DatosTarjeta => ({
  nombre: "Mariana <b>López</b>", desde: new Date(AHORA.getTime() - 70 * 60_000), cierre: new Date("2026-12-29T14:20:00.000Z"), ahora: AHORA,
  resumen: "Pregunta por un XV & una boda", propuesta: "Hola <Mariana>", tipo: "ESPERA", ...p,
});
const textos = (t: { inline_keyboard: { text: string }[][] }) => t.inline_keyboard.flat().map((b) => b.text);

describe("tarjetas", () => {
  it("la propia muestra quién, cuánto espera, qué quiere, cuándo cierra y la propuesta, todo escapado", () => {
    const t = tarjetaPropia(datos());
    expect(t).toContain("Mariana &lt;b&gt;López&lt;/b&gt;");
    expect(t).toContain("espera hace 1 h 10 min");
    expect(t).toContain("XV &amp; una boda");
    expect(t).toContain("mañana a las 11:20");
    expect(t).toContain("Hola &lt;Mariana&gt;");
  });
  it("sin propuesta el aviso sale igual", () => {
    expect(tarjetaPropia(datos({ propuesta: null, resumen: null }))).toContain("espera hace 1 h 10 min");
  });
  it("cuando falta un dato no ofrece Enviar y lo dice", () => {
    expect(textos(botonesPropia({ propuestaId: "p1", chatId: "c1", faltanDatos: false, url: "https://x" }))).toEqual(["Enviar", "Corregir", "No hace falta", "Pasar a…", "Abrir en FOTOFFICE"]);
    expect(textos(botonesPropia({ propuestaId: "p1", chatId: "c1", faltanDatos: true, url: "https://x" }))).not.toContain("Enviar");
    expect(textos(botonesPropia({ propuestaId: null, chatId: "c1", faltanDatos: false, url: "https://x" }))).toEqual(["Pasar a…", "Abrir en FOTOFFICE"]);
    expect(tarjetaPropia(datos({ propuesta: "Sale [precio]" }))).toContain("entre corchetes");
  });
  it("la de un chat ajeno dice de quién es y nunca ofrece Enviar", () => {
    expect(tarjetaAjena({ ...datos({ tipo: "CIERRE" }), responsable: "Sabi", motivo: "CIERRE" })).toContain("Sabi");
    expect(textos(botonesAjena("c1", "https://x"))).toEqual(["Pasármelo", "Abrir en FOTOFFICE"]);
  });
  it("a la persona del equipo le llega la respuesta para copiar", () => {
    expect(avisoPersona(datos())).toContain("<code>Hola &lt;Mariana&gt;</code>");
  });
  it("la lista entra en un mensaje de Telegram aunque sean muchos", () => {
    const muchos = Array.from({ length: 80 }, (_, i) => ({ nombre: `Cliente ${i} ${"x".repeat(60)}`, desde: AHORA, detalle: null, url: `https://foto.test/bandeja/${"c".repeat(25)}` }));
    const t = lista(muchos, AHORA);
    expect(t.length).toBeLessThanOrEqual(4096);
    expect(t).toMatch(/y \d+ más/);
  });
});

describe("botones", () => {
  it("entran en los 64 bytes de Telegram y se leen de vuelta", () => {
    const id = "c".repeat(25);
    for (const b of botonesPropia({ propuestaId: id, chatId: id, faltanDatos: false, url: "https://x" }).inline_keyboard.flat()) {
      if ("callback_data" in b) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
    }
    expect(leerBotonVigia(`vg:e:${id}`)).toEqual({ accion: "e", id });
    expect(leerBotonVigia(`vg:p:${id}`)).toEqual({ accion: "p", id });
  });
  it("cualquier otra cosa no es del vigía", () => {
    for (const x of ["bj:dv:c1", "vg:x:c1", "vg:e:", "vg:e:c1;drop", `vg:e:${"c".repeat(70)}`]) expect(leerBotonVigia(x)).toBeNull();
  });
});
