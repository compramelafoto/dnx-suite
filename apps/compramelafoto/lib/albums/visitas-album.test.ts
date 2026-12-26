import assert from "node:assert/strict";
import { test } from "node:test";
import { resumirVisitas, type BusquedaConSelfie } from "./visitas-album";
import { cargarVisitasAlbum, diasPedidos, type VisitasDb } from "./cargar-visitas-album";

function b(createdAt: string, result: BusquedaConSelfie["result"], extra: Partial<BusquedaConSelfie> = {}): BusquedaConSelfie {
  return { createdAt: new Date(createdAt), result, userId: null, guestId: null, ipHash: null, userAgent: null, ...extra };
}

test("si la cookie cambia entre intentos, es un solo celular por conexión y navegador", () => {
  const r = resumirVisitas(
    [1, 2, 3].map((i) => b(`2026-12-24T11:0${i}:00Z`, "MULTIPLE_FACES", { guestId: `g${i}`, ipHash: "ip", userAgent: "ua" })),
    0
  );
  assert.equal(r.celulares, 1);
  assert.equal(r.noEncontraron, 1);
  assert.deepEqual(r.motivos, [{ motivo: "varias_caras", celulares: 1 }]);
});

test("encadena pistas: misma cookie con otra conexión sigue siendo el mismo celular", () => {
  const r = resumirVisitas(
    [
      b("2026-12-20T15:00:00Z", "NO_MATCH", { guestId: "a", ipHash: "1", userAgent: "ua" }),
      b("2026-12-20T16:00:00Z", "NO_MATCH", { guestId: "b", ipHash: "2", userAgent: "ua" }),
      b("2026-12-20T17:00:00Z", "MATCH_FOUND", { guestId: "a", ipHash: "2", userAgent: "ua" }),
    ],
    1
  );
  assert.deepEqual([r.celulares, r.encontraron, r.noEncontraron, r.compras], [1, 1, 0, 1]);
  assert.deepEqual(r.motivos, []);
});

test("misma conexión con otro navegador son dos celulares, y sin pistas no se mezclan", () => {
  const r = resumirVisitas(
    [
      b("2026-12-20T15:00:00Z", "MATCH_FOUND", { ipHash: "1", userAgent: "x" }),
      b("2026-12-20T15:00:00Z", "MATCH_FOUND", { ipHash: "1", userAgent: "y" }),
      b("2026-12-20T15:00:00Z", "NO_MATCH", { ipHash: "1" }),
      b("2026-12-20T15:00:00Z", "NO_MATCH", { ipHash: "1" }),
    ],
    0
  );
  assert.equal(r.celulares, 4);
});

test("usa el día argentino y completa con cero los días sin visitas", () => {
  const r = resumirVisitas(
    [
      b("2026-12-21T02:30:00Z", "MATCH_FOUND", { guestId: "a" }), // 20/12 23:30 en Argentina
      b("2026-12-22T15:00:00Z", "NO_MATCH", { guestId: "a" }),
    ],
    0
  );
  assert.deepEqual(r.porDia, [
    { dia: "2026-12-20", encontraron: 1, noEncontraron: 0 },
    { dia: "2026-12-21", encontraron: 0, noEncontraron: 0 },
    { dia: "2026-12-22", encontraron: 0, noEncontraron: 1 },
  ]);
  assert.deepEqual([r.celulares, r.encontraron], [1, 1]);
});

test("el motivo es el de la última búsqueda completa, aunque lleguen desordenadas", () => {
  const r = resumirVisitas(
    [
      b("2026-12-20T17:00:00Z", "RATE_LIMITED", { guestId: "a" }),
      b("2026-12-20T16:00:00Z", "NO_MATCH", { guestId: "a" }),
      b("2026-12-20T15:00:00Z", "NO_FACE", { guestId: "a" }),
      b("2026-12-20T15:00:00Z", "ERROR", { guestId: "z" }),
    ],
    0
  );
  assert.deepEqual(r.motivos, [
    { motivo: "sin_coincidencias", celulares: 1 },
    { motivo: "sin_terminar", celulares: 1 },
  ]);
});

test("álbum sin búsquedas: ceros y sin barras", () => {
  assert.deepEqual(resumirVisitas([], 0), {
    celulares: 0, encontraron: 0, noEncontraron: 0, compras: 0, porDia: [], motivos: [],
  });
});

function dbDePrueba(album: { userId: number } | null) {
  const llamadas: { busquedas: unknown[]; compras: unknown[] } = { busquedas: [], compras: [] };
  const db: VisitasDb = {
    album: { findUnique: async () => album },
    hiddenAlbumAttempt: {
      findMany: async (args) => {
        llamadas.busquedas.push(args.where);
        return [b("2026-12-20T15:00:00Z", "MATCH_FOUND", { guestId: "secreto", ipHash: "ip-secreta", userAgent: "ua-secreto" })];
      },
    },
    order: { count: async (args) => { llamadas.compras.push(args.where); return 2; } },
  };
  return { db, llamadas };
}
const ahora = new Date("2026-12-26T15:00:00Z");

test("el dueño y el administrador la ven, sin datos que identifiquen al visitante", async () => {
  for (const user of [{ id: 7, role: "PHOTOGRAPHER" }, { id: 1, role: "ADMIN" }]) {
    const { db, llamadas } = dbDePrueba({ userId: 7 });
    const r = await cargarVisitasAlbum(db, { albumId: 5, user, dias: 7, ahora });
    assert.equal(r.status, 200);
    assert.doesNotMatch(JSON.stringify(r.body), /secret/);
    const desde = new Date("2026-12-20T03:00:00Z"); // 7 días contando hoy, desde la medianoche argentina
    assert.deepEqual(llamadas.busquedas, [
      { albumId: 5, createdAt: { gte: desde }, OR: [{ userId: null }, { userId: { not: 7 } }] },
    ]);
    assert.deepEqual(llamadas.compras, [{ albumId: 5, createdAt: { gte: desde }, status: "PAID", isTest: false }]);
  }
});

test("otro fotógrafo recibe 403 y no se leen las búsquedas; álbum inexistente, 404", async () => {
  const ajeno = dbDePrueba({ userId: 7 });
  const r = await cargarVisitasAlbum(ajeno.db, { albumId: 5, user: { id: 8, role: "PHOTOGRAPHER" }, dias: 30, ahora });
  assert.equal(r.status, 403);
  assert.equal(ajeno.llamadas.busquedas.length, 0);
  const nada = await cargarVisitasAlbum(dbDePrueba(null).db, { albumId: 5, user: { id: 7, role: "PHOTOGRAPHER" }, dias: 30, ahora });
  assert.equal(nada.status, 404);
});

test("el período sólo puede ser 7, 30 o 90", () => {
  assert.deepEqual(["7", "30", "90", "365", "x", null].map(diasPedidos), [7, 30, 90, 30, 30, 30]);
});
