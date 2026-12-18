import test from "node:test";
import assert from "node:assert/strict";
import { isWompiEnabled, WOMPI_ENV_VAR } from "./flag";

test("Wompi está apagado salvo que la variable valga exactamente true", () => {
  assert.equal(WOMPI_ENV_VAR, "CLF_INTL_WOMPI_ENABLED");
  assert.equal(isWompiEnabled({ CLF_INTL_WOMPI_ENABLED: "true" }), true);
  assert.equal(isWompiEnabled({}), false);
  assert.equal(isWompiEnabled({ CLF_INTL_WOMPI_ENABLED: "1" }), false);
});
