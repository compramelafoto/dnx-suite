import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPhotographerNewsConsent,
  photographerNewsConsentLabel,
  recordPhotographerNewsConsent,
  PHOTOGRAPHER_NEWS_CONSENT_TEXT_VERSION,
} from "./photographer-news-consent";

const base = { photographerId: 12, email: "  Ana@Ejemplo.com ", orderId: 99, albumId: 5 };

test("guarda sólo con la casilla marcada (true)", () => {
  assert.deepEqual(buildPhotographerNewsConsent({ ...base, optIn: true }), {
    photographerId: 12,
    email: "ana@ejemplo.com",
    userId: null,
    source: "CHECKOUT_ALBUM",
    albumId: 5,
    orderId: 99,
    textVersion: PHOTOGRAPHER_NEWS_CONSENT_TEXT_VERSION,
  });
});

test("no guarda con cualquier valor distinto de true", () => {
  for (const optIn of [false, undefined, null, "true", 1, "on"]) {
    assert.equal(buildPhotographerNewsConsent({ ...base, optIn }), null, String(optIn));
  }
});

test("no guarda sin fotógrafo o sin correo válido", () => {
  assert.equal(buildPhotographerNewsConsent({ ...base, optIn: true, photographerId: null }), null);
  assert.equal(buildPhotographerNewsConsent({ ...base, optIn: true, photographerId: 0 }), null);
  assert.equal(buildPhotographerNewsConsent({ ...base, optIn: true, email: "   " }), null);
  assert.equal(buildPhotographerNewsConsent({ ...base, optIn: true, email: "sin-arroba" }), null);
});

test("hace upsert por fotógrafo y correo, y reactiva una baja", async () => {
  const calls: any[] = [];
  const ok = await recordPhotographerNewsConsent(
    { clfPhotographerNewsConsent: { upsert: async (a: any) => { calls.push(a); return {}; } } },
    { optIn: true, photographerId: 3, email: "a@b.com", userId: 7 },
  );
  assert.equal(ok, true);
  assert.deepEqual(calls[0].where, { photographerId_email: { photographerId: 3, email: "a@b.com" } });
  assert.equal(calls[0].update.revokedAt, null);
  assert.equal(calls[0].create.userId, 7);
});

test("no toca la base si la casilla no está marcada", async () => {
  let called = false;
  const ok = await recordPhotographerNewsConsent(
    { clfPhotographerNewsConsent: { upsert: async () => { called = true; return {}; } } },
    { optIn: false, photographerId: 3, email: "a@b.com" },
  );
  assert.equal(ok, false);
  assert.equal(called, false);
});

test("nunca lanza si la base falla (la compra sigue)", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const ok = await recordPhotographerNewsConsent(
      {
        clfPhotographerNewsConsent: {
          upsert: async () => {
            throw new Error("relation does not exist");
          },
        },
      },
      { optIn: true, photographerId: 3, email: "a@b.com" },
    );
    assert.equal(ok, false);
  } finally {
    console.error = original;
  }
});

test("el texto nombra al fotógrafo, o usa un genérico", () => {
  assert.match(photographerNewsConsentLabel("Juan Pérez"), /de Juan Pérez/);
  assert.match(photographerNewsConsentLabel(null), /de este fotógrafo/);
});
