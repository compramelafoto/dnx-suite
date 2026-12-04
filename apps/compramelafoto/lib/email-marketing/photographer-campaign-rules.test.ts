import { test } from "node:test";
import assert from "node:assert/strict";
import {
  campaignFromName,
  campaignHealthBlock,
  campaignRefundMinor,
  nextCampaignAllowedAt,
  pricePerRecipient,
  renderCampaignEmail,
  selectRecipients,
  signUnsubscribe,
  spamReasons,
  validateCampaign,
  verifyUnsubscribe, renderCampaignTestEmail } from "./photographer-campaign-rules";

test("precio por destinatario: configurable, con valor por defecto", () => {
  assert.equal(pricePerRecipient(null, "ARS"), 3000);
  assert.equal(pricePerRecipient('{"ARS":5000,"USD":4}', "ARS"), 5000);
  assert.equal(pricePerRecipient('{"ARS":5000,"USD":4}', "USD"), 4);
  assert.equal(pricePerRecipient('{"ARS":-1}', "ARS"), 3000);
  assert.equal(pricePerRecipient("roto", "USD"), 3);
});

test("spam: palabras típicas, mayúsculas y exclamaciones", () => {
  assert.deepEqual(spamReasons("Sesión de fotos para tus 15", "Hola, este año armamos..."), []);
  assert.ok(spamReasons("ÚLTIMA OPORTUNIDAD DE FOTOS", "texto").length >= 2);
  assert.ok(spamReasons("Fotos!!", "hola").length >= 1);
  assert.ok(spamReasons("Promo", "Ganá dinero con criptomonedas").length >= 2);
});

test("valida asunto, texto y botón https", () => {
  assert.equal(validateCampaign({ subject: "Hola", body: "corto" }).ok, false);
  const bad = validateCampaign({ subject: "Fotos de egresados", body: "x".repeat(30), buttonUrl: "http://a.com", buttonLabel: "Ver" });
  assert.equal(bad.ok, false);
  const ok = validateCampaign({ subject: "  Fotos   de egresados ", body: "Hola familias, ya está el álbum.", buttonUrl: "https://compramelafoto.com/a/1", buttonLabel: "Ver álbum" });
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.campaign.subject, "Fotos de egresados");
});

test("una campaña por semana", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  assert.equal(nextCampaignAllowedAt(null, now), null);
  assert.equal(nextCampaignAllowedAt(new Date("2026-12-01T12:00:00Z"), now), null);
  assert.equal(nextCampaignAllowedAt(new Date("2026-12-05T12:00:00Z"), now)?.toISOString(), "2026-12-12T12:00:00.000Z");
});

test("destinatarios: sin repetidos y sin quien ya recibió 2 en 30 días (no se cobran)", () => {
  const r = selectRecipients(
    [
      { id: "1", email: "A@x.com" },
      { id: "2", email: "a@x.com" },
      { id: "3", email: "b@x.com" },
      { id: "4", email: "c@x.com" },
    ],
    ["b@x.com", "B@x.com", "c@x.com"],
  );
  assert.deepEqual(r.recipients.map((x) => x.email), ["a@x.com", "c@x.com"]);
  assert.equal(r.cappedOut, 1);
});

test("baja firmada: válida sólo para ese permiso", () => {
  const t = signUnsubscribe("cons1", "secreto");
  assert.equal(verifyUnsubscribe("cons1", t, "secreto"), true);
  assert.equal(verifyUnsubscribe("cons2", t, "secreto"), false);
  assert.equal(verifyUnsubscribe("cons1", "x", "secreto"), false);
});

test("el correo escapa el texto e incluye las dos bajas", () => {
  const { html, text } = renderCampaignEmail({
    photographerName: "Ana <Foto>",
    campaign: { subject: "s", body: "Hola <b>familia</b>\n\nSegundo", buttonLabel: "Ver", buttonUrl: "https://x.com/a?b=1&c=2" },
    unsubscribeUrl: "https://c.com/u1",
    unsubscribeAllUrl: "https://c.com/u2",
  });
  assert.ok(html.includes("&lt;b&gt;familia&lt;/b&gt;"));
  assert.ok(html.includes("https://x.com/a?b=1&amp;c=2"));
  assert.ok(html.includes("https://c.com/u1") && html.includes("https://c.com/u2"));
  assert.ok(text.includes("https://c.com/u2"));
  assert.equal(campaignFromName('Ana "Foto" <x>'), "Ana Foto x vía CompraMeLaFoto");
});

test("pausa por quejas (> 0,3 %) o rebotes (> 5 % con 20 envíos o más)", () => {
  assert.equal(campaignHealthBlock({ sent: 0, bounced: 0, complained: 0 }), null);
  assert.equal(campaignHealthBlock({ sent: 1000, bounced: 0, complained: 3 }), null);
  assert.ok(campaignHealthBlock({ sent: 1000, bounced: 0, complained: 4 }));
  assert.equal(campaignHealthBlock({ sent: 10, bounced: 3, complained: 0 }), null);
  assert.ok(campaignHealthBlock({ sent: 100, bounced: 6, complained: 0 }));
  assert.equal(campaignRefundMinor(3, 3000), 9000);
  assert.equal(campaignRefundMinor(-1, 3000), 0);
});

test("el correo de prueba avisa que es prueba y no lleva enlaces de baja reales", () => {
  const m = renderCampaignTestEmail({
    photographerName: "Estudio Luz",
    campaign: { subject: "Preventa de egresados", body: "Hola, abrimos la preventa de fotos.", buttonLabel: null, buttonUrl: null },
    homeUrl: "https://www.compramelafoto.com",
  });
  assert.equal(m.subject, "[Prueba] Preventa de egresados");
  assert.match(m.html, /Esto es una prueba de tu campaña/);
  assert.match(m.text, /No se descontaron créditos/);
  assert.doesNotMatch(m.html, /novedades\/baja/);
});
