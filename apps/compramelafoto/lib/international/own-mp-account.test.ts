import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { photographerHasMercadoPago, type MpAccountDeps } from "./own-mp-account";

function deps(oauth: boolean, own: boolean, calls: string[] = []): MpAccountDeps {
  return {
    hasOauthToken: async () => {
      calls.push("oauth");
      return oauth;
    },
    hasOwnIntlAccount: async () => {
      calls.push("own");
      return own;
    },
  };
}

describe("photographerHasMercadoPago", () => {
  it("con la conexión de siempre alcanza (Argentina), sin mirar la cuenta propia", async () => {
    const calls: string[] = [];
    assert.equal(await photographerHasMercadoPago(1, deps(true, false, calls)), true);
    assert.deepEqual(calls, ["oauth"]);
  });
  it("un fotógrafo de afuera con su clave propia puede crear álbumes y subir fotos", async () => {
    assert.equal(await photographerHasMercadoPago(1, deps(false, true)), true);
  });
  it("sin ninguna de las dos, no", async () => {
    assert.equal(await photographerHasMercadoPago(1, deps(false, false)), false);
  });
});
