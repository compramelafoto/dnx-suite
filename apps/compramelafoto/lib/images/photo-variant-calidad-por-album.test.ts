import { test } from "node:test";
import assert from "node:assert/strict";
import {
  albumUsesHighQualityVariants,
  getPublicPhotoVariantConfig,
  getPublicPhotoVariantConfigForAlbum,
  isCurrentWatermarkVariantKey,
  isHighQualityVariantKey,
  previewVariantR2Key,
  thumbVariantR2Key,
} from "./photo-variant-config";

const ANTES = new Date("2026-12-11T20:00:00-03:00");
const DESPUES = new Date("2026-12-12T13:00:00-03:00");

test("un álbum viejo sigue con la calidad de siempre", () => {
  assert.equal(albumUsesHighQualityVariants(ANTES), false);
  assert.deepEqual(getPublicPhotoVariantConfigForAlbum(ANTES), getPublicPhotoVariantConfig());
});

test("sin fecha de álbum, queda como estaba", () => {
  assert.equal(albumUsesHighQualityVariants(null), false);
  assert.equal(albumUsesHighQualityVariants(undefined), false);
  assert.equal(albumUsesHighQualityVariants("no es fecha"), false);
});

test("un álbum nuevo muestra las fotos más nítidas", () => {
  assert.equal(albumUsesHighQualityVariants(DESPUES), true);
  const c = getPublicPhotoVariantConfigForAlbum(DESPUES);
  assert.equal(c.previewMaxSide, 1200);
  assert.equal(c.previewQuality, 72);
  assert.equal(c.thumbMaxSide, 400);
  assert.equal(c.thumbQuality, 60);
  // La marca de agua no cambia
  const base = getPublicPhotoVariantConfig();
  assert.equal(c.watermarkOpacity, base.watermarkOpacity);
  assert.equal(c.watermarkDensity, base.watermarkDensity);
});

test("las vistas nítidas se guardan en otro archivo y se reconocen", () => {
  const nueva = getPublicPhotoVariantConfigForAlbum(DESPUES);
  const vieja = getPublicPhotoVariantConfigForAlbum(ANTES);
  const keyNueva = previewVariantR2Key(10, nueva.fileVersion);
  const keyVieja = previewVariantR2Key(10, vieja.fileVersion);
  assert.notEqual(keyNueva, keyVieja);
  assert.equal(isHighQualityVariantKey(keyNueva), true);
  assert.equal(isHighQualityVariantKey(thumbVariantR2Key(10, nueva.fileVersion)), true);
  assert.equal(isHighQualityVariantKey(keyVieja), false);
  assert.equal(isCurrentWatermarkVariantKey(keyNueva), true);
});

test("las vistas con la marca anterior se siguen sirviendo, salvo en Playa (1806)", () => {
  const anterior = "photo-variants/10/preview_wm_v7-hq-t1.jpg";
  const actual = previewVariantR2Key(10, "v7-hq");
  assert.equal(isCurrentWatermarkVariantKey(anterior), true);
  assert.equal(isCurrentWatermarkVariantKey(anterior, 1949), true);
  assert.equal(isCurrentWatermarkVariantKey(anterior, 1806), false);
  assert.equal(isCurrentWatermarkVariantKey(actual, 1806), true);
  // Las de letras como cuadraditos (sin «t») no se sirven en ninguno
  assert.equal(isCurrentWatermarkVariantKey("photo-variants/10/preview_wm_v7.jpg", 1949), false);
});

test("el corte se puede mover con PHOTO_VARIANT_HQ_FROM", () => {
  process.env.PHOTO_VARIANT_HQ_FROM = "2027-01-01T00:00:00-03:00";
  try {
    assert.equal(albumUsesHighQualityVariants(DESPUES), false);
  } finally {
    delete process.env.PHOTO_VARIANT_HQ_FROM;
  }
});

test("un álbum viejo elegido a mano (Playa 1806, Campamento 1710) sale nítido", () => {
  assert.equal(albumUsesHighQualityVariants(ANTES, 1806), true);
  assert.equal(albumUsesHighQualityVariants(ANTES, 1710), true);
  assert.equal(getPublicPhotoVariantConfigForAlbum(ANTES, 1806).previewMaxSide >= 900, true);
  assert.equal(albumUsesHighQualityVariants(ANTES, 1289), false);
  assert.deepEqual(getPublicPhotoVariantConfigForAlbum(ANTES, 1289), getPublicPhotoVariantConfig());
});

test("se pueden sumar álbumes con PHOTO_VARIANT_HQ_ALBUM_IDS", () => {
  process.env.PHOTO_VARIANT_HQ_ALBUM_IDS = " 42, x,77 ";
  try {
    assert.equal(albumUsesHighQualityVariants(ANTES, 42), true);
    assert.equal(albumUsesHighQualityVariants(ANTES, 77), true);
    assert.equal(albumUsesHighQualityVariants(ANTES, 43), false);
  } finally {
    delete process.env.PHOTO_VARIANT_HQ_ALBUM_IDS;
  }
});
