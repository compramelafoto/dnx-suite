import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildClientAlbumOrderRows,
  mirroredAlbumOrderIds,
  type AlbumOrderForPanel,
} from "./album-orders";

/** Un canje de tres impresas con digitales de regalo: la familia no lo veía en ningún lado. */
function canje(over: Partial<AlbumOrderForPanel> = {}): AlbumOrderForPanel {
  return {
    id: 100,
    origin: "PACK_REDEMPTION",
    status: "PAID",
    createdAt: new Date("2026-01-10T12:00:00.000Z"),
    totalCents: 0,
    albumId: 7,
    items: [
      { photoId: 1, productType: "PRINT", quantity: 1 },
      { photoId: 2, productType: "PRINT", quantity: 1 },
      { photoId: 2, productType: "PRINT", quantity: 1 },
    ],
    addedPhotos: [{ photoId: 1 }, { photoId: 2 }, { photoId: 3 }],
    growingPackFace: null,
    album: {
      title: "Colación",
      publicSlug: "colacion",
      deletedAt: null,
      user: { name: "Fotógrafa", email: "foto@example.com" },
    },
    ...over,
  };
}

const vence = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
const opts = { expiresAtByOrderId: new Map([[100, vence]]), downloadDays: 30 };

test("el canje aparece con sus copias, sus fotos sin repetir y las digitales de regalo", () => {
  const [row] = buildClientAlbumOrderRows([canje()], opts);
  assert.equal(row.isRedemption, true);
  assert.equal(row.printCount, 3);
  assert.deepEqual(row.chosenPhotoIds, [1, 2]);
  assert.equal(row.digitalCount, 3);
  assert.equal(row.download?.status, "available");
  assert.equal(row.download?.expiresAt, vence.toISOString());
  assert.equal(row.download?.downloadCenter, true, "aunque el pedido sea viejo");
});

test("sin digitales no hay botón, y si se están buscando lo dice", () => {
  const [sin] = buildClientAlbumOrderRows([canje({ addedPhotos: [] })], opts);
  assert.equal(sin.download, null);
  assert.equal(sin.searchingGift, false);
  const [buscando] = buildClientAlbumOrderRows(
    [canje({ addedPhotos: [], growingPackFace: { albumPackId: "print-gift" } })],
    opts
  );
  assert.equal(buscando.searchingGift, true);
  assert.equal(buscando.download, null);
});

test("una foto comprada en digital y también sumada cuenta una vez", () => {
  const [row] = buildClientAlbumOrderRows(
    [
      canje({
        origin: "STANDARD_CHECKOUT",
        items: [{ photoId: 1, productType: "DIGITAL", quantity: 1 }],
        addedPhotos: [{ photoId: 1 }, { photoId: 5 }],
      }),
    ],
    opts
  );
  assert.equal(row.digitalCount, 2);
  assert.equal(row.isRedemption, false);
  assert.equal(row.printCount, 0);
});

test("lo que no está pagado y los packs de preventa no van en esta lista", () => {
  const rows = buildClientAlbumOrderRows(
    [canje({ status: "PENDING" }), canje({ status: "REFUNDED" }), canje({ origin: "PREVENTA_PACK" })],
    opts
  );
  assert.equal(rows.length, 0);
});

test("si el álbum se borró, la descarga figura vencida", () => {
  const base = canje();
  const [row] = buildClientAlbumOrderRows(
    [canje({ album: { ...base.album, deletedAt: new Date() } })],
    opts
  );
  assert.equal(row.download?.status, "expired");
});

test("reconoce los pedidos que ya figuran por su espejo de impresión", () => {
  const ids = mirroredAlbumOrderIds([
    { tags: ["ALBUM_ORDER:12", "OTRA"] },
    { tags: null },
    { tags: ["ALBUM_ORDER:x"] },
  ]);
  assert.deepEqual([...ids], [12]);
});
