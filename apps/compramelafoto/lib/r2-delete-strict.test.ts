import { strict as assert } from "node:assert";
import { test } from "node:test";
import { deleteKeysOrThrow } from "./r2-delete-strict.ts";

test("si un archivo falla, intenta los demás y avisa", async () => {
  const pedidos: string[] = [];
  await assert.rejects(
    deleteKeysOrThrow(["a", "b", "c"], async (k) => {
      pedidos.push(k);
      if (k === "b") throw new Error("503");
    }),
    /1 de 3.*503/
  );
  assert.deepEqual(pedidos.sort(), ["a", "b", "c"]);
});

test("si todo se borra, no avisa nada", async () => {
  await deleteKeysOrThrow(["a", "b"], async () => {});
});
