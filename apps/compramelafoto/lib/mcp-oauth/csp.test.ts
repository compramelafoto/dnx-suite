import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildConsentCsp } from "./csp";

const GLOBAL =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; form-action 'self' https://www.mercadopago.com; frame-ancestors *; font-src 'self'";

describe("buildConsentCsp", () => {
  const out = buildConsentCsp(GLOBAL);
  it("prohíbe ser enmarcada", () => {
    assert.ok(out.includes("frame-ancestors 'none'"));
    assert.ok(!out.includes("frame-ancestors *"));
  });
  it("conserva las demás directivas globales", () => {
    assert.ok(out.includes("script-src 'self' 'unsafe-inline'"));
    assert.ok(out.includes("default-src 'self'"));
  });
  it("permite volver al cliente con form-action 'self' https:", () => {
    assert.ok(out.includes("form-action 'self' https:"));
    assert.ok(!out.includes("mercadopago"));
    assert.equal(out.match(/form-action/g)?.length, 1);
  });
});
