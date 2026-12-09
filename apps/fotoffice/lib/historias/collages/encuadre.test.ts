import { describe, expect, it } from "vitest";
import { encuadrar, repartir, type CajaCara, type FotoConCaras, type Recorte } from "./encuadre";

/** Horizontal 3:2 con una cara. */
const horizontal = (caras: CajaCara[]): FotoConCaras => ({ ancho: 3000, alto: 2000, caras });
const vertical = (caras: CajaCara[]): FotoConCaras => ({ ancho: 2000, alto: 3000, caras });

/** La cara (con aire arriba y abajo) entra entera en el recorte. */
function caraEntera(c: CajaCara, r: Recorte) {
  const eps = 1e-9;
  expect(Math.max(0, c.left - c.width * 0.3)).toBeGreaterThanOrEqual(r.left - eps);
  expect(Math.min(1, c.left + c.width * 1.3)).toBeLessThanOrEqual(r.left + r.width + eps);
  expect(Math.max(0, c.top - c.height * 0.85)).toBeGreaterThanOrEqual(r.top - eps);
  expect(Math.min(1, c.top + c.height * 1.5)).toBeLessThanOrEqual(r.top + r.height + eps);
}

/** Qué fracción de la cara queda adentro. */
function adentro(c: CajaCara, r: Recorte) {
  const ix = Math.max(0, Math.min(c.left + c.width, r.left + r.width) - Math.max(c.left, r.left));
  const iy = Math.max(0, Math.min(c.top + c.height, r.top + r.height) - Math.max(c.top, r.top));
  return (ix * iy) / (c.width * c.height);
}

describe("encuadrar", () => {
  it("una horizontal en un hueco vertical: la persona del costado entra entera", () => {
    const cara = { left: 0.75, top: 0.2, width: 0.06, height: 0.09 };
    const e = encuadrar(horizontal([cara]), { ancho: 500, alto: 800, tapadoArriba: 0 })!;
    expect(e).not.toBeNull();
    caraEntera(cara, e.recorte);
    // tiene la forma del hueco
    expect((e.recorte.width * 3000) / (e.recorte.height * 2000)).toBeCloseTo(500 / 800, 2);
  });

  it("una vertical en un hueco ancho: no corta la cabeza (deja aire arriba) y ubica los ojos arriba", () => {
    const cara = { left: 0.45, top: 0.12, width: 0.1, height: 0.07 };
    const e = encuadrar(vertical([cara]), { ancho: 1000, alto: 560, tapadoArriba: 0 })!;
    caraEntera(cara, e.recorte);
    const ojos = (cara.top + cara.height * 0.4 - e.recorte.top) / e.recorte.height;
    expect(ojos).toBeGreaterThan(0.15);
    expect(ojos).toBeLessThan(0.55);
  });

  it("un grupo: si entran todos, entran todos enteros", () => {
    const caras = [0.3, 0.42, 0.54].map((left) => ({ left, top: 0.3, width: 0.06, height: 0.09 }));
    const e = encuadrar(horizontal(caras), { ancho: 700, alto: 700, tapadoArriba: 0 })!;
    for (const c of caras) caraEntera(c, e.recorte);
  });

  it("nunca deja una cara importante por la mitad: o entera o afuera", () => {
    const caras = [
      { left: 0.05, top: 0.3, width: 0.07, height: 0.1 },
      { left: 0.85, top: 0.3, width: 0.07, height: 0.1 },
    ];
    const e = encuadrar(horizontal(caras), { ancho: 400, alto: 900, tapadoArriba: 0 })!;
    expect(e).not.toBeNull();
    for (const c of caras) {
      const f = adentro(c, e.recorte);
      expect(f < 0.02 || f > 0.999).toBe(true);
    }
  });

  it("null si la cara no entra entera de ninguna forma (cara enorme en una franja)", () => {
    const cara = { left: 0.3, top: 0.1, width: 0.4, height: 0.8 };
    expect(encuadrar(horizontal([cara]), { ancho: 1000, alto: 200, tapadoArriba: 0 })).toBeNull();
  });

  it("null sin caras: no se recorta a ciegas", () => {
    expect(encuadrar(horizontal([]), { ancho: 500, alto: 500, tapadoArriba: 0 })).toBeNull();
  });

  it("ignora caritas de fondo diminutas al decidir quién es importante", () => {
    const principal = { left: 0.6, top: 0.25, width: 0.08, height: 0.12 };
    const fondo = { left: 0.05, top: 0.1, width: 0.01, height: 0.015 };
    const e = encuadrar(horizontal([principal, fondo]), { ancho: 500, alto: 800, tapadoArriba: 0 })!;
    caraEntera(principal, e.recorte);
  });

  it("ninguna cara importante en la parte que tapa Instagram arriba", () => {
    const cara = { left: 0.45, top: 0.04, width: 0.08, height: 0.06 };
    const hueco = { ancho: 1000, alto: 667, tapadoArriba: 170 };
    const e = encuadrar(horizontal([cara]), hueco);
    if (e) expect(((cara.top - e.recorte.top) / e.recorte.height) * hueco.alto).toBeGreaterThanOrEqual(170);
  });
});

describe("repartir", () => {
  const retrato = horizontal([{ left: 0.45, top: 0.2, width: 0.1, height: 0.15 }]);
  const lejos = horizontal([{ left: 0.45, top: 0.4, width: 0.025, height: 0.03 }]);
  const sinCaras = horizontal([]);

  it("una foto por hueco, sin repetir, y la protagonista va al hueco grande", () => {
    const huecos = [
      { ancho: 1000, alto: 400, tapadoArriba: 0 },
      { ancho: 1000, alto: 900, tapadoArriba: 0 },
    ];
    const r = repartir([lejos, retrato], huecos)!;
    expect(new Set(r.orden).size).toBe(2);
    expect(r.orden[1]).toBe(1);
    expect(r.recortes).toHaveLength(2);
  });

  it("deja afuera las fotos que no se pueden encuadrar (sin caras)", () => {
    const r = repartir([sinCaras, retrato, lejos], [{ ancho: 800, alto: 800, tapadoArriba: 0 }, { ancho: 800, alto: 800, tapadoArriba: 0 }])!;
    expect(r.orden).not.toContain(0);
  });

  it("null si no alcanzan las fotos encuadrables", () => {
    expect(repartir([sinCaras, retrato], [{ ancho: 800, alto: 800, tapadoArriba: 0 }, { ancho: 800, alto: 800, tapadoArriba: 0 }])).toBeNull();
    expect(repartir([retrato], [{ ancho: 800, alto: 800, tapadoArriba: 0 }, { ancho: 800, alto: 800, tapadoArriba: 0 }])).toBeNull();
  });
});
