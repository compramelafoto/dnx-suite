import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rankOpportunities, type OpportunityInput } from "./opportunities";

const NOW = new Date("2026-12-15T12:00:00Z");
const enDias = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

function album(over: Partial<OpportunityInput>): OpportunityInput {
  return {
    albumId: 1,
    albumTitle: "Colación",
    expiresAt: enDias(60),
    started30: 0,
    paid30: 0,
    unpaid7: 0,
    interestedNoBuy: 0,
    ...over,
  };
}

describe("rankOpportunities", () => {
  it("detecta un álbum por vencer con poca conversión", () => {
    const r = rankOpportunities([album({ expiresAt: enDias(3), started30: 31, paid30: 5 })], NOW);
    assert.equal(r.length, 1);
    assert.equal(r[0].kind, "album_por_vencer");
    assert.ok(r[0].text.includes("vence en 3 días"));
    assert.ok(r[0].text.includes("31"));
    assert.ok(Math.abs(r[0].score - 31 * (1 - 5 / 31) * 3) < 1e-9);
  });

  it("ignora un álbum que vence en 10 días", () => {
    const r = rankOpportunities([album({ expiresAt: enDias(10), started30: 31, paid30: 5 })], NOW);
    assert.deepEqual(r, []);
  });

  it("ignora por vencer con conversión de 30 % o más, o con menos de 5 pedidos", () => {
    assert.deepEqual(rankOpportunities([album({ expiresAt: enDias(3), started30: 10, paid30: 3 })], NOW), []);
    assert.deepEqual(rankOpportunities([album({ expiresAt: enDias(3), started30: 4, paid30: 0 })], NOW), []);
  });

  it("carritos sin pagar: desde 3, score = cantidad × 2", () => {
    assert.deepEqual(rankOpportunities([album({ unpaid7: 2 })], NOW), []);
    const r = rankOpportunities([album({ unpaid7: 3 })], NOW);
    assert.equal(r[0].kind, "carritos_sin_pagar");
    assert.equal(r[0].score, 6);
  });

  it("interesados sin compra: desde 5 y sólo en álbum activo", () => {
    assert.deepEqual(rankOpportunities([album({ interestedNoBuy: 4 })], NOW), []);
    assert.deepEqual(
      rankOpportunities([album({ interestedNoBuy: 9, expiresAt: enDias(-1) })], NOW),
      [],
    );
    const r = rankOpportunities([album({ interestedNoBuy: 8 })], NOW);
    assert.equal(r[0].kind, "interesados_sin_compra");
    assert.equal(r[0].score, 8);
  });

  it("con 7 candidatos devuelve 5 ordenados por score descendente", () => {
    const input = [3, 9, 5, 12, 4, 7, 6].map((n, i) => album({ albumId: i + 1, unpaid7: n }));
    const r = rankOpportunities(input, NOW);
    assert.equal(r.length, 5);
    assert.deepEqual(r.map((o) => o.score), [24, 18, 14, 12, 10]);
  });

  it("con entrada vacía devuelve []", () => {
    assert.deepEqual(rankOpportunities([], NOW), []);
  });
});
