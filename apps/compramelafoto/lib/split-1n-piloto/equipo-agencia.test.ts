import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { repartirEntreEquipo } from "./equipo-agencia";
import { conEquipo, partesDelPedido, armarDistribucion } from "./cobro";
import type { RepartoPiloto } from "./reparto";

const OWNER = 943;
const ANA = 10;
const BETO = 11;

describe("repartirEntreEquipo", () => {
  it("a cada fotógrafo le toca su porcentaje sobre lo de sus fotos", () => {
    const r = repartirEntreEquipo({
      agenciaPesos: 30000,
      ownerUserId: OWNER,
      lineas: [
        { authorUserId: ANA, subtotalPesos: 7475 },
        { authorUserId: ANA, subtotalPesos: 7475 },
        { authorUserId: BETO, subtotalPesos: 14950 },
      ],
      miembros: [
        { userId: ANA, commissionBps: 3000, receptor: "mp-ana" },
        { userId: BETO, commissionBps: 5000, receptor: "mp-beto" },
      ],
    });
    assert.deepEqual(r.equipo, [
      { userId: ANA, receptor: "mp-ana", pesos: 4500 },
      { userId: BETO, receptor: "mp-beto", pesos: 7500 },
    ]);
    assert.equal(r.agencia, 18000);
    assert.deepEqual(r.pendienteManual, []);
  });

  it("las fotos del dueño y de quien ya no está quedan para la agencia", () => {
    const r = repartirEntreEquipo({
      agenciaPesos: 20000,
      ownerUserId: OWNER,
      lineas: [
        { authorUserId: OWNER, subtotalPesos: 100 },
        { authorUserId: 99, subtotalPesos: 100 },
      ],
      miembros: [{ userId: ANA, commissionBps: 3000, receptor: "mp-ana" }],
    });
    assert.deepEqual(r, { agencia: 20000, equipo: [], pendienteManual: [] });
  });

  it("quien no tiene cuenta conectada queda pendiente a mano y la agencia cobra su parte", () => {
    const r = repartirEntreEquipo({
      agenciaPesos: 10000,
      ownerUserId: OWNER,
      lineas: [{ authorUserId: ANA, subtotalPesos: 1 }],
      miembros: [{ userId: ANA, commissionBps: 4000, receptor: null }],
    });
    assert.deepEqual(r, { agencia: 10000, equipo: [], pendienteManual: [{ userId: ANA, pesos: 4000 }] });
  });
});

describe("cobro con equipo", () => {
  const base: RepartoPiloto = { fotografo: 30000, referidor: 0, organizador: 0, referidorOrganizador: 0, plataforma: 4500 };
  const receptores = { fotografo: "mp-diego", referidor: null };

  it("sin equipo el reparto no cambia", () => {
    assert.equal(conEquipo(base, null), base);
  });

  it("cada fotógrafo del equipo va en su propia regla y la suma da el total", () => {
    const reparto = conEquipo(base, {
      ownerUserId: OWNER,
      lineas: [
        { authorUserId: ANA, subtotalPesos: 1 },
        { authorUserId: BETO, subtotalPesos: 1 },
      ],
      miembros: [
        { userId: ANA, commissionBps: 3000, receptor: "mp-ana" },
        { userId: BETO, commissionBps: 3000, receptor: "mp-beto" },
      ],
    });
    assert.equal(reparto.fotografo, 21000);
    const partes = partesDelPedido(reparto, receptores);
    assert.deepEqual(partes.map((p) => [p.rol, p.receptor, p.pesos]), [
      ["fotografo", "mp-diego", 21000],
      ["equipo", "mp-ana", 4500],
      ["equipo", "mp-beto", 4500],
    ]);
    const { partnerReceiverIds, distribution } = armarDistribucion({ totalPesos: 34500, plataformaPesos: reparto.plataforma, partes });
    assert.deepEqual([...partnerReceiverIds.entries()], [
      ["fotografo", "mp-diego"],
      ["equipo", "mp-ana"],
      ["equipo_2", "mp-beto"],
    ]);
    assert.ok(distribution);
  });

  it("si un fotógrafo cobra en la misma cuenta que la agencia, va sumado en una sola regla", () => {
    const reparto = conEquipo(base, {
      ownerUserId: OWNER,
      lineas: [{ authorUserId: ANA, subtotalPesos: 1 }],
      miembros: [{ userId: ANA, commissionBps: 3000, receptor: "mp-diego" }],
    });
    const { partnerReceiverIds } = armarDistribucion({
      totalPesos: 34500,
      plataformaPesos: reparto.plataforma,
      partes: partesDelPedido(reparto, receptores),
    });
    assert.deepEqual([...partnerReceiverIds.keys()], ["fotografo"]);
  });
});
