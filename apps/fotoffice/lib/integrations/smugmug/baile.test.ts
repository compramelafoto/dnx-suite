import { describe, expect, it } from "vitest";
import {
  URL_AUTORIZAR,
  URL_TOKEN_DEFINITIVO,
  URL_TOKEN_TEMPORAL,
  pedirTokenDefinitivo,
  pedirTokenTemporal,
  urlParaAutorizar,
} from "./baile";

const APP = { consumerKey: "clave-de-la-app", consumerSecret: "secreto-de-la-app" };

function respuesta(cuerpo: string, estado = 200): Response {
  return new Response(cuerpo, { status: estado });
}

describe("pedirTokenTemporal", () => {
  it("firma en el encabezado Authorization y nunca en la dirección", async () => {
    let visto: { url: string; init?: RequestInit } | null = null;
    const r = await pedirTokenTemporal(
      { ...APP, callback: "https://fotoffice.com/api/integrations/smugmug/callback" },
      {
        fetch: async (url, init) => {
          visto = { url, init };
          return respuesta("oauth_token=temporal&oauth_token_secret=secreto&oauth_callback_confirmed=true");
        },
      },
    );

    expect(r.ok).toBe(true);
    expect(visto!.url).toBe(URL_TOKEN_TEMPORAL);
    expect(visto!.url).not.toContain("oauth_");
    const auth = new Headers(visto!.init?.headers).get("Authorization") ?? "";
    expect(auth.startsWith("OAuth ")).toBe(true);
    expect(auth).toContain('oauth_signature_method="HMAC-SHA1"');
    expect(auth).toContain(
      'oauth_callback="https%3A%2F%2Ffotoffice.com%2Fapi%2Fintegrations%2Fsmugmug%2Fcallback"',
    );
  });

  it("devuelve el token temporal y su secreto", async () => {
    const r = await pedirTokenTemporal(
      { ...APP, callback: "https://fotoffice.com/x" },
      {
        fetch: async () =>
          respuesta("oauth_token=abc&oauth_token_secret=xyz&oauth_callback_confirmed=true"),
      },
    );
    expect(r).toEqual({ ok: true, token: "abc", tokenSecret: "xyz" });
  });

  it("avisa cuando SmugMug contesta mal", async () => {
    const r = await pedirTokenTemporal(
      { ...APP, callback: "https://fotoffice.com/x" },
      { fetch: async () => respuesta("Unauthorized", 401) },
    );
    expect(r).toEqual({ ok: false, motivo: "SIN_PERMISO" });
  });

  it("avisa cuando la respuesta viene sin token", async () => {
    const r = await pedirTokenTemporal(
      { ...APP, callback: "https://fotoffice.com/x" },
      { fetch: async () => respuesta("oauth_callback_confirmed=true") },
    );
    expect(r).toEqual({ ok: false, motivo: "RESPUESTA_RARA" });
  });

  it("avisa cuando no hay conexión", async () => {
    const r = await pedirTokenTemporal(
      { ...APP, callback: "https://fotoffice.com/x" },
      {
        fetch: async () => {
          throw new Error("sin red");
        },
      },
    );
    expect(r).toEqual({ ok: false, motivo: "SIN_CONEXION" });
  });
});

describe("urlParaAutorizar", () => {
  it("pide acceso completo y permiso de modificar", () => {
    const url = new URL(urlParaAutorizar("temporal"));
    expect(`${url.origin}${url.pathname}`).toBe(URL_AUTORIZAR);
    expect(url.searchParams.get("oauth_token")).toBe("temporal");
    // `Modify` hace falta para reemplazar imágenes; `Add` alcanza sólo para agregar.
    expect(url.searchParams.get("Access")).toBe("Full");
    expect(url.searchParams.get("Permissions")).toBe("Modify");
  });
});

describe("pedirTokenDefinitivo", () => {
  it("manda el verificador y el token temporal firmados en el encabezado", async () => {
    let auth = "";
    let direccion = "";
    const r = await pedirTokenDefinitivo(
      { ...APP, token: "temporal", tokenSecret: "secreto-temporal", verifier: "123456" },
      {
        fetch: async (url, init) => {
          direccion = url;
          auth = new Headers(init?.headers).get("Authorization") ?? "";
          return respuesta("oauth_token=definitivo&oauth_token_secret=secreto-definitivo");
        },
      },
    );

    expect(direccion).toBe(URL_TOKEN_DEFINITIVO);
    expect(direccion).not.toContain("oauth_");
    expect(auth).toContain('oauth_verifier="123456"');
    expect(auth).toContain('oauth_token="temporal"');
    expect(r).toEqual({ ok: true, token: "definitivo", tokenSecret: "secreto-definitivo" });
  });

  it("avisa cuando el verificador no sirve", async () => {
    const r = await pedirTokenDefinitivo(
      { ...APP, token: "t", tokenSecret: "s", verifier: "mal" },
      { fetch: async () => respuesta("", 401) },
    );
    expect(r).toEqual({ ok: false, motivo: "SIN_PERMISO" });
  });
});
