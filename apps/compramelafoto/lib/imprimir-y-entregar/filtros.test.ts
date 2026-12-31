import test from "node:test";
import assert from "node:assert/strict";
import { SIN_FILTROS, agruparPorLote, contar, filtrar, filtrosValidos, opciones, type Filtros } from "./filtros";
import type { FilaUnica, Lugar } from "./filas";

const AHORA = new Date("2026-12-30T12:00:00.000Z");
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000).toISOString();
const ESCUELA: Lugar = { clave: "escuela-9", nombre: "Escuela Uno", tipo: "COLEGIO" };
const TORNEO: Lugar = { clave: "album-5", nombre: "Torneo", tipo: "EVENTO" };
const LOTE = { clave: "comun-3", nombre: "Lote 3", laboratorio: null, fase: "", armadoSinMandar: true };

let n = 0;
const fila = (f: Partial<FilaUnica> = {}): FilaUnica => ({
  clave: `f-${++n}`, origen: "COMUN", pedidoId: n, nombre: "Alguien", lugar: TORNEO, album: { id: 5, titulo: "Torneo" }, curso: null,
  detalle: "", paso: "PARA_IMPRIMIR", previo: null, avisado: false, lote: null, motivo: null, aparte: false, esPrueba: false,
  desde: hace(1), buscable: [], ...f,
});
const ver = (filas: FilaUnica[], f: Partial<Filtros> = {}) => filtrar(filas, { ...SIN_FILTROS, ...f }, AHORA);

test("elegir un colegio trae sus packs y las copias sueltas de sus álbumes", () => {
  const pack = fila({ origen: "ESCOLAR", lugar: ESCUELA, curso: "7° A" });
  const suelta = fila({ lugar: ESCUELA });
  assert.deepEqual(ver([pack, suelta, fila()], { lugar: "escuela-9" }).visibles, [pack, suelta]);
});

test("el curso elegido deja afuera a los que no tienen curso", () => {
  const a = fila({ lugar: ESCUELA, curso: "7° A" });
  const sin = fila({ lugar: ESCUELA });
  assert.deepEqual(ver([a, sin], { lugar: "escuela-9", cursos: ["7° A"] }).visibles, [a]);
  assert.equal(ver([a, sin], { lugar: "escuela-9" }).visibles.length, 2);
});

test("filtra por álbum", () => {
  const a = fila({ album: { id: 1, titulo: "Uno" } });
  assert.deepEqual(ver([a, fila()], { albumId: 1 }).visibles, [a]);
});

test("busca sin importar tildes ni mayúsculas, por número, correo o lote", () => {
  const f = fila({ buscable: ["José Pérez", "4321", "jose@example.com", "Lote 3"] });
  for (const busqueda of ["jose PEREZ", "#4321", "jose@example", "lote 3"]) {
    assert.deepEqual(ver([f, fila({ buscable: ["Otra"] })], { busqueda }).visibles, [f], busqueda);
  }
});

test("los de más de 60 días se ocultan y se cuentan; se ven si se pide o al buscar", () => {
  const vieja = fila({ desde: hace(61), buscable: ["Vieja"] });
  const justa = fila({ desde: hace(59) });
  const r = ver([vieja, justa]);
  assert.deepEqual(r.visibles, [justa]);
  assert.equal(r.viejosOcultos, 1);
  assert.equal(ver([vieja, justa], { verViejos: true }).visibles.length, 2);
  assert.deepEqual(ver([vieja, justa], { busqueda: "vieja" }).visibles, [vieja]);
});

test("la antigüedad no cuenta en otro paso ni dentro de un lote", () => {
  const filas = [fila({ desde: hace(90), paso: "LISTOS" }), fila({ desde: hace(90), lote: LOTE }), fila({ desde: hace(90), paso: null, previo: "POR_ELEGIR" })];
  assert.equal(ver(filas).visibles.length, 3);
});

test("las pruebas se ocultan y se cuentan", () => {
  const filas = [fila({ esPrueba: true }), fila()];
  assert.deepEqual([ver(filas).visibles.length, ver(filas).pruebasOcultas], [1, 1]);
  assert.deepEqual([ver(filas, { verPruebas: true }).visibles.length, ver(filas, { verPruebas: true }).pruebasOcultas], [2, 0]);
});

