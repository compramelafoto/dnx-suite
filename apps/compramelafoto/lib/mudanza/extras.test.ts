import { test } from "node:test";
import assert from "node:assert/strict";
import { TAREAS_SUGERIDAS, aplicarOperacion, extrasDesdeValor, ordenarTareas, totalGastos } from "./extras";

test("sin nada guardado arranca con las tareas sugeridas", () => {
  const e = extrasDesdeValor(null);
  assert.equal(e.tareas.length, TAREAS_SUGERIDAS.length);
  assert.equal(e.gastos.length, 0);
  assert.deepEqual(extrasDesdeValor('{"tareas":[],"gastos":[]}'), { tareas: [], gastos: [] });
});

test("aplicarOperacion agrega, cambia y borra", () => {
  let e = extrasDesdeValor('{"tareas":[],"gastos":[]}');
  const r1 = aplicarOperacion(e, { op: "guardarTarea", tarea: { id: "t1", texto: " Reservar flete ", fecha: "2026-12-20", hecha: false } });
  assert.ok(!("error" in r1));
  e = r1 as typeof e;
  assert.equal(e.tareas[0].texto, "Reservar flete");
  e = aplicarOperacion(e, { op: "guardarTarea", tarea: { ...e.tareas[0], hecha: true } }) as typeof e;
  assert.equal(e.tareas.length, 1);
  assert.equal(e.tareas[0].hecha, true);
  e = aplicarOperacion(e, { op: "guardarGasto", gasto: { id: "g1", concepto: "Flete", monto: "120.000", fecha: "mal" } }) as typeof e;
  assert.deepEqual(e.gastos, [{ id: "g1", concepto: "Flete", monto: 120000, fecha: null }]);
  assert.equal(totalGastos(e.gastos), 120000);
  assert.ok("error" in aplicarOperacion(e, { op: "guardarGasto", gasto: { id: "g2", concepto: "", monto: 1 } }));
  assert.ok("error" in aplicarOperacion(e, { op: "guardarTarea", tarea: { id: "../x", texto: "a" } }));
  assert.ok("error" in aplicarOperacion(e, { op: "cualquiera" }));
  e = aplicarOperacion(e, { op: "borrarTarea", id: "t1" }) as typeof e;
  assert.equal(e.tareas.length, 0);
});

test("ordenarTareas: pendientes por fecha, sin fecha después, hechas al final", () => {
  const t = (id: string, fecha: string | null, hecha = false) => ({ id, texto: id, fecha, hecha });
  assert.deepEqual(
    ordenarTareas([t("a", null), t("b", "2026-12-20", true), t("c", "2026-12-18"), t("d", "2026-12-15")]).map((x) => x.id),
    ["d", "c", "a", "b"],
  );
});
