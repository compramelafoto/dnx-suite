import { describe, expect, it } from "vitest";
import type { CuentaTrabajo } from "./cassettes";
import { mezclarOpciones, opcionesDeTrabajos, type FilaTrabajo } from "./selector-trabajos";

const cuenta = (esperados: number | null, grabados: number): CuentaTrabajo => ({
  esperados, grabados, grabadosConImagen: grabados, hechos: grabados, listas: grabados, sinTerminar: 0,
});
const fila = (id: string, c: CuentaTrabajo, abierto = true): FilaTrabajo => ({ id, numero: `2026-${id}`, nombre: `Cliente ${id} · Digitalización de VHS`, cuenta: c, abierto });

describe("opcionesDeTrabajos", () => {
  it("con soloPendientes deja los que les falta grabar y saca los completos y los cerrados", () => {
    const r = opcionesDeTrabajos(
      [fila("1", cuenta(2, 0)), fila("2", cuenta(2, 1)), fila("3", cuenta(2, 2)), fila("4", cuenta(2, 0), false)],
      { soloPendientes: true },
    );
    expect(r.map((o) => o.id)).toEqual(["1", "2"]);
  });

  it("con la cantidad desconocida es pendiente mientras no tenga grabaciones", () => {
    const r = opcionesDeTrabajos([fila("1", cuenta(null, 0)), fila("2", cuenta(null, 1))], { soloPendientes: true });
    expect(r.map((o) => o.id)).toEqual(["1"]);
  });

  it("el avance dice cuántos cassettes van", () => {
    const r = opcionesDeTrabajos([fila("1", cuenta(2, 1)), fila("2", cuenta(null, 3)), fila("3", cuenta(null, 0))], { soloPendientes: false });
    expect(r.map((o) => o.avance)).toEqual(["1 de 2 cassettes grabados", "3 cassettes grabados", null]);
  });

  it("sin soloPendientes vuelven también los completos, marcados", () => {
    const r = opcionesDeTrabajos([fila("1", cuenta(2, 2)), fila("2", cuenta(2, 0), false)], { soloPendientes: false });
    expect(r.map((o) => [o.id, o.pendiente])).toEqual([["1", false], ["2", false]]);
  });
});

describe("mezclarOpciones", () => {
  const op = (id: string) => ({ id, numero: id, nombre: id, avance: null, pendiente: true });
  it("el trabajo elegido no se cae del desplegable aunque la búsqueda nueva no lo traiga", () => {
    const r = mezclarOpciones([op("b")], [op("a"), op("y")], "y", null);
    expect(r.map((o) => o.id)).toEqual(["y", "b"]);
  });
  it("la preselección va primera y no se repite", () => {
    const pre = { id: "p", numero: "p", nombre: "p" };
    const r = mezclarOpciones([op("b"), op("p")], [], "p", pre);
    expect(r.map((o) => o.id)).toEqual(["p", "b"]);
  });
  it("sin nada elegido, quedan las nuevas", () => {
    expect(mezclarOpciones([op("b")], [op("a")], null, null).map((o) => o.id)).toEqual(["b"]);
  });
});
