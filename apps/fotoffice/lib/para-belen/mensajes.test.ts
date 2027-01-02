import { describe, expect, it } from "vitest";
import { MENSAJES, anotarVisto, elegirMensaje, horaArgentina, quienVe } from "./mensajes";
import { MENSAJES_PICANTES } from "./picantes";

const TODOS = [...MENSAJES, ...MENSAJES_PICANTES];

describe("mensajes para Belén", () => {
  it("son exactamente 100 y todos distintos", () => {
    expect(MENSAJES).toHaveLength(100);
    expect(new Set(MENSAJES.map((x) => x.texto)).size).toBe(100);
  });

  it("los subidos de tono son otros 100, distintos y todos tapados", () => {
    expect(MENSAJES_PICANTES).toHaveLength(100);
    expect(new Set(TODOS.map((x) => x.texto)).size).toBe(200);
    expect(MENSAJES_PICANTES.every((x) => x.picante)).toBe(true);
    expect(MENSAJES.some((x) => x.picante)).toBe(false);
  });

  it("los subidos de tono hablan de su leona", () => {
    expect(MENSAJES_PICANTES.filter((x) => /le[oó]n/i.test(x.texto)).length).toBeGreaterThanOrEqual(50);
  });

  it("mezclados, no repite ninguno de los 200 hasta verlos todos", () => {
    let vistos: number[] = [];
    const salieron = new Set<number>();
    for (let k = 0; k < 200; k++) {
      const i = elegirMensaje(vistos, 9, () => 0.37, TODOS);
      expect(salieron.has(i)).toBe(false);
      salieron.add(i);
      vistos = anotarVisto(vistos, i, TODOS.length);
    }
    expect(salieron.size).toBe(200);
    expect(vistos).toHaveLength(1);
  });

  it("a la noche tampoco sale un «buen día» subido de tono", () => {
    for (let k = 0; k < 400; k++) {
      const i = elegirMensaje([], 22, () => k / 400, TODOS);
      expect(TODOS[i].soloManana).toBeUndefined();
    }
  });

  it("hay varios «¿querés que te pague?»", () => {
    expect(MENSAJES.filter((x) => x.texto.toLowerCase().includes("querés que te pague")).length).toBeGreaterThanOrEqual(8);
  });

  it("a la noche nunca sale un «buen día»", () => {
    for (let k = 0; k < 200; k++) {
      const i = elegirMensaje([], 22, () => k / 200);
      expect(MENSAJES[i].soloManana).toBeUndefined();
    }
  });

  it("no repite hasta ver todos, y después vuelve a empezar", () => {
    let vistos: number[] = [];
    const salieron = new Set<number>();
    for (let k = 0; k < 100; k++) {
      const i = elegirMensaje(vistos, 9, () => 0.5);
      expect(salieron.has(i)).toBe(false);
      salieron.add(i);
      vistos = anotarVisto(vistos, i);
    }
    expect(salieron.size).toBe(100);
    expect(vistos).toHaveLength(1);
  });

  it("solo Belén lo ve siempre; Daniel para probar; el resto nada", () => {
    expect(quienVe(" BelenFister@gmail.com ")).toBe("belen");
    expect(quienVe("dnxfotografia@gmail.com")).toBe("prueba");
    expect(quienVe("Cuart.Daniel@gmail.com")).toBe("prueba");
    expect(quienVe("otra@gmail.com")).toBeNull();
    expect(quienVe(null)).toBeNull();
  });

  it("la hora es la de Argentina", () => {
    expect(horaArgentina(new Date("2026-12-18T12:00:00Z"))).toBe(9);
  });
});
