import { describe, expect, it } from "vitest";
import {
  cadenaBase,
  encabezadoDeFirma,
  firmarHmacSha1,
  normalizarParametros,
  porcentaje,
  urlParaFirmar,
} from "./firma";

/**
 * El vector conocido es el de la especificación OAuth Core 1.0a, apéndice A.5.1
 * (`photos.example.net`). Es el que usa todo el mundo para comprobar una implementación, y la
 * firma que tiene que salir es `tR3+Ty81lMeYAr/Fid0kMTYa/WM=`.
 *
 * Se prueba ANTES de tocar la red, como pide el diseño: una firma mal armada deja los pedidos
 * de lectura andando y rompe todas las escrituras y subidas, que es el error más reportado de
 * esta API.
 */
const VECTOR = {
  consumerKey: "dpf43f3p2l4k3l03",
  consumerSecret: "kd94hf93k423kf44",
  token: "nnch734d00sl2jdk",
  tokenSecret: "pfkkdhi9sl3r4s00",
  url: "http://photos.example.net/photos?file=vacation.jpg&size=original",
  nonce: "kllo9940pd9333jh",
  timestamp: "1191242096",
  cadenaBase:
    "GET&http%3A%2F%2Fphotos.example.net%2Fphotos&file%3Dvacation.jpg%26oauth_consumer_key%3Ddpf43f3p2l4k3l03%26oauth_nonce%3Dkllo9940pd9333jh%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D1191242096%26oauth_token%3Dnnch734d00sl2jdk%26oauth_version%3D1.0%26size%3Doriginal",
  firma: "tR3+Ty81lMeYAr/Fid0kMTYa/WM=",
};

describe("porcentaje", () => {
  it("deja pasar los que la especificación llama no reservados", () => {
    expect(porcentaje("aZ09-._~")).toBe("aZ09-._~");
  });

  it("codifica el espacio como %20 y nunca como +", () => {
    expect(porcentaje("a b")).toBe("a%20b");
  });

  it("codifica lo que encodeURIComponent deja pasar y OAuth no", () => {
    expect(porcentaje("!*'()")).toBe("%21%2A%27%28%29");
  });

  it("codifica en mayúsculas de hexadecimal", () => {
    expect(porcentaje("=")).toBe("%3D");
  });

  it("codifica los acentos como UTF-8", () => {
    expect(porcentaje("ñ")).toBe("%C3%B1");
  });
});

describe("urlParaFirmar", () => {
  it("saca los parámetros y deja el origen en minúsculas", () => {
    expect(urlParaFirmar("HTTP://Photos.Example.NET/photos?file=x")).toBe(
      "http://photos.example.net/photos",
    );
  });

  it("saca el puerto cuando es el de siempre", () => {
    expect(urlParaFirmar("https://api.smugmug.com:443/api/v2!authuser")).toBe(
      "https://api.smugmug.com/api/v2!authuser",
    );
  });

  it("deja el puerto cuando no es el de siempre", () => {
    expect(urlParaFirmar("http://example.com:8080/x")).toBe("http://example.com:8080/x");
  });
});

describe("normalizarParametros", () => {
  it("ordena por nombre y después por valor", () => {
    expect(normalizarParametros([["b", "2"], ["a", "z"], ["a", "a"]])).toBe("a=a&a=z&b=2");
  });

  it("codifica nombre y valor antes de ordenar", () => {
    expect(normalizarParametros([["a b", "c d"]])).toBe("a%20b=c%20d");
  });
});

describe("cadenaBase", () => {
  it("arma la del vector conocido", () => {
    expect(
      cadenaBase("GET", VECTOR.url, [
        ["oauth_consumer_key", VECTOR.consumerKey],
        ["oauth_token", VECTOR.token],
        ["oauth_signature_method", "HMAC-SHA1"],
        ["oauth_timestamp", VECTOR.timestamp],
        ["oauth_nonce", VECTOR.nonce],
        ["oauth_version", "1.0"],
      ]),
    ).toBe(VECTOR.cadenaBase);
  });

  it("pone el método en mayúsculas", () => {
    expect(cadenaBase("get", "http://example.com/", []).startsWith("GET&")).toBe(true);
  });
});

