import { describe, expect, it } from "vitest";
import { elegirFotos, type Candidata } from "./elegir-fotos";
import { distanciaHash } from "./medir-foto";

// Hash con `n` bits distintos de cero, separado por "familias" para que no se parezcan entre sí.
function hashDeFamilia(familia: number, variacion = 0): bigint {
  // cada familia usa un patrón pseudoaleatorio fijo de 64 bits
  let x = BigInt(familia + 1) * 0x9e3779b97f4a7c15n;
  x = BigInt.asUintN(64, x ^ (x >> 29n)) * 0xbf58476d1ce4e5b9n;
  x = BigInt.asUintN(64, x ^ (x >> 32n));
  for (let i = 0; i < variacion; i++) x ^= 1n << BigInt(i);
  return BigInt.asUintN(64, x);
}

function cand(
  id: string,
  familia: number,
  extra: Partial<Candidata["medida"]> = {},
): Candidata {
  return {
    id,
    medida: { brillo: 120, nitidez: 100, hash: hashDeFamilia(familia), ancho: 1500, alto: 1000, ...extra },
  };
}

describe("elegirFotos", () => {
  it("no devuelve ids usados ni casi iguales", () => {
    const cands = [
      cand("a", 1),
      cand("a2", 1), // idéntica a "a"
      { ...cand("a3", 1), medida: { ...cand("a3", 1).medida, hash: hashDeFamilia(1, 5) } }, // distancia 5
      cand("b", 2),
      cand("c", 3),
      cand("d", 4),
    ];
    const r = elegirFotos(cands, new Set(["c"]), 5);
    expect(r).not.toContain("c");
    const medidas = new Map(cands.map((c) => [c.id, c.medida.hash]));
    for (let i = 0; i < r.length; i++) {
      for (let j = i + 1; j < r.length; j++) {
        expect(distanciaHash(medidas.get(r[i])!, medidas.get(r[j])!)).toBeGreaterThan(6);
      }
    }
    expect(r.filter((id) => ["a", "a2", "a3"].includes(id))).toHaveLength(1);
    expect(r).toHaveLength(3); // una de la familia 1, b y d
  });

  it("descarta oscuras y quemadas", () => {
    const cands = [
      cand("oscura", 1, { brillo: 39 }),
      cand("quemada", 2, { brillo: 226 }),
      cand("ok1", 3),
      cand("ok2", 4),
    ];
    const r = elegirFotos(cands, new Set(), 4);
    expect(r.sort()).toEqual(["ok1", "ok2"]);
  });

  it("no rellena con malas: si sólo quedan 2 buenas y piden 4, devuelve 2", () => {
    const cands = [
      cand("ok1", 1),
      cand("ok2", 2),
      cand("oscura1", 3, { brillo: 10 }),
      cand("oscura2", 4, { brillo: 12 }),
      cand("oscura3", 5, { brillo: 5 }),
    ];
    expect(elegirFotos(cands, new Set(), 4)).toHaveLength(2);
  });

  it("descarta las borrosas (bajo el percentil 25 de la galería completa)", () => {
    const cands = Array.from({ length: 8 }, (_, i) => cand(`f${i}`, i, { nitidez: 10 + i * 10 }));
    // percentil 25 ≈ 30 → f0 (10) y f1 (20) quedan afuera
    const r = elegirFotos(cands, new Set(), 8);
    expect(r).not.toContain("f0");
    expect(r).not.toContain("f1");
    expect(r.length).toBeGreaterThanOrEqual(5);
  });

  it("el percentil se calcula antes de excluir las usadas", () => {
    const cands = Array.from({ length: 8 }, (_, i) => cand(`f${i}`, i, { nitidez: 10 + i * 10 }));
    // si se calculara sin las usadas (las 6 más nítidas) el umbral subiría y f2 caería
    const usadas = new Set(["f4", "f5", "f6", "f7"]);
    const r = elegirFotos(cands, usadas, 4);
    expect(r).toContain("f2");
    expect(r).toContain("f3");
  });

  it("reparte lo elegido a lo largo del orden, no todo del principio", () => {
    const cands = Array.from({ length: 40 }, (_, i) => cand(`f${i}`, i));
    const r = elegirFotos(cands, new Set(), 4);
    expect(r).toHaveLength(4);
    const posiciones = r.map((id) => Number(id.slice(1)));
    expect(Math.min(...posiciones)).toBeLessThan(10);
    expect(Math.max(...posiciones)).toBeGreaterThan(29);
  });

  it("preferir VERTICAL elige las verticales entre las elegibles", () => {
    const cands = [
      ...Array.from({ length: 6 }, (_, i) => cand(`h${i}`, i)),
      ...Array.from({ length: 6 }, (_, i) => cand(`v${i}`, i + 10, { ancho: 1000, alto: 1500 })),
    ];
    const r = elegirFotos(cands, new Set(), 4, { preferir: "VERTICAL" });
    expect(r).toHaveLength(4);
    expect(r.every((id) => id.startsWith("v"))).toBe(true);
  });

  it("preferir VERTICAL completa con horizontales si faltan verticales", () => {
    const cands = [
      cand("v0", 1, { ancho: 1000, alto: 1500 }),
      cand("h0", 2),
      cand("h1", 3),
    ];
    const r = elegirFotos(cands, new Set(), 3, { preferir: "VERTICAL" });
    expect(r).toHaveLength(3);
    expect(r).toContain("v0");
  });

  it("es determinista", () => {
    const cands = Array.from({ length: 30 }, (_, i) => cand(`f${i}`, i, { nitidez: 50 + (i % 7) }));
    expect(elegirFotos(cands, new Set(["f3"]), 5)).toEqual(elegirFotos(cands, new Set(["f3"]), 5));
  });

  it("55 candidatas, la mitad oscuras: 3 tandas de 4 nunca repiten y las últimas pueden venir cortas", () => {
    const cands = Array.from({ length: 55 }, (_, i) =>
      cand(`f${i}`, i, { brillo: i % 2 === 0 ? 20 : 130, nitidez: 40 + (i % 11) * 5 }),
    );
    const usadas = new Set<string>();
    const tandas: string[][] = [];
    for (let t = 0; t < 3; t++) {
      const r = elegirFotos(cands, usadas, 4);
      r.forEach((id) => usadas.add(id));
      tandas.push(r);
    }
    const todas = tandas.flat();
    expect(new Set(todas).size).toBe(todas.length); // sin repetidas
    // ninguna oscura (índice par)
    for (const id of todas) expect(Number(id.slice(1)) % 2).toBe(1);
    expect(tandas[0]).toHaveLength(4);
    for (const t of tandas) expect(t.length).toBeLessThanOrEqual(4);
  });

  it("no elige una casi igual a otra ya usada en una historia anterior", () => {
    const x = cand("x", 1);
    const xParecida = { ...cand("x2", 1), medida: { ...cand("x2", 1).medida, hash: hashDeFamilia(1, 4) } };
    const cands = [x, xParecida, cand("b", 2), cand("c", 3)];
    const primera = elegirFotos([x, cand("b", 2)], new Set(), 1);
    expect(primera).toHaveLength(1);
    const r = elegirFotos(cands, new Set(["x"]), 4);
    expect(r).not.toContain("x");
    expect(r).not.toContain("x2");
    expect(r.sort()).toEqual(["b", "c"]);
  });
});
