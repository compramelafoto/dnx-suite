import { strict as assert } from "node:assert";
import { test } from "node:test";
import { forEachConcurrent } from "./concurrency.ts";

const wait = () => new Promise((r) => setTimeout(r, 2));

test("procesa todo sin superar el tope en paralelo", async () => {
  let activos = 0;
  let maximo = 0;
  const hechos: number[] = [];
  await forEachConcurrent([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    activos += 1;
    maximo = Math.max(maximo, activos);
    await wait();
    hechos.push(n);
    activos -= 1;
  });
  assert.equal(maximo, 3);
  assert.deepEqual(hechos.sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test("cuando se acaba el tiempo no empieza elementos nuevos", async () => {
  const hechos: number[] = [];
  await forEachConcurrent(
    [1, 2, 3, 4, 5, 6],
    2,
    async (n) => {
      await wait();
      hechos.push(n);
    },
    () => hechos.length >= 2
  );
  assert.ok(hechos.length < 6);
});
