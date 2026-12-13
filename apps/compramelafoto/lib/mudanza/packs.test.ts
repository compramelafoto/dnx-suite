import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MUDANZA_CONFIG_DEFAULT as CFG,
  ambientesConPacksBorrados,
  calcularResumen,
  claveDePack,
  configDesdeValor,
  filtrarPacks,
  ordenarPacks,
  packDesdeFila,
  parseCodigoPack,
  proximoNumero,
  validarConfig,
  validarCuerpo,
  type MudanzaPack,
} from "./packs";

function pack(codigo: string, extra: Partial<MudanzaPack> = {}): MudanzaPack {
  const c = parseCodigoPack(codigo)!;
  return { ...c, descripcion: "", fotos: [], uso: null, destino: null, creadoEn: "", actualizadoEn: "", ...extra };
}

test("parseCodigoPack acepta minúsculas, espacios, ceros y dos letras", () => {
  assert.deepEqual(parseCodigoPack("b3"), { letra: "B", numero: 3, codigo: "B3" });
  assert.deepEqual(parseCodigoPack(" B 03 "), { letra: "B", numero: 3, codigo: "B3" });
  assert.deepEqual(parseCodigoPack("de-12"), { letra: "DE", numero: 12, codigo: "DE12" });
});

test("parseCodigoPack con ambientes exige que la letra exista", () => {
  assert.equal(parseCodigoPack("Z3", CFG.ambientes), null);
  assert.ok(parseCodigoPack("Z3"));
  assert.equal(parseCodigoPack("B0"), null);
  assert.equal(parseCodigoPack("toallas"), null);
});

test("proximoNumero sigue al mayor del ambiente aunque haya huecos", () => {
  const packs = [pack("B1"), pack("B4"), pack("C9")];
  assert.equal(proximoNumero(packs, "B"), 5);
  assert.equal(proximoNumero(packs, "P"), 1);
});

test("ordenarPacks respeta el orden de los ambientes y el número", () => {
  const r = ordenarPacks([pack("B10"), pack("ZZ1"), pack("H1"), pack("B2")], CFG.ambientes).map((p) => p.codigo);
  assert.deepEqual(r, ["H1", "B2", "B10", "ZZ1"]);
});

test("filtrarPacks: por código y por palabras sin acentos, incluido el destino", () => {
  const packs = [
    pack("B1", { descripcion: "Toallas y secador" }),
    pack("C1", { descripcion: "Ollas y sartén", destino: "deposito" }),
  ];
  assert.deepEqual(filtrarPacks(packs, "b1", CFG).map((p) => p.codigo), ["B1"]);
  assert.deepEqual(filtrarPacks(packs, "sarten", CFG).map((p) => p.codigo), ["C1"]);
  assert.deepEqual(filtrarPacks(packs, "deposito", CFG).map((p) => p.codigo), ["C1"]);
  assert.deepEqual(filtrarPacks(packs, "baño toallas", CFG).map((p) => p.codigo), ["B1"]);
});

test("packDesdeFila lee uso y destino, y tolera los PACKs viejos sin esos datos", () => {
  const viejo = packDesdeFila(claveDePack("M2"), JSON.stringify({ descripcion: "Platos", fotos: ["https://x/1.jpg", 3] }));
  assert.equal(viejo?.codigo, "M2");
  assert.deepEqual(viejo?.fotos, ["https://x/1.jpg"]);
  assert.equal(viejo?.uso, null);
  const nuevo = packDesdeFila(claveDePack("M3"), JSON.stringify({ descripcion: "x", uso: "NUNCA", destino: "deposito" }));
  assert.equal(nuevo?.uso, "NUNCA");
  assert.equal(nuevo?.destino, "deposito");
  assert.equal(packDesdeFila(claveDePack("M2"), "{roto"), null);
});

test("validarCuerpo pide foto o descripción y descarta destinos que no existen", () => {
  assert.ok("error" in validarCuerpo({ descripcion: "  ", fotos: [] }, CFG));
  assert.deepEqual(
    validarCuerpo({ descripcion: " Libros ", fotos: ["http://x", "https://y"], uso: "A_VECES", destino: "inventado" }, CFG),
    { descripcion: "Libros", fotos: ["https://y"], uso: "A_VECES", destino: null },
  );
});

test("validarConfig: letras de una o dos, sin repetir, y destinos con id", () => {
  const ok = validarConfig({
    ambientes: [{ letra: "b", nombre: "Baño" }, { letra: "de", nombre: "Depósito" }],
    destinos: [{ nombre: "Baulera de arriba" }, { id: "rapido", nombre: "Acceso rápido" }],
  });
  assert.ok(!("error" in ok));
  if (!("error" in ok)) {
    assert.deepEqual(ok.ambientes.map((a) => a.letra), ["B", "DE"]);
    assert.equal(ok.destinos[0].id, "baulera-de-arriba");
  }
  assert.ok("error" in validarConfig({ ambientes: [{ letra: "B", nombre: "a" }, { letra: "b", nombre: "c" }], destinos: [] }));
  assert.ok("error" in validarConfig({ ambientes: [{ letra: "ABC", nombre: "x" }], destinos: [] }));
  assert.deepEqual(configDesdeValor("{roto"), CFG);
});

test("ambientesConPacksBorrados avisa si se borra un ambiente con PACKs", () => {
  const nueva = { ...CFG, ambientes: CFG.ambientes.filter((a) => a.letra !== "B") };
  assert.deepEqual(ambientesConPacksBorrados(nueva, [pack("B1"), pack("C1")]), ["B"]);
  assert.deepEqual(ambientesConPacksBorrados(nueva, [pack("C1")]), []);
});

test("calcularResumen cuenta por uso y destino y marca lo que conviene archivar", () => {
  const r = calcularResumen(
    [
      pack("B1", { uso: "SIEMPRE", destino: "rapido", fotos: ["https://a"] }),
      pack("C1", { uso: "NUNCA", destino: "guardado" }),
      pack("C2", { uso: "NUNCA", destino: "deposito" }),
      pack("M1"),
    ],
    CFG,
  );
  assert.equal(r.total, 4);
  assert.equal(r.conFoto, 1);
  assert.equal(r.porUso.find((u) => u.id === "NUNCA")?.cantidad, 2);
  assert.equal(r.porDestino.find((d) => d.id === null)?.cantidad, 1);
  assert.equal(r.cruce.find((c) => c.uso === "NUNCA")?.celdas.deposito, 1);
  assert.deepEqual(r.paraArchivar, ["C1"]);
  assert.deepEqual(r.sinUso, ["M1"]);
});