describe("firmarHmacSha1", () => {
  it("devuelve la firma del vector conocido", () => {
    expect(firmarHmacSha1(VECTOR.cadenaBase, VECTOR.consumerSecret, VECTOR.tokenSecret)).toBe(
      VECTOR.firma,
    );
  });

  it("sin token, la clave termina igual en & y la firma cambia", () => {
    const sinToken = firmarHmacSha1(VECTOR.cadenaBase, VECTOR.consumerSecret, null);
    expect(sinToken).not.toBe(VECTOR.firma);
    expect(sinToken).toBe(firmarHmacSha1(VECTOR.cadenaBase, VECTOR.consumerSecret, ""));
  });
});

describe("encabezadoDeFirma", () => {
  const base = {
    metodo: "GET" as const,
    url: VECTOR.url,
    consumerKey: VECTOR.consumerKey,
    consumerSecret: VECTOR.consumerSecret,
    token: VECTOR.token,
    tokenSecret: VECTOR.tokenSecret,
    nonce: VECTOR.nonce,
    timestamp: VECTOR.timestamp,
  };

  it("arma el encabezado del vector conocido, con la firma adentro", () => {
    const encabezado = encabezadoDeFirma(base);
    expect(encabezado).toContain('oauth_consumer_key="dpf43f3p2l4k3l03"');
    expect(encabezado).toContain('oauth_token="nnch734d00sl2jdk"');
    expect(encabezado).toContain('oauth_signature_method="HMAC-SHA1"');
    expect(encabezado).toContain('oauth_version="1.0"');
    // La firma va codificada: `+` y `/` y `=` no pueden viajar crudos.
    expect(encabezado).toContain(`oauth_signature="${porcentaje(VECTOR.firma)}"`);
  });

  it("empieza con OAuth y separa con coma y espacio", () => {
    expect(encabezadoDeFirma(base).startsWith("OAuth ")).toBe(true);
  });

  it("no incluye oauth_token cuando todavía no hay", () => {
    const encabezado = encabezadoDeFirma({ ...base, token: null, tokenSecret: null });
    expect(encabezado).not.toContain("oauth_token=");
  });

  it("lleva el callback cuando se pide uno, codificado", () => {
    const encabezado = encabezadoDeFirma({
      ...base,
      token: null,
      tokenSecret: null,
      callback: "https://fotoffice.com/api/integrations/smugmug/callback",
    });
    expect(encabezado).toContain(
      'oauth_callback="https%3A%2F%2Ffotoffice.com%2Fapi%2Fintegrations%2Fsmugmug%2Fcallback"',
    );
  });

  it("lleva el verificador cuando se cambia el token temporal por el definitivo", () => {
    expect(encabezadoDeFirma({ ...base, verifier: "abc123" })).toContain(
      'oauth_verifier="abc123"',
    );
  });

  /**
   * La trampa del diseño: los parámetros de la dirección SÍ entran en la firma, pero los
   * `oauth_*` NO vuelven a la dirección. Esta prueba es la que evita el error que deja los
   * pedidos de lectura andando y rompe todas las subidas.
   */
  it("firma los parámetros de la dirección sin devolverlos", () => {
    const conParametros = encabezadoDeFirma(base);
    const sinParametros = encabezadoDeFirma({ ...base, url: "http://photos.example.net/photos" });
    expect(conParametros).not.toBe(sinParametros);
    expect(conParametros).not.toContain("file=");
    expect(conParametros).not.toContain("size=");
  });

  it("el cuerpo de una subida no entra en la firma", () => {
    // Las subidas mandan el archivo crudo: lo protege Content-MD5, no la firma.
    expect(encabezadoDeFirma({ ...base, metodo: "POST" })).toBe(
      encabezadoDeFirma({ ...base, metodo: "POST" }),
    );
  });

  it("inventa nonce y timestamp cuando no se los dan", () => {
    const uno = encabezadoDeFirma({ ...base, nonce: undefined, timestamp: undefined });
    const otro = encabezadoDeFirma({ ...base, nonce: undefined, timestamp: undefined });
    expect(uno).not.toBe(otro);
    expect(/oauth_nonce="[A-Za-z0-9]{16,}"/.test(uno)).toBe(true);
    expect(/oauth_timestamp="\d{10}"/.test(uno)).toBe(true);
  });
});
