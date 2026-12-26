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

import { photographerCanCollect, photographerCanCollectWithWompi, photographerOffersWompi, type CollectDeps } from "./own-mp-account";

function cdeps(o: { oauth?: boolean; own?: boolean; wompi?: boolean; country?: string | null; flag?: boolean; intl?: boolean }): CollectDeps {
  return {
    hasOauthToken: async () => o.oauth ?? false,
    hasOwnIntlAccount: async () => o.own ?? false,
    hasActiveWompiAccount: async () => o.wompi ?? false,
    countryCode: async () => (o.country === undefined ? "CO" : o.country),
    internationalEnabled: o.intl ?? true,
    wompiEnabled: o.flag ?? true,
  };
}

describe("photographerCanCollect", () => {
  it("con Mercado Pago solo, sí (Argentina incluida)", async () => {
    assert.equal(await photographerCanCollect(1, cdeps({ oauth: true, country: "AR" })), true);
    assert.equal(await photographerCanCollect(1, cdeps({ own: true, country: "CO", flag: false })), true);
  });
  it("con Wompi solo, interruptor encendido y Colombia, sí", async () => {
    assert.equal(await photographerCanCollect(1, cdeps({ wompi: true })), true);
  });
  it("con Wompi solo pero el interruptor apagado, no", async () => {
    assert.equal(await photographerCanCollect(1, cdeps({ wompi: true, flag: false })), false);
  });
  it("con una cuenta Wompi en un país que no lo admite (AR, PE), no", async () => {
    assert.equal(await photographerCanCollect(1, cdeps({ wompi: true, country: "AR" })), false);
    assert.equal(await photographerCanCollect(1, cdeps({ wompi: true, country: "PE" })), false);
  });
  it("sin nada, no", async () => {
    assert.equal(await photographerCanCollect(1, cdeps({})), false);
  });
});

describe("photographerOffersWompi", () => {
  it("sólo en Colombia con el interruptor encendido", async () => {
    assert.equal(await photographerOffersWompi(1, cdeps({})), true);
    assert.equal(await photographerOffersWompi(1, cdeps({ country: "PE" })), false);
    assert.equal(await photographerOffersWompi(1, cdeps({ flag: false })), false);
  });
});

describe("photographerCanCollectWithWompi (no mira el token de Mercado Pago)", () => {
  it("token de Mercado Pago vencido y nada más: no cobra por esta vía", async () => {
    assert.equal(await photographerCanCollectWithWompi(1, cdeps({ oauth: true, country: "AR" })), false);
    assert.equal(await photographerCanCollectWithWompi(1, cdeps({ oauth: true })), false);
  });
  it("Wompi activo en Colombia con el interruptor encendido: sí", async () => {
    assert.equal(await photographerCanCollectWithWompi(1, cdeps({ wompi: true })), true);
    assert.equal(await photographerCanCollectWithWompi(1, cdeps({ wompi: true, flag: false })), false);
  });
});
