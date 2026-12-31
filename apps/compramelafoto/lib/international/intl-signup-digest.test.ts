import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  armarAvisoRegistros,
  claveAvisoDelDia,
  enviarAvisoRegistrosIntl,
  mensajeParaRegistro,
  whatsappDeRegistro,
  type AvisoDeps,
  type RegistroIntl,
} from "./intl-signup-digest";

const base: RegistroIntl = {
  id: 1,
  name: "Pablo Fernández",
  email: "pablo@x.com",
  countryCode: "UY",
  whatsapp: "+59899123456",
  phone: null,
  createdAt: new Date("2026-12-14T02:00:00.000Z"),
  tieneMpPropio: false,
  albumes: 0,
};

describe("whatsappDeRegistro", () => {
  it("usa el WhatsApp guardado, o el teléfono viejo si sirve", () => {
    assert.equal(whatsappDeRegistro(base), "+59899123456");
    assert.equal(whatsappDeRegistro({ countryCode: "UY", whatsapp: null, phone: "099 123 456" }), "+59899123456");
  });
  it("un número incompleto no da enlace", () => {
    assert.equal(whatsappDeRegistro({ countryCode: "UY", whatsapp: "09242213", phone: "09242213" }), null);
  });
});

describe("mensajeParaRegistro", () => {
  it("con Mercado Pago: país, moneda, pasos y adelanto (no regalo)", () => {
    const m = mensajeParaRegistro(base);
    assert.match(m, /¡Hola Pablo!/);
    assert.match(m, /Uruguay/);
    assert.match(m, /pesos uruguayos/);
    assert.match(m, /adelantamos 25 USD/);
    assert.doesNotMatch(m, /regalo/);
  });
  it("en países con PayPal avisa que todavía no se puede cobrar", () => {
    const m = mensajeParaRegistro({ name: "Juan", countryCode: "HN" });
    assert.match(m, /Honduras todavía no se puede cobrar/);
  });
});

describe("armarAvisoRegistros", () => {
  const sinWa = { ...base, id: 2, name: "Ana", whatsapp: null, countryCode: "HN", email: "ana@x.com" };
  const mail = armarAvisoRegistros([base, sinWa], "https://www.compramelafoto.com/admin/clf-internacional");
  it("cuenta los registros en el asunto", () => {
    assert.equal(mail.subject, "2 fotógrafos de otros países se registraron en ComprameLaFoto");
  });
  it("trae el botón de WhatsApp con el mensaje y avisa a quién no dejó número", () => {
    assert.match(mail.htmlBody, /wa\.me\/59899123456\?text=/);
    assert.match(mail.htmlBody, /No dejó WhatsApp/);
    assert.match(mail.htmlBody, /todavía no puede vender \(PayPal\)/);
  });
  it("muestra la hora argentina", () => {
    assert.match(mail.body, /13\/12.*23:00/);
  });
});

describe("enviarAvisoRegistrosIntl", () => {
  function deps(registros: RegistroIntl[], enviados: string[]): AvisoDeps {
    return {
      adminUrl: "https://x",
      buscarRegistros: async () => registros,
      encolar: async (m) => {
        enviados.push(`${m.to}|${m.idempotencyKey}`);
        return { queued: true };
      },
    };
  }
  const now = new Date("2026-12-14T03:00:00.000Z");

  it("sin registros no manda nada", async () => {
    const enviados: string[] = [];
    const res = await enviarAvisoRegistrosIntl({ now, recipients: ["a@x.com"] }, deps([], enviados));
    assert.deepEqual(res, { registros: 0, enviados: 0 });
    assert.deepEqual(enviados, []);
  });
  it("manda uno por destinatario, con clave del día", async () => {
    const enviados: string[] = [];
    await enviarAvisoRegistrosIntl({ now, recipients: ["A@x.com", "b@x.com"] }, deps([base], enviados));
    assert.deepEqual(enviados, [
      "A@x.com|clf-intl-registros-2026-12-14-a@x.com",
      "b@x.com|clf-intl-registros-2026-12-14-b@x.com",
    ]);
    assert.equal(claveAvisoDelDia(now), "clf-intl-registros-2026-12-14");
  });
});
