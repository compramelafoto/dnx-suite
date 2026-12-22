import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  facesConfirmedGone, facesToDoubleCheck,
  isPrintOnlyFileKey,
  printOrderFileKeysForPhotos,
  purgeableAlbumWhere,
} from "./purge-rules.ts";

test("la limpieza de impresiones nunca toca el original de una foto de álbum", () => {
  assert.equal(isPrintOnlyFileKey("albums/1075/original_x.jpg"), false);
  assert.equal(isPrintOnlyFileKey("photo:12345"), false);
  assert.equal(isPrintOnlyFileKey(""), false);
});

test("la limpieza de impresiones borra lo que se subió sólo para imprimir", () => {
  assert.equal(isPrintOnlyFileKey("print-uploads/abc.jpg"), true);
  assert.equal(isPrintOnlyFileKey("prints/carnet/abc.jpg"), true);
  assert.equal(isPrintOnlyFileKey("print-orders/9/abc.jpg"), true);
});

const AHORA = new Date("2026-12-22T12:00:00Z");
const HACE_45_DIAS = new Date("2026-11-07T12:00:00Z");

test("un álbum escolar queda afuera por modo, por escuela o por tipo, y el tipo vacío no excluye", () => {
  const where = purgeableAlbumWhere([], AHORA);
  assert.deepEqual(where.mode, { not: "SCHOOL" });
  assert.equal(where.schoolId, null);
  assert.deepEqual(where.AND[0], { OR: [{ type: null }, { type: { not: "SCHOOL" } }] });
});

test("un álbum que todavía vende queda afuera: venta paga o reactivación reciente, o vencimiento futuro", () => {
  const where = purgeableAlbumWhere([], AHORA);
  assert.deepEqual(where.orders, {
    none: { status: "PAID", createdAt: { gte: HACE_45_DIAS } },
  });
  assert.deepEqual(where.AND[1], {
    OR: [{ reactivatedAt: null }, { reactivatedAt: { lt: HACE_45_DIAS } }],
  });
  assert.deepEqual(where.expiresAt, { lte: AHORA });
});

test("los álbumes excluidos a mano quedan afuera", () => {
  assert.deepEqual(purgeableAlbumWhere([104, 128], AHORA).id, { notIn: [104, 128] });
});

test("una cara que Amazon ya no tiene cuenta como borrada; una asociada a un usuario no", () => {
  assert.deepEqual(
    facesConfirmedGone({
      DeletedFaces: ["a"],
      UnsuccessfulFaceDeletions: [
        { FaceId: "b", Reasons: ["FACE_NOT_FOUND"] },
        { FaceId: "c", Reasons: ["ASSOCIATED_TO_AN_EXISTING_USER"] },
      ],
    }),
    ["a", "b"]
  );
});

test("un pedido de impresión se reconoce por la clave del original y por photo:ID", () => {
  assert.deepEqual(
    printOrderFileKeysForPhotos([
      { id: 7, originalKey: "albums/1/a.jpg" },
      { id: 8, originalKey: "purged/photo-8/original" },
    ]),
    ["photo:7", "albums/1/a.jpg", "photo:8"]
  );
});

test("las caras que Amazon no menciona se vuelven a consultar, no se dan por borradas", () => {
  const response = {
    DeletedFaces: ["a"],
    UnsuccessfulFaceDeletions: [
      { FaceId: "b", Reasons: ["FACE_NOT_FOUND"] },
      { FaceId: "c", Reasons: ["ASSOCIATED_TO_AN_EXISTING_USER"] },
    ],
  };
  assert.deepEqual(facesToDoubleCheck(["a", "b", "c", "d"], response), ["c", "d"]);
  assert.deepEqual(facesToDoubleCheck(["a"], response), []);
});
