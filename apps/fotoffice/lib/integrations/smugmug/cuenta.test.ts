import { describe, expect, it } from "vitest";
import { albumPorDireccion, albumesDeCarpeta, carpetasDe, cuentaConectada, rutaDeCarpeta } from "./cuenta";

const CRED = {
  consumerKey: "clave-app",
  consumerSecret: "secreto-app",
  token: "token-cuenta",
  tokenSecret: "secreto-cuenta",
};

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado });
}

describe("rutaDeCarpeta", () => {
  it("la raíz de la cuenta es la carpeta del usuario", () => {
    expect(rutaDeCarpeta("fotopositiva", null)).toBe("/folder/user/fotopositiva");
  });

  it("una subcarpeta cuelga de ahí, venga con barra adelante o sin ella", () => {
    expect(rutaDeCarpeta("fotopositiva", "/ONGs/Banco")).toBe(
      "/folder/user/fotopositiva/ONGs/Banco",
    );
    expect(rutaDeCarpeta("fotopositiva", "ONGs/Banco/")).toBe(
      "/folder/user/fotopositiva/ONGs/Banco",
    );
  });

  it("codifica cada tramo sin comerse las barras", () => {
    expect(rutaDeCarpeta("foto positiva", "ONGs/Casa del niño")).toBe(
      "/folder/user/foto%20positiva/ONGs/Casa%20del%20ni%C3%B1o",
    );
  });
});

describe("cuentaConectada", () => {
  it("devuelve el apodo, que es con lo que se arman todas las rutas", async () => {
    let ruta = "";
    const r = await cuentaConectada(CRED, {
      fetch: async (url) => {
        ruta = url;
        return json({
          Response: {
            User: { NickName: "fotopositiva", Name: "Foto Positiva", WebUri: "https://fotopositiva.smugmug.com" },
          },
        });
      },
    });

    expect(ruta.endsWith("/api/v2!authuser")).toBe(true);
    expect(r).toEqual({
      ok: true,
      cuenta: {
        nickName: "fotopositiva",
        nombre: "Foto Positiva",
        webUri: "https://fotopositiva.smugmug.com",
      },
    });
  });

  it("sin apodo no hay cuenta usable", async () => {
    const r = await cuentaConectada(CRED, { fetch: async () => json({ Response: { User: {} } }) });
    expect(r).toEqual({ ok: false, motivo: "RESPUESTA_RARA", detalle: null });
  });

  it("pasa el motivo cuando la credencial dejó de valer", async () => {
    const r = await cuentaConectada(CRED, { fetch: async () => json({ Message: "no" }, 401) });
    expect(r).toEqual({ ok: false, motivo: "SIN_PERMISO", detalle: "no" });
  });
});

describe("carpetasDe", () => {
  const respuesta = {
    Response: {
      Folder: [
        {
          Name: "Banco de Alimentos",
          UrlName: "Banco-de-Alimentos",
          UrlPath: "/ONGs/Banco-de-Alimentos",
          Uri: "/api/v2/folder/user/fotopositiva/ONGs/Banco-de-Alimentos",
          WebUri: "https://fotopositiva.smugmug.com/ONGs/Banco-de-Alimentos",
          Privacy: "Unlisted",
        },
        { Name: "Sin ruta" },
      ],
      Pages: { Total: 2 },
    },
  };

  it("lista las carpetas hijas y descarta las que no tienen ruta", async () => {
    let ruta = "";
    const r = await carpetasDe("fotopositiva", "/ONGs", CRED, {
      fetch: async (url) => {
        ruta = url;
        return json(respuesta);
      },
    });

    expect(ruta).toContain("/folder/user/fotopositiva/ONGs!folders");
    expect(r.ok && r.carpetas).toEqual([
      {
        nombre: "Banco de Alimentos",
        urlPath: "/ONGs/Banco-de-Alimentos",
        uri: "/api/v2/folder/user/fotopositiva/ONGs/Banco-de-Alimentos",
        webUri: "https://fotopositiva.smugmug.com/ONGs/Banco-de-Alimentos",
        privacidad: "Unlisted",
      },
    ]);
  });

  it("una cuenta sin carpetas no es un error", async () => {
    const r = await carpetasDe("fotopositiva", null, CRED, {
      fetch: async () => json({ Response: {} }),
    });
    expect(r).toEqual({ ok: true, carpetas: [], hayMas: false });
  });

  it("avisa cuando hay más de las que trajo", async () => {
    const muchas = Array.from({ length: 200 }, (_, i) => ({
      Name: `C${i}`,
      UrlPath: `/C${i}`,
      Uri: `/api/v2/folder/user/fotopositiva/C${i}`,
    }));
    const r = await carpetasDe("fotopositiva", null, CRED, {
      fetch: async () => json({ Response: { Folder: muchas, Pages: { Total: 350 } } }),
    });
    expect(r.ok && r.hayMas).toBe(true);
  });
});

