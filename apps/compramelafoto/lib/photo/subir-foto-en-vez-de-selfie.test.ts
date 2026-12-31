import assert from "node:assert/strict";
import { it } from "node:test";
import { albumPermiteSubirFoto } from "./subir-foto-en-vez-de-selfie";

const env = (ids?: string) => ({ SUBIR_FOTO_SELFIE_ALBUM_IDS: ids }) as unknown as NodeJS.ProcessEnv;

it("Playa permite subir una foto; los demás álbumes, no", () => {
  assert.equal(albumPermiteSubirFoto(1806, env()), true);
  assert.equal(albumPermiteSubirFoto(1200, env()), false);
  assert.equal(albumPermiteSubirFoto(0, env(" , ")), false);
});

it("se suman álbumes con la variable de entorno", () => {
  assert.equal(albumPermiteSubirFoto(1200, env("55, 1200")), true);
  assert.equal(albumPermiteSubirFoto(120, env("55, 1200")), false);
});
