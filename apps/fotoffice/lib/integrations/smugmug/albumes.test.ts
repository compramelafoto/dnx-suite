import { describe, expect, it } from "vitest";
import {
  borrarAlbumVacio,
  crearAlbum,
  crearCarpeta,
  leerAlbum,
  ponerClaveDeSubida,
} from "./albumes";

const CRED = {
  consumerKey: "clave-app",
  consumerSecret: "secreto-app",
  token: "token-cuenta",
  tokenSecret: "secreto-cuenta",
};

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado });
}

const ALBUM_CREADO = {
  Response: {
    Album: {
      AlbumKey: "AbCdEf",
      Name: "Jornada de salud — 15/03/2026",
      Uri: "/api/v2/album/AbCdEf",
      WebUri: "https://fotopositiva.smugmug.com/ONGs/Banco/Jornada",
      UrlPath: "/ONGs/Banco/Jornada",
      ImageCount: 0,
      Privacy: "Unlisted",
    },
  },
};

describe("crearCarpeta", () => {
  it("crea la carpeta de una ONG adentro de la carpeta que se le indique", async () => {
    const pedidos: { url: string; cuerpo: unknown }[] = [];
    const r = await crearCarpeta(
      {
        nickName: "fotopositiva",
        dentroDe: "/ONGs",
        nombre: "Casa del Niño",
        privacidad: "Unlisted",
      },
      CRED,
      {
        fetch: async (url, init) => {
          pedidos.push({ url, cuerpo: JSON.parse(String(init?.body ?? "null")) });
          return json({
            Response: {
              Folder: {
                Name: "Casa del Niño",
                UrlPath: "/ONGs/Casa-del-Nino",
                Uri: "/api/v2/folder/user/fotopositiva/ONGs/Casa-del-Nino",
                Privacy: "Unlisted",
              },
            },
          });
        },
      },
    );

    expect(pedidos[0]!.url).toContain("/folder/user/fotopositiva/ONGs!folders");
    expect(pedidos[0]!.cuerpo).toEqual({
      Name: "Casa del Niño",
      UrlName: "Casa-del-Nino",
      Privacy: "Unlisted",
    });
    expect(r.ok && r.carpeta.urlPath).toBe("/ONGs/Casa-del-Nino");
  });

  it("si el nombre de la dirección ya existe, prueba con un número al final", async () => {
    const nombres: string[] = [];
    const r = await crearCarpeta(
      { nickName: "fotopositiva", dentroDe: null, nombre: "Casa del Niño", privacidad: null },
      CRED,
      {
        fetch: async (_u, init) => {
          const cuerpo = JSON.parse(String(init?.body ?? "{}")) as { UrlName: string };
          nombres.push(cuerpo.UrlName);
          if (nombres.length < 3) return json({ Message: "ya existe" }, 409);
          return json({
            Response: {
              Folder: { Name: "Casa del Niño", UrlPath: "/Casa-del-Nino-3", Uri: "/api/v2/folder/user/fotopositiva/Casa-del-Nino-3" },
            },
          });
        },
      },
    );

    expect(nombres).toEqual(["Casa-del-Nino", "Casa-del-Nino-2", "Casa-del-Nino-3"]);
    expect(r.ok).toBe(true);
  });

  it("no reintenta cuando el motivo no es un nombre repetido", async () => {
    let llamadas = 0;
    const r = await crearCarpeta(
      { nickName: "fotopositiva", dentroDe: null, nombre: "X", privacidad: null },
      CRED,
      {
        fetch: async () => {
          llamadas += 1;
          return json({ Message: "no" }, 401);
        },
      },
    );
    expect(llamadas).toBe(1);
    expect(r).toEqual({ ok: false, motivo: "SIN_PERMISO", detalle: "no" });
  });
});

