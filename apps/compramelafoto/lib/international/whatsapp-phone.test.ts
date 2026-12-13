import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dialCodeFor, normalizeWhatsapp, whatsappLink } from "./whatsapp-phone";

function ok(country: string, raw: string): string {
  const r = normalizeWhatsapp(country, raw);
  assert.ok(r.ok, `${country} ${raw}: ${r.ok ? "" : r.error}`);
  return r.e164;
}

describe("normalizeWhatsapp", () => {
  it("Uruguay: sin código y con el 0 adelante", () => {
    assert.equal(ok("UY", "099 123 456"), "+59899123456");
    assert.equal(ok("UY", "99123456"), "+59899123456");
  });
  it("acepta el número con el código de país ya puesto", () => {
    assert.equal(ok("UY", "+598 99 123 456"), "+59899123456");
    assert.equal(ok("UY", "59899123456"), "+59899123456");
    assert.equal(ok("CO", "0057 300 123 4567"), "+573001234567");
  });
  it("Chile, Colombia, Perú, México y Brasil", () => {
    assert.equal(ok("CL", "9 4610 5435"), "+56946105435");
    assert.equal(ok("CO", "312-584-7234"), "+573125847234");
    assert.equal(ok("PE", "901 545 164"), "+51901545164");
    assert.equal(ok("MX", "55 3046 9014"), "+525530469014");
    assert.equal(ok("MX", "+52 1 55 3046 9014"), "+525530469014");
    assert.equal(ok("BR", "(11) 91234-5678"), "+5511912345678");
  });
  it("un número local de México que empieza como el código no se confunde", () => {
    assert.equal(ok("MX", "5212345678"), "+525212345678");
  });
  it("avisa si le falta un dígito (como el 09242213 de Uruguay)", () => {
    const r = normalizeWhatsapp("UY", "09242213");
    assert.equal(r.ok, false);
  });
  it("rechaza un número con código de otro país", () => {
    const r = normalizeWhatsapp("UY", "+56 9 4610 5435");
    assert.equal(r.ok, false);
  });
  it("pide número y país", () => {
    assert.equal(normalizeWhatsapp("UY", " ").ok, false);
    assert.equal(normalizeWhatsapp("", "99123456").ok, false);
  });
  it("países sin largo fijo usan un rango razonable", () => {
    assert.equal(ok("HN", "9876 5432"), "+50498765432");
    assert.equal(normalizeWhatsapp("HN", "123").ok, false);
  });
});

describe("dialCodeFor y whatsappLink", () => {
  it("da el código del país", () => {
    assert.equal(dialCodeFor("uy"), "598");
    assert.equal(dialCodeFor("ZZ"), null);
  });
  it("arma el enlace con el mensaje", () => {
    assert.equal(whatsappLink("+59899123456", "Hola Ana"), "https://wa.me/59899123456?text=Hola%20Ana");
  });
});
