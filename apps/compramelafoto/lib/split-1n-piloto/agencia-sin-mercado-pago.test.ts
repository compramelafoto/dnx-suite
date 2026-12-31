import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AGENCIA_CON_MERCADO_PAGO_FLAG, ocultarMercadoPagoEnAgencia } from "./agencia-sin-mercado-pago";
import { resolvePilotoConfig, type PilotoConfig } from "./config";

const env = (extra: Record<string, string> = {}) => extra as unknown as NodeJS.ProcessEnv;
const base: PilotoConfig = {
  ...resolvePilotoConfig(env()),
  enabled: true,
  publicKey: "APP_USR-publica",
  planB: true,
  planBSplit: false,
  equipoAgencia: true,
  receiverByUserId: new Map([[943, "receptor"]]),
};
const oculta = (cambios: Partial<PilotoConfig> = {}, owner: number | null = 943, e = env()) =>
  ocultarMercadoPagoEnAgencia({ config: { ...base, ...cambios }, agenciaOwnerUserId: owner, env: e });

describe("botón «Pagar con Mercado Pago» en álbumes de agencia", () => {
  it("no se ofrece mientras no reparta entre el equipo", () => assert.equal(oculta(), true));
  it("los álbumes que no son de agencia siguen igual", () => assert.equal(oculta({}, null), false));
  it("vuelve solo cuando el botón reparte", () => assert.equal(oculta({ planBSplit: true }), false));
  it("se ofrece si la tarjeta no puede cobrar: es la única salida", () => {
    assert.equal(oculta({ enabled: false }), false);
    assert.equal(oculta({ publicKey: null }), false);
    assert.equal(oculta({ receiverByUserId: new Map() }), false);
  });
  it("se ofrece si la tarjeta tampoco reparte entre el equipo", () =>
    assert.equal(oculta({ equipoAgencia: false }), false));
  it("se puede volver a mostrar con la variable de entorno", () => {
    assert.equal(oculta({}, 943, env({ [AGENCIA_CON_MERCADO_PAGO_FLAG]: "true" })), false);
    assert.equal(oculta({}, 943, env({ [AGENCIA_CON_MERCADO_PAGO_FLAG]: "no" })), true);
  });
});