describe("albumesDeCarpeta", () => {
  it("lista los álbumes con su clave y cuántas fotos tienen", async () => {
    let ruta = "";
    const r = await albumesDeCarpeta("fotopositiva", "/ONGs/Banco", CRED, {
      fetch: async (url) => {
        ruta = url;
        return json({
          Response: {
            Album: [
              {
                AlbumKey: "AbCdEf",
                Name: "Colecta 2019",
                Uri: "/api/v2/album/AbCdEf",
                WebUri: "https://fotopositiva.smugmug.com/ONGs/Banco/Colecta-2019",
                UrlPath: "/ONGs/Banco/Colecta-2019",
                ImageCount: 142,
                Privacy: "Unlisted",
              },
              { Name: "Sin clave" },
            ],
            Pages: { Total: 2 },
          },
        });
      },
    });

    expect(ruta).toContain("/folder/user/fotopositiva/ONGs/Banco!albums");
    expect(r.ok && r.albumes).toEqual([
      {
        albumKey: "AbCdEf",
        nombre: "Colecta 2019",
        uri: "/api/v2/album/AbCdEf",
        webUri: "https://fotopositiva.smugmug.com/ONGs/Banco/Colecta-2019",
        urlPath: "/ONGs/Banco/Colecta-2019",
        cantidadDeFotos: 142,
        privacidad: "Unlisted",
        uploadKey: null,
      },
    ]);
  });

  it("una carpeta sin álbumes no es un error", async () => {
    const r = await albumesDeCarpeta("fotopositiva", "/vacia", CRED, {
      fetch: async () => json({ Response: {} }),
    });
    expect(r).toEqual({ ok: true, albumes: [], hayMas: false });
  });
});

describe("albumPorDireccion", () => {
  const DIRECCION = "https://fotopositiva.smugmug.com/Entregas/ALMA/20170918-Charla";

  it("le pide a SmugMug que resuelva la dirección pública y devuelve el álbum", async () => {
    let ruta = "";
    const r = await albumPorDireccion(DIRECCION, CRED, {
      fetch: async (url) => {
        ruta = url;
        return json({
          Response: {
            Locator: "Album",
            Album: { AlbumKey: "8r7jQC", Name: "Charla", Uri: "/api/v2/album/8r7jQC", ImageCount: 72 },
          },
        });
      },
    });
    expect(ruta).toContain("!weburilookup");
    expect(ruta).toContain(encodeURIComponent(DIRECCION));
    expect(r).toEqual({ ok: true, album: expect.objectContaining({ albumKey: "8r7jQC", cantidadDeFotos: 72 }) });
  });

  it("si la dirección es de una carpeta y no de un álbum, avisa que no existe ese álbum", async () => {
    const r = await albumPorDireccion(DIRECCION, CRED, {
      fetch: async () => json({ Response: { Locator: "Folder", Folder: { Name: "ALMA" } } }),
    });
    expect(r).toEqual({ ok: false, motivo: "NO_EXISTE", detalle: null });
  });

  it("una dirección que SmugMug no conoce es un álbum que no existe", async () => {
    const r = await albumPorDireccion(DIRECCION, CRED, {
      fetch: async () => json({ Code: 404, Message: "Not Found" }, 404),
    });
    expect(r.ok).toBe(false);
    expect((r as { motivo: string }).motivo).toBe("NO_EXISTE");
  });
});
