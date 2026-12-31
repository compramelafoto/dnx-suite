import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  COOKIE_EQUIPO,
  IGNORAR_TRAS_FALLA_MS,
  NO_ES_UN_SOBRE,
  debeIgnorarLectura,
  esChromeDeAndroid,
  esIphoneFueraDeLaApp,
  queHacerConElQr,
  DURACION_VINCULO_DIAS,
  MAX_CELULARES,
  VIDA_CODIGO_MIN,
  nombreDelCelular,
  notaDelEquipo,
  tipoDeQrEscaneado,
  tocaActualizarUso,
  vinculoVigente,
} from "./reglas";

const ahora = new Date("2026-12-17T12:00:00Z");
const min = (m: number) => new Date(ahora.getTime() + m * 60_000);

describe("constantes", () => {
  it("valores acordados", () => {
    assert.equal(DURACION_VINCULO_DIAS, 180);
    assert.equal(VIDA_CODIGO_MIN, 10);
    assert.equal(MAX_CELULARES, 10);
    assert.equal(COOKIE_EQUIPO, "equipo_cel");
  });
});

describe("nombreDelCelular", () => {
  it("recorta, rechaza vacío, no texto y más de 40", () => {
    assert.equal(nombreDelCelular("  Sabina "), "Sabina");
    assert.equal(nombreDelCelular(""), null);
    assert.equal(nombreDelCelular("   "), null);
    assert.equal(nombreDelCelular(42), null);
    assert.equal(nombreDelCelular(null), null);
    assert.equal(nombreDelCelular("a".repeat(41)), null);
    assert.equal(nombreDelCelular("a".repeat(40)), "a".repeat(40));
  });
});

describe("vinculoVigente", () => {
  const ok = { bajaAt: null, venceAt: min(60), tokenHash: "h" };
  it("vigente", () => assert.equal(vinculoVigente(ok, ahora), true));
  it("sin vencimiento sigue vigente", () => assert.equal(vinculoVigente({ ...ok, venceAt: null }, ahora), true));
  it("dado de baja", () => assert.equal(vinculoVigente({ ...ok, bajaAt: min(-5) }, ahora), false));
  it("vencido", () => assert.equal(vinculoVigente({ ...ok, venceAt: min(-1) }, ahora), false));
  it("sin token", () => assert.equal(vinculoVigente({ ...ok, tokenHash: null }, ahora), false));
});

describe("tocaActualizarUso", () => {
  it("nunca usado, 59 min, 61 min", () => {
    assert.equal(tocaActualizarUso(null, ahora), true);
    assert.equal(tocaActualizarUso(min(-59), ahora), false);
    assert.equal(tocaActualizarUso(min(-61), ahora), true);
  });
});

describe("notaDelEquipo", () => {
  it("arma la nota", () => {
    assert.equal(notaDelEquipo("Sabina"), "Listo para retirar (celular del equipo: Sabina)");
  });
});

describe("tipoDeQrEscaneado", () => {
  it("sobre", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://www.compramelafoto.com/q/abc"), { tipo: "SOBRE", codigo: "abc" });
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/q/abc?x=1"), { tipo: "SOBRE", codigo: "abc" });
  });
  it("vínculo", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://www.compramelafoto.com/equipo/vincular/XYZ"), { tipo: "VINCULO", codigo: "XYZ" });
  });
  it("rutas viejas de entrega son sobres", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/escolar/entrega/tok1"), { tipo: "SOBRE", codigo: "tok1" });
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/pedido/entrega/c2"), { tipo: "SOBRE", codigo: "c2" });
  });
  it("ruta relativa y mismo origen", () => {
    assert.deepEqual(tipoDeQrEscaneado("/q/abc"), { tipo: "SOBRE", codigo: "abc" });
    assert.deepEqual(tipoDeQrEscaneado("/equipo/vincular/XYZ"), { tipo: "VINCULO", codigo: "XYZ" });
    assert.deepEqual(tipoDeQrEscaneado("http://localhost:3000/q/abc", "http://localhost:3000"), { tipo: "SOBRE", codigo: "abc" });
    assert.deepEqual(tipoDeQrEscaneado("http://localhost:3000/q/abc"), { tipo: "OTRO" });
  });
  it("decodifica el código y rechaza vacío", () => {
    assert.deepEqual(tipoDeQrEscaneado("/q/a%20b"), { tipo: "SOBRE", codigo: "a b" });
    assert.deepEqual(tipoDeQrEscaneado("/q/"), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado("/q/%E0%A4%A"), { tipo: "OTRO" });
  });
  it("otros", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://otro.com/q/abc"), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado("hola"), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado(""), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/q/a/b"), { tipo: "OTRO" });
  });
});

