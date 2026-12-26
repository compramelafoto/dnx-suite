import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BIENVENIDA_DESDE,
  armarCorreoBienvenidaIntl,
  idempotenciaBienvenida,
  paisDeBienvenida,
  saludoBienvenida,
} from "./intl-welcome-email";
import { enviarBienvenidasIntl, ventanaBienvenida, type BienvenidaDeps, type CandidatoBienvenida } from "./intl-welcome-send";

const HORA = 60 * 60 * 1000;
const AHORA = new Date("2026-12-20T15:00:00.000Z");

describe("paisDeBienvenida", () => {
  it("da país y moneda en los países con Mercado Pago propio", () => {
    assert.deepEqual(paisDeBienvenida("UY"), { pais: "Uruguay", moneda: "pesos uruguayos" });
    assert.deepEqual(paisDeBienvenida("pe"), { pais: "Perú", moneda: "soles" });
  });
  it("no manda en Argentina ni donde se cobra con PayPal", () => {
    assert.equal(paisDeBienvenida("AR"), null);
    assert.equal(paisDeBienvenida("HN"), null);
    assert.equal(paisDeBienvenida(null), null);
  });
});

describe("armarCorreoBienvenidaIntl", () => {
  const mail = armarCorreoBienvenidaIntl({
    saludo: saludoBienvenida("Ana <b>López"),
    pais: "México",
    moneda: "pesos mexicanos",
    bajaUrl: "https://www.compramelafoto.com/unsubscribe?token=abc",
  });
  it("lleva país, moneda, el botón de WhatsApp y el enlace de baja", () => {
    assert.match(mail.subject, /México/);
    assert.match(mail.htmlBody, /pesos mexicanos/);
    assert.match(mail.htmlBody, /wa\.me\/5493413748324/);
    assert.match(mail.htmlBody, /unsubscribe\?token=abc/);
    assert.match(mail.body, /unsubscribe\?token=abc/);
  });
  it("trae el marcador de diseño para que la cola no lo vuelva a envolver", () => {
    assert.match(mail.htmlBody, /<!--clf-email-layout-->/);
  });
  it("escapa el nombre y no deja marcadores sin reemplazar", () => {
    assert.match(mail.htmlBody, /Hola Ana:/);
    assert.doesNotMatch(mail.htmlBody, /\{\{|<b>López/);
  });
  it("presenta los 25 USD como adelanto que se devuelve, salvo la promoción de los primeros 50", () => {
    assert.match(mail.htmlBody, /adelant/);
    assert.match(mail.htmlBody, /devuelves el adelanto/);
    assert.match(mail.htmlBody, /primeros 50/);
    assert.doesNotMatch(mail.htmlBody, /🎁/);
  });
  it("sin nombre saluda igual", () => {
    assert.equal(saludoBienvenida(null), "Hola:");
  });
});

describe("armarCorreoBienvenidaIntl con Wompi", () => {
  const base = { saludo: "Hola:", bajaUrl: "https://www.compramelafoto.com/unsubscribe?token=abc" };
  it("Colombia con Wompi encendido menciona Wompi y Nequi", () => {
    const mail = armarCorreoBienvenidaIntl({ ...base, pais: "Colombia", moneda: "pesos colombianos", codigoPais: "CO", wompiHabilitado: true });
    assert.match(mail.htmlBody, /Wompi/);
    assert.match(mail.htmlBody, /Nequi/);
    assert.match(mail.body, /Wompi/);
    assert.match(mail.body, /Nequi/);
  });
  it("Colombia con Wompi apagado no lo menciona", () => {
    const mail = armarCorreoBienvenidaIntl({ ...base, pais: "Colombia", moneda: "pesos colombianos", codigoPais: "CO", wompiHabilitado: false });
    assert.doesNotMatch(mail.htmlBody, /Wompi|Nequi/);
    assert.doesNotMatch(mail.body, /Wompi|Nequi/);
  });
  it("Perú nunca menciona Wompi, aunque esté encendido", () => {
    const mail = armarCorreoBienvenidaIntl({ ...base, pais: "Perú", moneda: "soles", codigoPais: "PE", wompiHabilitado: true });
    assert.doesNotMatch(mail.htmlBody, /Wompi|Nequi/);
    assert.doesNotMatch(mail.body, /Wompi|Nequi/);
  });
});

describe("ventanaBienvenida", () => {
  it("toma registros de hace entre 24 horas y 7 días", () => {
    const { desde, hasta } = ventanaBienvenida(AHORA);
    assert.equal(hasta.getTime(), AHORA.getTime() - 24 * HORA);
    assert.equal(desde.getTime(), AHORA.getTime() - 7 * 24 * HORA);
  });
  it("nunca antes del arranque (los anteriores ya lo recibieron a mano)", () => {
    const { desde } = ventanaBienvenida(new Date("2026-12-14T12:00:00.000Z"));
    assert.equal(desde.getTime(), BIENVENIDA_DESDE.getTime());
  });
});

function deps(over: Partial<BienvenidaDeps> & { usuarios?: CandidatoBienvenida[]; ya?: string[]; enviados?: string[] } = {}): BienvenidaDeps {
  return {
    habilitado: true,
    baseUrl: "https://www.compramelafoto.com",
    buscarCandidatos: async () => over.usuarios ?? [],
    clavesYaEncoladas: async () => new Set(over.ya ?? []),
    tokenDeBaja: async (id) => `tok${id}`,
    encolar: async (m) => {
      over.enviados?.push(`${m.to}|${m.idempotencyKey}`);
      return { queued: true };
    },
    ...over,
  };
}

describe("enviarBienvenidasIntl", () => {
  const usuarios: CandidatoBienvenida[] = [
    { id: 1, email: "uy@x.com", name: "Pablo", countryCode: "UY" },
    { id: 2, email: "hn@x.com", name: "Juan", countryCode: "HN" },
    { id: 3, email: "co@x.com", name: "Jaime", countryCode: "CO" },
    { id: 4, email: " ", name: "Sin", countryCode: "CL" },
  ];

  it("encola solo a los de países con Mercado Pago que todavía no lo recibieron", async () => {
    const enviados: string[] = [];
    const res = await enviarBienvenidasIntl(
      { now: AHORA },
      deps({ usuarios, ya: [idempotenciaBienvenida(3)], enviados }),
    );
    assert.deepEqual(enviados, ["uy@x.com|clf-intl-bienvenida-1"]);
    assert.deepEqual(res, { candidatos: 1, encolados: 1, fallidos: 0 });
  });

  it("en prueba (dry) no encola nada", async () => {
    const enviados: string[] = [];
    const res = await enviarBienvenidasIntl({ now: AHORA, dryRun: true }, deps({ usuarios, enviados }));
    assert.deepEqual(enviados, []);
    assert.equal(res.candidatos, 2);
  });

  it("con la venta internacional apagada no hace nada", async () => {
    const enviados: string[] = [];
    await enviarBienvenidasIntl({ now: AHORA }, deps({ usuarios, enviados, habilitado: false }));
    assert.deepEqual(enviados, []);
  });

  it("si falla uno, sigue con los demás", async () => {
    const enviados: string[] = [];
    const res = await enviarBienvenidasIntl(
      { now: AHORA },
      deps({
        usuarios,
        enviados,
        tokenDeBaja: async (id) => {
          if (id === 1) throw new Error("base caída");
          return `tok${id}`;
        },
      }),
    );
    assert.deepEqual(enviados, ["co@x.com|clf-intl-bienvenida-3"]);
    assert.deepEqual(res, { candidatos: 2, encolados: 1, fallidos: 1 });
  });
});
