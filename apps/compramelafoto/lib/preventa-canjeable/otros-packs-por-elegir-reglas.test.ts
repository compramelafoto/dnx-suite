import { test } from "node:test";
import assert from "node:assert/strict";
import { otrosPacksDeLaFamilia, type PackDeLaFamilia } from "./otros-packs-por-elegir-reglas";

const pack = (p: Partial<PackDeLaFamilia> & { id: number }): PackDeLaFamilia => ({
  albumId: 1411,
  buyerEmail: "andrea@example.com",
  buyerPhone: "01155550101",
  origin: "PREVENTA_PACK",
  status: "PAID",
  isTest: false,
  redemptionOrderId: null,
  preventaPackSnapshotJson: { packName: "Pack 5 fotos digitales" },
  alumno: "David",
  ...p,
});
const carpeta = pack({ id: 7428, redemptionOrderId: 10727 });
const ids = (actual: PackDeLaFamilia, otros: PackDeLaFamilia[]) =>
  otrosPacksDeLaFamilia(actual, otros).map((p) => p.orderId);

test("muestra las otras compras sin elegir, en orden de compra y con su nombre", () => {
  const r = otrosPacksDeLaFamilia(carpeta, [pack({ id: 7427 }), carpeta, pack({ id: 7411 })]);
  assert.deepEqual(r, [
    { orderId: 7411, packName: "Pack 5 fotos digitales", alumno: "David" },
    { orderId: 7427, packName: "Pack 5 fotos digitales", alumno: "David" },
  ]);
});

test("no muestra lo ya elegido, lo impago, las pruebas, otro álbum ni pedidos que no son packs", () => {
  assert.deepEqual(
    ids(carpeta, [
      pack({ id: 1, redemptionOrderId: 9 }),
      pack({ id: 2, status: "PENDING" }),
      pack({ id: 3, status: "REFUNDED" }),
      pack({ id: 4, isTest: true }),
      pack({ id: 5, albumId: 7 }),
      pack({ id: 6, origin: "STANDARD_CHECKOUT" }),
    ]),
    []
  );
});

test("el correo no distingue mayúsculas y el teléfono no distingue cómo se escribió", () => {
  assert.deepEqual(
    ids(carpeta, [pack({ id: 1, buyerEmail: " Andrea@Example.com ", buyerPhone: "+54 9 11 5555-0101" })]),
    [1]
  );
});

test("con el mismo correo pero otro teléfono, o sin teléfono, no se muestra", () => {
  assert.deepEqual(ids(carpeta, [pack({ id: 1, buyerPhone: "1144440000" }), pack({ id: 2, buyerPhone: null })]), []);
  const sinTel = { ...carpeta, buyerPhone: null };
  assert.deepEqual(ids(sinTel, [pack({ id: 1, buyerPhone: null })]), []);
  assert.deepEqual(ids({ ...carpeta, buyerPhone: "123" }, [pack({ id: 1, buyerPhone: "123" })]), []);
});

test("el correo de relleno de los packs cobrados por fuera no junta familias", () => {
  const relleno = "sin-email@canje-externo.invalid";
  assert.deepEqual(ids({ ...carpeta, buyerEmail: relleno }, [pack({ id: 1, buyerEmail: relleno })]), []);
});

test("desde un pack de prueba no se llega a compras reales", () => {
  assert.deepEqual(ids({ ...carpeta, isTest: true }, [pack({ id: 1 })]), []);
});

test("sin nombre de pack ni alumno igual se puede mostrar", () => {
  assert.deepEqual(otrosPacksDeLaFamilia(carpeta, [pack({ id: 1, preventaPackSnapshotJson: null, alumno: " " })]), [
    { orderId: 1, packName: "Pack de fotos", alumno: null },
  ]);
});
