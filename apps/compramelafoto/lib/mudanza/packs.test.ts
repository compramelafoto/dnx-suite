import { test } from "node:test";
import assert from "node:assert/strict";
import {
  claveDePack,
  filtrarPacks,
  ordenarPacks,
  packDesdeFila,
  parseCodigoPack,
  proximoNumero,
  validarCuerpo,
  type MudanzaPack,
} from "./packs";

function pack(codigo: string, descripcion = ""): MudanzaPack {
  const c = parseCodigoPack(codigo)!;
  return { ...c, descripcion, fotos: [], creadoEn: "", actualizadoEn: "" };
}

test("parseCodigoPack acepta minúsculas, espacios y ceros", () => {
  assert.deepEqual(parseCodigoPack("b3"), { letra: "B", numero: 3, codigo: "B3" });
  assert.deepEqual(parseCodigoPack(" B 03 "), { letra: "B", numero: 3, codigo: "B3" });
  assert.deepEqual(parseCodigoPack("c-12"), { letra: "C", numero: 12, codigo: "C12" });
});

test("parseCodigoPack rechaza ambientes inexistentes y el cero", () => {
  assert.equal(parseCodigoPack("Z3"), null);
  assert.equal(parseCodigoPack("B0"), null);
  assert.equal(parseCodigoPack("B"), null);
  assert.equal(parseCodigoPack("toallas"), null);
});

test("proximoNumero sigue al mayor del ambiente aunque haya huecos", () => {
  const packs = [pack("B1"), pack("B4"), pack("C9")];
  assert.equal(proximoNumero(packs, "B"), 5);
  assert.equal(proximoNumero(packs, "P"), 1);
});

test("ordenarPacks ordena por ambiente y número (B2 antes que B10)", () => {
  const r = ordenarPacks([pack("B10"), pack("H1"), pack("B2")]).map((p) => p.codigo);
  assert.deepEqual(r, ["H1", "B2", "B10"]);
});

test("filtrarPacks: por código, por letra y por palabras sin acentos", () => {
  const packs = [pack("B1", "Toallas y secador"), pack("B2", "Remedios"), pack("C1", "Ollas y sartén")];
  assert.deepEqual(filtrarPacks(packs, "b2").map((p) => p.codigo), ["B2"]);
  assert.deepEqual(filtrarPacks(packs, "b").map((p) => p.codigo), ["B1", "B2"]);
  assert.deepEqual(filtrarPacks(packs, "sarten").map((p) => p.codigo), ["C1"]);
  assert.deepEqual(filtrarPacks(packs, "baño toallas").map((p) => p.codigo), ["B1"]);
});

test("packDesdeFila lee el JSON y toma el código de la clave", () => {
  const p = packDesdeFila(claveDePack("M2"), JSON.stringify({ descripcion: "Platos", fotos: ["https://x/1.jpg", 3] }));
  assert.equal(p?.codigo, "M2");
  assert.deepEqual(p?.fotos, ["https://x/1.jpg"]);
  assert.equal(packDesdeFila(claveDePack("M2"), "{roto"), null);
  assert.equal(packDesdeFila("otra_clave", "{}"), null);
});

test("validarCuerpo pide foto o descripción y descarta URLs que no son https", () => {
  assert.ok("error" in validarCuerpo({ descripcion: "  ", fotos: [] }));
  assert.deepEqual(validarCuerpo({ descripcion: " Libros ", fotos: ["http://x", "https://y"] }), {
    descripcion: "Libros",
    fotos: ["https://y"],
  });
});