describe("crearAlbum", () => {
  it("lo crea en la carpeta de la ONG, heredando su privacidad", async () => {
    let url = "";
    let cuerpo: unknown = null;
    const r = await crearAlbum(
      {
        nickName: "fotopositiva",
        enCarpeta: "/ONGs/Banco",
        nombre: "Jornada de salud — 15/03/2026",
        privacidad: "Unlisted",
      },
      CRED,
      {
        fetch: async (u, init) => {
          url = u;
          cuerpo = JSON.parse(String(init?.body ?? "null"));
          return json(ALBUM_CREADO);
        },
      },
    );

    expect(url).toContain("/folder/user/fotopositiva/ONGs/Banco!albums");
    expect(cuerpo).toEqual({
      Name: "Jornada de salud — 15/03/2026",
      UrlName: "Jornada-de-salud-15-03-2026",
      Privacy: "Unlisted",
    });
    expect(r.ok && r.album).toEqual({
      albumKey: "AbCdEf",
      nombre: "Jornada de salud — 15/03/2026",
      uri: "/api/v2/album/AbCdEf",
      webUri: "https://fotopositiva.smugmug.com/ONGs/Banco/Jornada",
      urlPath: "/ONGs/Banco/Jornada",
      cantidadDeFotos: 0,
      privacidad: "Unlisted",
      uploadKey: null,
    });
  });

  it("sin privacidad de la carpeta, no manda ninguna: la hereda SmugMug", async () => {
    let cuerpo: Record<string, unknown> = {};
    await crearAlbum(
      { nickName: "fotopositiva", enCarpeta: "/ONGs/Banco", nombre: "X", privacidad: null },
      CRED,
      {
        fetch: async (_u, init) => {
          cuerpo = JSON.parse(String(init?.body ?? "{}"));
          return json(ALBUM_CREADO);
        },
      },
    );
    expect("Privacy" in cuerpo).toBe(false);
  });

  it("si el nombre de la dirección ya existe, prueba con un número al final", async () => {
    const nombres: string[] = [];
    await crearAlbum(
      { nickName: "fotopositiva", enCarpeta: "/x", nombre: "Colecta", privacidad: null },
      CRED,
      {
        fetch: async (_u, init) => {
          nombres.push((JSON.parse(String(init?.body ?? "{}")) as { UrlName: string }).UrlName);
          return nombres.length < 2 ? json({ Message: "ya existe" }, 409) : json(ALBUM_CREADO);
        },
      },
    );
    expect(nombres).toEqual(["Colecta", "Colecta-2"]);
  });

  it("se rinde después de unos cuantos intentos, sin quedarse en círculos", async () => {
    let llamadas = 0;
    const r = await crearAlbum(
      { nickName: "fotopositiva", enCarpeta: "/x", nombre: "Colecta", privacidad: null },
      CRED,
      {
        fetch: async () => {
          llamadas += 1;
          return json({ Message: "ya existe" }, 409);
        },
      },
    );
    expect(llamadas).toBeLessThanOrEqual(6);
    expect(r.ok).toBe(false);
  });
});

describe("leerAlbum", () => {
  it("trae cuántas fotos tiene hoy, según SmugMug", async () => {
    const r = await leerAlbum("AbCdEf", CRED, {
      fetch: async () => json({ Response: { Album: { AlbumKey: "AbCdEf", ImageCount: 7 } } }),
    });
    expect(r.ok && r.album.cantidadDeFotos).toBe(7);
  });
});

