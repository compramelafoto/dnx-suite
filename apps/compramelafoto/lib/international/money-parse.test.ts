import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parsePriceInput } from "./money";

describe("parsePriceInput", () => {
  it("entiende el punto de miles (el error que dejaba 15.000 CLP en 15)", () => {
    assert.equal(parsePriceInput("15.000", "CLP"), 15000);
    assert.equal(parsePriceInput("15.000", "COP"), 15000);
    assert.equal(parsePriceInput("1.500.000", "COP"), 1500000);
  });
  it("coma o punto decimal", () => {
    assert.equal(parsePriceInput("15,50", "PEN"), 15.5);
    assert.equal(parsePriceInput("15.5", "MXN"), 15.5);
    assert.equal(parsePriceInput("1.234,56", "UYU"), 1234.56);
    assert.equal(parsePriceInput("1,234.56", "MXN"), 1234.56);
  });
  it("números simples y basura", () => {
    assert.equal(parsePriceInput("50", "MXN"), 50);
    assert.equal(parsePriceInput("$ 50", "MXN"), 50);
    assert.equal(parsePriceInput("", "MXN"), null);
    assert.equal(parsePriceInput("abc", "MXN"), null);
    assert.equal(parsePriceInput("-5", "MXN"), null);
  });
});