describe("esIphoneFueraDeLaApp", () => {
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const IPAD = "Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  const ANDROID =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
  it("iPhone en Safari → true", () => assert.equal(esIphoneFueraDeLaApp(IPHONE, false), true));
  it("iPad en Safari → true", () => assert.equal(esIphoneFueraDeLaApp(IPAD, false), true));
  it("Android fuera de la app → false", () => assert.equal(esIphoneFueraDeLaApp(ANDROID, false), false));
  it("iPhone dentro de la app → false", () => assert.equal(esIphoneFueraDeLaApp(IPHONE, true), false));
  it("UA vacío → false", () => assert.equal(esIphoneFueraDeLaApp("", false), false));
});

describe("queHacerConElQr", () => {
  const origen = "https://www.compramelafoto.com";
  it("QR de otro sitio o texto: avisa y no abre nada", () => {
    assert.equal(NO_ES_UN_SOBRE, "Este QR no es de un sobre.");
    assert.deepEqual(queHacerConElQr("https://otro.com/q/abc", origen), { accion: "AVISAR", texto: NO_ES_UN_SOBRE });
    assert.deepEqual(queHacerConElQr("WIFI:S:casa;P:1234;;", origen), { accion: "AVISAR", texto: NO_ES_UN_SOBRE });
    assert.deepEqual(queHacerConElQr("https://www.compramelafoto.com/fotografo/pedidos", origen), {
      accion: "AVISAR",
      texto: NO_ES_UN_SOBRE,
    });
  });
  it("sobre y vínculo", () => {
    assert.deepEqual(queHacerConElQr(`${origen}/q/abc`, origen), { accion: "ABRIR_SOBRE", codigo: "abc" });
    assert.deepEqual(queHacerConElQr(`${origen}/equipo/vincular/XYZ`, origen), { accion: "VINCULAR", codigo: "XYZ" });
  });
});

describe("debeIgnorarLectura", () => {
  const t0 = 1_000_000;
  const ignorada = { texto: "https://www.compramelafoto.com/q/abc", hasta: t0 + IGNORAR_TRAS_FALLA_MS };
  it("ignora el mismo QR que falló durante ~3 s", () => {
    assert.equal(IGNORAR_TRAS_FALLA_MS, 3000);
    assert.equal(debeIgnorarLectura(ignorada, ignorada.texto, t0), true);
    assert.equal(debeIgnorarLectura(ignorada, ignorada.texto, t0 + 2999), true);
  });
  it("vuelve a leerlo pasado el plazo", () => {
    assert.equal(debeIgnorarLectura(ignorada, ignorada.texto, t0 + 3000), false);
  });
  it("otro QR o sin nada ignorado se lee", () => {
    assert.equal(debeIgnorarLectura(ignorada, "https://www.compramelafoto.com/q/otro", t0), false);
    assert.equal(debeIgnorarLectura(null, ignorada.texto, t0), false);
  });
});

describe("esChromeDeAndroid", () => {
  const CHROME =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
  it("Chrome de Android → true", () => assert.equal(esChromeDeAndroid(CHROME), true));
  it("Samsung Internet, Edge, Opera → false", () => {
    assert.equal(
      esChromeDeAndroid(
        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36",
      ),
      false,
    );
    assert.equal(esChromeDeAndroid(`${CHROME} EdgA/126.0.0.0`), false);
    assert.equal(esChromeDeAndroid(`${CHROME} OPR/80.0.0.0`), false);
  });
  it("WebView de Android (Instagram) → false", () => {
    assert.equal(
      esChromeDeAndroid(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 Instagram 330.0.0.38.92 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 600000000)",
      ),
      false,
    );
  });
  it("Firefox de Android, iPhone y escritorio → false", () => {
    assert.equal(esChromeDeAndroid("Mozilla/5.0 (Android 14; Mobile; rv:126.0) Gecko/126.0 Firefox/126.0"), false);
    assert.equal(
      esChromeDeAndroid("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1"),
      false,
    );
    assert.equal(
      esChromeDeAndroid("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"),
      false,
    );
  });
});