describe("borrarAlbumVacio", () => {
  it("pregunta primero cuántas fotos tiene y recién entonces borra", async () => {
    const pasos: string[] = [];
    const r = await borrarAlbumVacio("AbCdEf", CRED, {
      fetch: async (url, init) => {
        pasos.push(`${init?.method} ${url.split("/api/v2")[1]}`);
        if (init?.method === "GET") {
          return json({ Response: { Album: { AlbumKey: "AbCdEf", ImageCount: 0 } } });
        }
        return new Response(null, { status: 204 });
      },
    });

    expect(pasos).toEqual(["GET /album/AbCdEf", "DELETE /album/AbCdEf"]);
    expect(r).toEqual({ ok: true, borrado: true });
  });

  /** La tercera condición del diseño: alguien puede haber subido desde SmugMug. */
  it("con una foto adentro NO borra nada", async () => {
    const pasos: string[] = [];
    const r = await borrarAlbumVacio("AbCdEf", CRED, {
      fetch: async (url, init) => {
        pasos.push(String(init?.method));
        return json({ Response: { Album: { AlbumKey: "AbCdEf", ImageCount: 1 } } });
      },
    });

    expect(pasos).toEqual(["GET"]);
    expect(r).toEqual({
      ok: true,
      borrado: false,
      motivo: "TIENE_FOTOS",
      cantidadDeFotos: 1,
      webUri: null,
    });
  });

  /**
   * El aviso al gestor lleva el enlace al álbum: tiene que poder mirarlo antes de borrarlo a mano.
   * Si no viniera de acá habría que leer el álbum dos veces para lo mismo.
   */
  it("devuelve la dirección del álbum que quedó, para el aviso", async () => {
    const r = await borrarAlbumVacio("AbCdEf", CRED, {
      fetch: async () =>
        json({
          Response: {
            Album: {
              AlbumKey: "AbCdEf",
              ImageCount: 3,
              WebUri: "https://fotopositiva.smugmug.com/Colecta",
            },
          },
        }),
    });

    expect(r).toMatchObject({ webUri: "https://fotopositiva.smugmug.com/Colecta" });
  });

  it("un álbum que ya no está cuenta como borrado", async () => {
    const r = await borrarAlbumVacio("AbCdEf", CRED, {
      fetch: async () => json({ Message: "no existe" }, 404),
    });
    expect(r).toEqual({ ok: true, borrado: true });
  });

  it("si no se puede leer, no borra: el borrado no tiene vuelta atrás", async () => {
    const r = await borrarAlbumVacio("AbCdEf", CRED, {
      fetch: async () => json({ Message: "caído" }, 500),
    });
    expect(r).toEqual({ ok: false, motivo: "SIN_CONEXION", detalle: "caído" });
  });
});

describe("ponerClaveDeSubida", () => {
  it("le pone la clave al álbum y la devuelve", async () => {
    const pedidos: { metodo: string; url: string; cuerpo: unknown }[] = [];
    const r = await ponerClaveDeSubida("AbCdEf", "hola1234hola1234", CRED, {
      fetch: async (url, init) => {
        pedidos.push({
          metodo: String(init?.method),
          url: String(url),
          cuerpo: init?.body ? JSON.parse(String(init.body)) : null,
        });
        return json({ Response: { Album: { AlbumKey: "AbCdEf", UploadKey: "hola1234hola1234" } } });
      },
    });

    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].metodo).toBe("PATCH");
    expect(pedidos[0].url).toContain("/album/AbCdEf");
    expect(pedidos[0].cuerpo).toEqual({ UploadKey: "hola1234hola1234" });
    expect(r).toEqual({ ok: true, uploadKey: "hola1234hola1234" });
  });

  /**
   * Que SmugMug no deje poner la clave no puede voltear la creación del álbum: el álbum sirve
   * igual, sólo que el voluntario sube por donde subía antes. Por eso devuelve el fallo en vez de
   * tirar una excepción.
   */
  it("avisa el fallo sin romper cuando SmugMug lo rechaza", async () => {
    const r = await ponerClaveDeSubida("AbCdEf", "clave", CRED, {
      fetch: async () => json({ Message: "no" }, 400),
    });
    expect(r).toEqual({ ok: false, motivo: "RECHAZADO", detalle: "no" });
  });

  it("no manda nada si la clave viene vacía", async () => {
    let llamadas = 0;
    const r = await ponerClaveDeSubida("AbCdEf", "   ", CRED, {
      fetch: async () => {
        llamadas += 1;
        return json({});
      },
    });
    expect(llamadas).toBe(0);
    expect(r).toEqual({ ok: false, motivo: "RECHAZADO", detalle: null });
  });
});
