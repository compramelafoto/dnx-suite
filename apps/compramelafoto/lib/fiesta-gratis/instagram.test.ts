import test from "node:test";
import assert from "node:assert/strict";
import { usuarioDeInstagram } from "./instagram";

test("acepta el usuario con arroba, solo o como enlace", () => {
  for (const t of ["@Juana.Perez", " juana.perez ", "https://www.instagram.com/juana.perez/?hl=es", "instagram.com/juana.perez"]) {
    assert.equal(usuarioDeInstagram(t), "juana.perez");
  }
});

test("rechaza lo que no es un usuario", () => {
  for (const t of ["", null, "juana perez", "juana@mail.com", "a..b", ".juana", "juana.", "x".repeat(31)]) {
    assert.equal(usuarioDeInstagram(t), null);
  }
});
