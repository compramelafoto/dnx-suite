import { describe, expect, it } from "vitest";
import { llamarApi, BASE_API } from "./api";

const CRED = {
  consumerKey: "clave-app",
  consumerSecret: "secreto-app",
  token: "token-cuenta",
  tokenSecret: "secreto-cuenta",
};

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "Content-Type": "application/json" },
  });
}

describe("llamarApi", () => {
  it("firma en el encabezado y deja la dirección limpia", async () => {
    let url = "";
    let init: RequestInit | undefined;
    await llamarApi<{ Response: unknown }>(
      { metodo: "GET", ruta: "/album/AbCdEf" },
      CRED,
      {
        fetch: async (u, i) => {
          url = u;
          init = i;
          return json({ Response: {} });
        },
      },
    );

    expect(url).toBe(`${BASE_API}/album/AbCdEf`);
    expect(url).not.toContain("oauth_");
    expect(url).not.toContain("APIKey");
    const h = new Headers(init?.headers);
    expect((h.get("Authorization") ?? "").startsWith("OAuth ")).toBe(true);
    expect(h.get("Accept")).toBe("application/json");
  });

  it("firma también los parámetros que ya trae la ruta", async () => {
    let auth = "";
    const unaFirma = async (ruta: string) => {
      await llamarApi(
        { metodo: "GET", ruta },
        CRED,
        {
          // nonce y timestamp fijos: si no, cada llamada da otra firma y no se puede comparar
          nonce: "nonce-fijo",
          timestamp: "1700000000",
          fetch: async (_u, i) => {
            auth = new Headers(i?.headers).get("Authorization") ?? "";
            return json({ Response: {} });
          },
        },
      );
      return auth;
    };

    const con = await unaFirma("/album/AbCdEf!images?start=1&count=50");
    const sin = await unaFirma("/album/AbCdEf!images");
    expect(con).not.toBe(sin);
  });

  it("manda el cuerpo como JSON cuando escribe", async () => {
    let init: RequestInit | undefined;
    await llamarApi(
      { metodo: "POST", ruta: "/folder/user/fotopositiva!albums", cuerpo: { Name: "Prueba" } },
      CRED,
      {
        fetch: async (_u, i) => {
          init = i;
          return json({ Response: {} });
        },
      },
    );
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ Name: "Prueba" }));
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
  });

  it("devuelve el cuerpo cuando sale bien", async () => {
    const r = await llamarApi<{ Response: { Album: { AlbumKey: string } } }>(
      { metodo: "GET", ruta: "/album/AbCdEf" },
      CRED,
      { fetch: async () => json({ Response: { Album: { AlbumKey: "AbCdEf" } } }) },
    );
    expect(r).toEqual({ ok: true, cuerpo: { Response: { Album: { AlbumKey: "AbCdEf" } } } });
  });

  it("traduce los estados que importan", async () => {
    const casos: [number, string][] = [
      [404, "NO_EXISTE"],
      [401, "SIN_PERMISO"],
      [403, "SIN_PERMISO"],
      [409, "RECHAZADO"],
      [400, "RECHAZADO"],
      [500, "SIN_CONEXION"],
    ];
    for (const [estado, motivo] of casos) {
      const r = await llamarApi({ metodo: "GET", ruta: "/x" }, CRED, {
        fetch: async () => json({ Message: "no" }, estado),
      });
      expect(r).toEqual({ ok: false, motivo, detalle: "no" });
    }
  });

  it("no se cae cuando SmugMug contesta algo que no es JSON", async () => {
    const r = await llamarApi({ metodo: "GET", ruta: "/x" }, CRED, {
      fetch: async () => new Response("<html>caído</html>", { status: 200 }),
    });
    expect(r).toEqual({ ok: false, motivo: "RESPUESTA_RARA", detalle: null });
  });

  it("no se cae cuando no hay red", async () => {
    const r = await llamarApi({ metodo: "GET", ruta: "/x" }, CRED, {
      fetch: async () => {
        throw new Error("sin red");
      },
    });
    expect(r).toEqual({ ok: false, motivo: "SIN_CONEXION", detalle: null });
  });

  it("un borrado que contesta sin cuerpo cuenta como bien", async () => {
    const r = await llamarApi({ metodo: "DELETE", ruta: "/album/AbCdEf" }, CRED, {
      fetch: async () => new Response(null, { status: 204 }),
    });
    expect(r.ok).toBe(true);
  });
});
