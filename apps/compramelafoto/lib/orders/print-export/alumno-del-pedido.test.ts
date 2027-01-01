import { test } from "node:test";
import assert from "node:assert/strict";
import { alumnoDesdePreCompra, alumnoDesdeRefs, cursoCorto, idDePreCompra, rotuloDeAlumno } from "./alumno-del-pedido";
import { acabadoParaExportar, productosDelAlbum } from "./export-product-name";
import { carpetaDePedido } from "./rutas-cortas";
import { buildCustomerWhatsappUrl, whatsappPhone } from "@/components/fotografo/orders/photographer-order-contact";

test("pack externo: alumno y curso, no el adulto", () => {
  const a = alumnoDesdeRefs({
    kind: "EXTERNAL_PREVENTA_PACK",
    parentName: "Gnagnarello Griselda",
    studentName: "Lozano Esmeralda",
    courseName: "7° Grado B",
  });
  assert.deepEqual(a, { alumno: "Lozano Esmeralda", curso: "7° Grado B" });
  assert.equal(rotuloDeAlumno(a!), "7B Lozano Esmeralda");
  assert.equal(carpetaDePedido("5064", rotuloDeAlumno(a!), 32), "5064 7B Lozano Esmeralda");
});

test("otros refs no son alumno", () => {
  assert.equal(alumnoDesdeRefs({ kind: "MP" }), null);
  assert.equal(alumnoDesdeRefs(null), null);
  assert.equal(alumnoDesdeRefs({ kind: "EXTERNAL_PREVENTA_PACK", studentName: " " }), null);
});

test("pack comprado en la tienda: el alumno sale de la pre-compra", () => {
  const a = alumnoDesdePreCompra({
    studentFirstName: " Juana ",
    studentLastName: "Ejemplo",
    schoolCourse: { name: "7°", division: "B" },
  });
  assert.deepEqual(a, { alumno: "Juana Ejemplo", curso: "7° B" });
  assert.equal(carpetaDePedido("12345", rotuloDeAlumno(a!), 32), "12345 7 B Juana Ejemplo");
  assert.equal(alumnoDesdePreCompra({ studentFirstName: " ", studentLastName: null }), null);
  assert.equal(alumnoDesdePreCompra(null), null);
  assert.equal(idDePreCompra("41"), 41);
  assert.equal(idDePreCompra("mp-1"), null);
  assert.equal(idDePreCompra(null), null);
});

test("WhatsApp al comprador: con código de país", () => {
  for (const n of ["2615550101", "02615550101", "0261 15 555-0101", "92615550101", "542615550101", "+54 9 261 555-0101"]) {
    assert.match(whatsappPhone(n), /^549261\d{7}$/, n);
  }
  assert.equal(whatsappPhone("011 15 2345-6789"), "5491123456789");
  assert.equal(whatsappPhone("5492615550101"), "5492615550101");
  assert.equal(whatsappPhone("+59899123456"), "59899123456");
  assert.equal(whatsappPhone("+1 305 555 0123"), "13055550123");
  assert.match(buildCustomerWhatsappUrl("2615550101", "Ana", null) ?? "", /phone=5492615550101&/);
});

test("curso corto", () => {
  assert.equal(cursoCorto("7° Grado A"), "7A");
  assert.equal(cursoCorto("Sala 3A"), "Sala 3A");
});

const filas = [
  { name: "Copia individual", size: "15x21 cm", acabado: "Mate", albumId: null },
  { name: "Foto individual", size: "15x21 cm", acabado: "Mate", albumId: 1200 },
  { name: "Foto impresa", size: "15x21 cm", acabado: null, albumId: 1106 },
  { name: "Librito escolar", size: "Librito", acabado: null, albumId: 1106 },
];

test("álbum con productos propios: sólo los suyos", () => {
  assert.deepEqual(productosDelAlbum(filas, 1106).map((p) => p.name), ["Foto impresa", "Librito escolar"]);
  assert.deepEqual(productosDelAlbum(filas, 999).map((p) => p.name), ["Copia individual"]);
});

test("no inventa Brillo si el producto no tiene acabado", () => {
  const propios = productosDelAlbum(filas, 1106);
  assert.equal(acabadoParaExportar(propios, "15x21 cm", "BRILLO"), "");
  assert.equal(acabadoParaExportar(productosDelAlbum(filas, 999), "15x21 cm", "MATE"), "MATE");
  // Tamaño desconocido: se respeta lo grabado.
  assert.equal(acabadoParaExportar(propios, "10x15", "BRILLO"), "BRILLO");
});