test("los ocultos se cuentan sólo dentro del filtro elegido", () => {
  const filas = [fila({ desde: hace(90) }), fila({ desde: hace(90), lugar: ESCUELA })];
  assert.equal(ver(filas, { lugar: "escuela-9" }).viejosOcultos, 1);
});

test("contar: los que no se pueden imprimir desde acá no suman en para imprimir", () => {
  const c = contar([fila(), fila({ motivo: "Venció" }), fila({ aparte: true }), fila({ paso: "LISTOS" }), fila({ paso: null, previo: "PARA_REVISAR" })]);
  assert.deepEqual(c.pasos, { PARA_IMPRIMIR: 1, EN_LABORATORIO: 0, LISTOS: 1, ENTREGADOS: 0 });
  assert.deepEqual(c.previos, { POR_ELEGIR: 0, PARA_REVISAR: 1, ESPERANDO_CAMBIOS: 0 });
});

test("un filtro guardado que ya no existe vuelve a «Todos»", () => {
  const filas = [fila({ lugar: ESCUELA, curso: "7° A", album: { id: 7, titulo: "Egresados" } }), fila()];
  const base = { ...SIN_FILTROS, busqueda: "x", verViejos: true };
  assert.deepEqual(filtrosValidos({ ...base, lugar: "escuela-1", albumId: 99, cursos: ["7° A"] }, filas), { ...base });
  assert.deepEqual(filtrosValidos({ ...base, lugar: "escuela-9", albumId: 7, cursos: ["7° A", "Borrado"] }, filas), { ...base, lugar: "escuela-9", albumId: 7, cursos: ["7° A"] });
  assert.equal(filtrosValidos({ ...base, lugar: "escuela-9", albumId: 5 }, filas).albumId, null);
});

test("curso y álbum sólo valen con un colegio elegido", () => {
  const filas = [fila({ lugar: TORNEO, curso: "7° A" })];
  assert.deepEqual(filtrosValidos({ ...SIN_FILTROS, lugar: "album-5", albumId: 5, cursos: ["7° A"] }, filas), { ...SIN_FILTROS, lugar: "album-5" });
});

test("las opciones salen ordenadas y sin repetir", () => {
  const otra: Lugar = { clave: "escuela-2", nombre: "Ágora", tipo: "COLEGIO" };
  const filas = [
    fila({ lugar: ESCUELA, curso: "10° A", album: { id: 7, titulo: "Egresados" } }), fila({ lugar: ESCUELA, curso: "2° A", album: { id: 7, titulo: "Egresados" } }),
    fila({ lugar: ESCUELA, album: { id: 8, titulo: "Acto" } }), fila({ lugar: otra, curso: "1° B" }), fila(),
  ];
  const o = opciones(filas, "escuela-9");
  assert.deepEqual(o.colegios, [otra, ESCUELA]);
  assert.deepEqual(o.eventos, [TORNEO]);
  assert.deepEqual(o.albumes, [{ id: 8, titulo: "Acto" }, { id: 7, titulo: "Egresados" }]);
  assert.deepEqual(o.cursos, ["2° A", "10° A"]);
  assert.deepEqual([opciones(filas, null).albumes, opciones(filas, null).cursos], [[], []]);
});

test("agrupar por lote: con un filtro dice cuántos del lote entero se están viendo", () => {
  const enLote = { ...LOTE, armadoSinMandar: false };
  const mia = fila({ lugar: ESCUELA, paso: "EN_LABORATORIO", lote: enLote });
  const lista = fila({ lugar: ESCUELA, paso: "LISTOS", lote: enLote });
  const ajena = fila({ paso: "EN_LABORATORIO", lote: enLote });
  const [g, ...resto] = agruparPorLote("EN_LABORATORIO", [mia, lista], [mia, lista, ajena, fila()]);
  assert.equal(resto.length, 0);
  assert.deepEqual([g!.lote, g!.filas, g!.visibles, g!.total], [enLote, [mia], 2, 3]);
});

test("agrupar por lote: lo que no tiene lote no se pierde", () => {
  const f = fila({ paso: "EN_LABORATORIO" });
  assert.deepEqual(agruparPorLote("EN_LABORATORIO", [f], [f]), [{ lote: null, filas: [f], visibles: 1, total: 1 }]);
});
