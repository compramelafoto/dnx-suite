import { describe, expect, it } from "vitest";
import { armarVersion, generarSemilla, type ItemParaVersion } from "./versiones";

const items5: ItemParaVersion[] = [
  { id: "i1", tipo: "DESARROLLO", opciones: null },
  { id: "i2", tipo: "OPCION_MULTIPLE", opciones: ["a", "b", "c", "d"] },
  { id: "i3", tipo: "VERDADERO_FALSO", opciones: null },
  { id: "i4", tipo: null, opciones: null },
  { id: "i5", tipo: "OPCION_MULTIPLE", opciones: ["x", "y", "z"] },
];

const GOLDEN_B = [
  { id: "i4", ordenOpciones: null },
  { id: "i3", ordenOpciones: null },
  { id: "i5", ordenOpciones: [1, 0, 2] },
  { id: "i2", ordenOpciones: [3, 0, 2, 1] },
  { id: "i1", ordenOpciones: null },
];
const ids = (v: { id: string }[]) => v.map((i) => i.id);

describe("armarVersion", () => {
  it("la A conserva el orden y las opciones sin mezclar", () => {
    const r = armarVersion(items5, "s", "A");
    expect(ids(r)).toEqual(["i1", "i2", "i3", "i4", "i5"]);
    expect(r[1].ordenOpciones).toEqual([0, 1, 2, 3]);
    expect(r[4].ordenOpciones).toEqual([0, 1, 2]);
    expect(r[0].ordenOpciones).toBeNull();
  });

  it("es determinista para la misma semilla y letra", () => {
    for (const l of ["A", "B", "C", "D"] as const) {
      expect(armarVersion(items5, "semilla", l)).toEqual(armarVersion(items5, "semilla", l));
    }
  });

  it("con 5 ítems, A, B, C y D tienen órdenes distintos entre sí", () => {
    for (const s of ["s", "otra", "abc123", "zzz"]) {
      const ordenes = (["A", "B", "C", "D"] as const).map((l) => ids(armarVersion(items5, s, l)).join(","));
      expect(new Set(ordenes).size).toBe(4);
    }
  });

  it("las opciones de una opción múltiple son una permutación; V/F lleva null", () => {
    const r = armarVersion(items5, "s", "B");
    expect([...(r.find((i) => i.id === "i2")!.ordenOpciones!)].sort()).toEqual([0, 1, 2, 3]);
    expect([...(r.find((i) => i.id === "i5")!.ordenOpciones!)].sort()).toEqual([0, 1, 2]);
    expect(r.find((i) => i.id === "i3")!.ordenOpciones).toBeNull();
    expect(r.find((i) => i.id === "i1")!.ordenOpciones).toBeNull();
    expect(r.find((i) => i.id === "i4")!.ordenOpciones).toBeNull();
  });

  it("con 1 solo ítem no se cuelga", () => {
    const r = armarVersion([{ id: "u", tipo: "DESARROLLO", opciones: null }], "s", "D");
    expect(ids(r)).toEqual(["u"]);
  });

  it("con 2 ítems termina aunque C y D repitan", () => {
    const dos = items5.slice(0, 2);
    expect(ids(armarVersion(dos, "s", "D")).sort()).toEqual(["i1", "i2"]);
  });

  it("lista vacía devuelve vacío", () => {
    expect(armarVersion([], "s", "C")).toEqual([]);
  });
});

describe("reproducibilidad", () => {
  it("con ids distintos y mismo orden de tipos y opciones da el mismo resultado", () => {
    const otros = items5.map((i) => ({ ...i, id: `copia-${i.id}` }));
    for (const l of ["A", "B", "C", "D"] as const) {
      const a = armarVersion(items5, "s", l);
      const b = armarVersion(otros, "s", l);
      expect(b.map((i) => i.ordenOpciones)).toEqual(a.map((i) => i.ordenOpciones));
      expect(b.map((i) => i.id.replace("copia-", ""))).toEqual(a.map((i) => i.id));
    }
  });

  it("golden: valores fijos para semilla s, letra B", () => {
    expect(armarVersion(items5, "s", "B")).toEqual(GOLDEN_B);
  });
});

describe("generarSemilla", () => {
  it("tiene 16 caracteres [a-z0-9] y dos llamadas difieren", () => {
    const a = generarSemilla();
    const b = generarSemilla();
    expect(a).toMatch(/^[a-z0-9]{16}$/);
    expect(a).not.toBe(b);
  });
});
