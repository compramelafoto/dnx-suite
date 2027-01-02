import assert from "node:assert/strict";
import { test } from "node:test";
import {
  extensionesAceptadas,
  extensionesQueNecesita,
  recargoPorFotosExtendidas,
  repartirFotosPorPlazo,
  topePorFotoDelAlbum,
  venceLaFoto,
} from "./tope-dias-por-foto";

const tope = { dias: 7, desde: new Date("2027-01-03T03:00:00Z") };
const dia = (n: number) => new Date(Date.parse("2027-01-10T15:00:00Z") + n * 86_400_000);
const pct = { kind: "PERCENT_OF_SUBTOTAL", percent: 15 } as const;

test("sólo Playa tiene tope", () => {
  assert.equal(topePorFotoDelAlbum(1806)?.dias, 7);
  assert.equal(topePorFotoDelAlbum(1710), null);
});

test("las fotos viejas cuentan desde que arranca la regla", () => {
  assert.equal(venceLaFoto(tope, new Date("2026-12-05T12:00:00Z")).toISOString(), "2027-01-10T03:00:00.000Z");
  assert.equal(venceLaFoto(tope, dia(0)).getTime(), dia(7).getTime());
});

test("cada 30 días después de los 7 hace falta otra extensión", () => {
  const justoAntes = new Date(dia(7).getTime() - 1);
  assert.equal(extensionesQueNecesita(tope, dia(0), justoAntes), 0);
  assert.equal(extensionesQueNecesita(tope, dia(0), dia(7)), 1);
  assert.equal(extensionesQueNecesita(tope, dia(0), dia(36)), 1);
  assert.equal(extensionesQueNecesita(tope, dia(0), dia(37)), 2);
});

test("el recargo es 15 % por extensión y sólo sobre las fotos vencidas", () => {
  assert.equal(recargoPorFotosExtendidas([{ subtotalArs: 10_000, extensiones: 0 }], pct), 0);
  assert.equal(
    recargoPorFotosExtendidas(
      [
        { subtotalArs: 10_000, extensiones: 0 },
        { subtotalArs: 10_000, extensiones: 1 },
        { subtotalArs: 10_000, extensiones: 2 },
      ],
      pct
    ),
    4_500
  );
});

test("con precio fijo del fotógrafo se cobra una vez, por la foto más vieja", () => {
  const fijo = { kind: "FIXED_PER_30_DAYS", priceArs: 2_000 } as const;
  const lineas = [1, 2, 1].map((extensiones) => ({ subtotalArs: 9_000, extensiones }));
  assert.equal(recargoPorFotosExtendidas(lineas, fijo), 4_000);
});

test("una cookie tocada a mano no abre de más", () => {
  assert.deepEqual(["2", "", null, "-1", "9999", "x"].map(extensionesAceptadas), [2, 0, 0, 0, 0, 0]);
});

test("oculta las vencidas hasta extender y avisa el próximo vencimiento", () => {
  const ahora = dia(40);
  const subidas = new Map([[1, dia(0)], [2, dia(20)], [3, dia(35)], [4, dia(39)]]);
  const fotos = [1, 2, 3, 4].map((id) => ({ id }));
  const sin = repartirFotosPorPlazo(tope, fotos, subidas, 0, ahora);
  assert.deepEqual(sin.visibles.map((f) => f.id), [3, 4]);
  assert.deepEqual(sin.plazo, {
    ocultas: 2, extensionesParaVerTodas: 2, conRecargo: 0,
    proximoVencimiento: dia(42).toISOString(), vencenEseDia: 1,
  });
  const con = repartirFotosPorPlazo(tope, fotos, subidas, 2, ahora);
  assert.equal(con.visibles.length, 4);
  assert.equal(con.plazo.ocultas, 0);
  assert.equal(con.plazo.conRecargo, 2);
});
