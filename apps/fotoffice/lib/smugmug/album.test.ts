import { beforeEach, describe, expect, test } from "vitest";
import {
  datosDeAlbum,
  limpiarCacheDeAlbumes,
  tamanoDelCacheDeAlbumes,
  listarFotosDeAlbum,
  urlDeTamano,
  type DepsSmugmug,
} from "./album";

/** Una dirección real del CDN de Foto Positiva, comprobada el 09/12/2026. */
const MINIATURA = "https://photos.smugmug.com/photos/i-tGfPFZL/0/a8d59d17/Th/i-tGfPFZL.png";
const ORIGINAL_ESPERADO = "https://photos.smugmug.com/photos/i-tGfPFZL/0/a8d59d17/O/i-tGfPFZL.png";

function fotoCruda(n: number) {
  return {
    ImageKey: `i-foto${n}`,
    Title: `Foto ${n}`,
    ThumbnailUrl: MINIATURA,
    ArchivedUri: ORIGINAL_ESPERADO,
    OriginalWidth: 6000,
    OriginalHeight: 4000,
  };
}

function cuerpoConFotos(cuantas: number, total = cuantas) {
  return {
    Response: {
      AlbumImage: Array.from({ length: cuantas }, (_, i) => fotoCruda(i + 1)),
      Pages: { Total: total },
    },
  };
}

function respuesta(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "content-type": "application/json" },
  });
}

function depsCon(cuerpo: unknown, estado = 200): DepsSmugmug & { llamadas: string[] } {
  const llamadas: string[] = [];
  return {
    llamadas,
    apiKey: "clave-de-prueba",
    fetch: async (url: string) => {
      llamadas.push(url);
      return respuesta(cuerpo, estado);
    },
  };
}

beforeEach(() => {
  limpiarCacheDeAlbumes();
});

describe("listarFotosDeAlbum", () => {
  test("pide sólo una página, no el álbum entero", async () => {
    const deps = depsCon(cuerpoConFotos(50, 1386));
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    expect(deps.llamadas).toHaveLength(1);
    expect(deps.llamadas[0]).toContain("count=50");
  });

  test("un álbum de 1386 fotos devuelve el total y sólo la página pedida", async () => {
    const deps = depsCon(cuerpoConFotos(50, 1386));
    const r = await listarFotosDeAlbum("AbCdEf", { pagina: 2, porPagina: 50 }, deps);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.pagina.total).toBe(1386);
      expect(r.pagina.fotos).toHaveLength(50);
      expect(r.pagina.pagina).toBe(2);
    }
    // La página 2 arranca en la foto 51: `start` es de base 1 en SmugMug.
    expect(deps.llamadas[0]).toContain("start=51");
  });

  test("un álbum borrado devuelve NO_EXISTE, no una excepción", async () => {
    const deps = depsCon({ Message: "Not Found" }, 404);
    const r = await listarFotosDeAlbum("Borrado", { pagina: 1, porPagina: 50 }, deps);
    expect(r).toEqual({ ok: false, motivo: "NO_EXISTE" });
  });

  test("un álbum privado devuelve SIN_PERMISO", async () => {
    const deps = depsCon({ Message: "Unauthorized" }, 401);
    const r = await listarFotosDeAlbum("Privado", { pagina: 1, porPagina: 50 }, deps);
    expect(r).toEqual({ ok: false, motivo: "SIN_PERMISO" });
  });

  test("si SmugMug no responde devuelve SIN_CONEXION", async () => {
    const deps: DepsSmugmug = {
      apiKey: "clave-de-prueba",
      fetch: async () => {
        throw new Error("network down");
      },
    };
    const r = await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    expect(r).toEqual({ ok: false, motivo: "SIN_CONEXION" });
  });

  test("sin clave de API no sale a la red: devuelve SIN_PERMISO", async () => {
    const llamadas: string[] = [];
    const r = await listarFotosDeAlbum(
      "AbCdEf",
      { pagina: 1, porPagina: 50 },
      {
        apiKey: "",
        fetch: async (url: string) => {
          llamadas.push(url);
          return respuesta(cuerpoConFotos(1));
        },
      },
    );
    expect(r).toEqual({ ok: false, motivo: "SIN_PERMISO" });
    expect(llamadas).toHaveLength(0);
  });

  test("la foto liviana es X3Large y la original es el archivo subido", async () => {
    const deps = depsCon(cuerpoConFotos(1));
    const r = await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 1 }, deps);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.pagina.fotos[0].liviana).toContain("/X3/");
      expect(r.pagina.fotos[0].original).toBe(ORIGINAL_ESPERADO);
      expect(r.pagina.fotos[0].miniatura).toContain("/Th/");
      expect(r.pagina.fotos[0].imageKey).toBe("i-foto1");
      expect(r.pagina.fotos[0].ancho).toBe(6000);
    }
  });

  test("la segunda llamada seguida sale del caché", async () => {
    let veces = 0;
    const deps: DepsSmugmug = {
      apiKey: "clave-de-prueba",
      ahora: () => 1000,
      fetch: async () => {
        veces++;
        return respuesta(cuerpoConFotos(5));
      },
    };
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    expect(veces).toBe(1);
  });

  test("pasados cinco minutos el caché vence y vuelve a preguntar", async () => {
    let veces = 0;
    let reloj = 1000;
    const deps: DepsSmugmug = {
      apiKey: "clave-de-prueba",
      ahora: () => reloj,
      fetch: async () => {
        veces++;
        return respuesta(cuerpoConFotos(5));
      },
    };
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    reloj += 5 * 60 * 1000 + 1;
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    expect(veces).toBe(2);
  });

  test("el caché no mezcla páginas ni álbumes distintos", async () => {
    let veces = 0;
    const deps: DepsSmugmug = {
      apiKey: "clave-de-prueba",
      ahora: () => 1000,
      fetch: async () => {
        veces++;
        return respuesta(cuerpoConFotos(5, 500));
      },
    };
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    await listarFotosDeAlbum("AbCdEf", { pagina: 2, porPagina: 50 }, deps);
    await listarFotosDeAlbum("OtroAlb", { pagina: 1, porPagina: 50 }, deps);
    expect(veces).toBe(3);
  });

  test("una respuesta fallida no se guarda en el caché", async () => {
    let veces = 0;
    const deps: DepsSmugmug = {
      apiKey: "clave-de-prueba",
      ahora: () => 1000,
      fetch: async () => {
        veces++;
        return respuesta({ Message: "boom" }, 500);
      },
    };
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
    expect(veces).toBe(2);
  });
});

describe("urlDeTamano", () => {
  test("cambia el tramo del tamaño y deja el resto igual", () => {
    expect(urlDeTamano(MINIATURA, "X3")).toBe(
      "https://photos.smugmug.com/photos/i-tGfPFZL/0/a8d59d17/X3/i-tGfPFZL.png",
    );
    expect(urlDeTamano(MINIATURA, "O")).toBe(ORIGINAL_ESPERADO);
  });

  test("una dirección con otra forma vuelve sin tocar", () => {
    expect(urlDeTamano("https://ejemplo.com/foto.jpg", "X3")).toBe("https://ejemplo.com/foto.jpg");
  });
});

describe("datosDeAlbum", () => {
  const ALBUM = {
    Response: {
      Album: {
        Title: "Maratón solidaria 2026",
        WebUri: "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
        ImageCount: 1386,
        Downloadable: true,
      },
    },
  };

  test("trae el título, la dirección pública y que permite descargas", async () => {
    const deps = depsCon(ALBUM);
    const r = await datosDeAlbum("AbCdEf", deps);
    expect(r.ok && r.album).toEqual({
      titulo: "Maratón solidaria 2026",
      webUri: "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
      permiteDescargas: true,
      total: 1386,
    });
  });

  test("un álbum con las descargas apagadas lo dice", async () => {
    const deps = depsCon({ Response: { Album: { ...ALBUM.Response.Album, Downloadable: false } } });
    const r = await datosDeAlbum("AbCdEf", deps);
    expect(r.ok && r.album.permiteDescargas).toBe(false);
  });

  test("si SmugMug no manda el dato, se asume que permite: el botón se ve y nadie pierde nada", async () => {
    const deps = depsCon({ Response: { Album: { Title: "Sin el dato" } } });
    const r = await datosDeAlbum("AbCdEf", deps);
    expect(r.ok && r.album.permiteDescargas).toBe(true);
    expect(r.ok && r.album.webUri).toBe(null);
  });

  test("un álbum borrado vuelve NO_EXISTE", async () => {
    const deps = depsCon({ Code: 404 }, 404);
    const r = await datosDeAlbum("AbCdEf", deps);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.motivo).toBe("NO_EXISTE");
  });

  test("lo pide una sola vez: la segunda sale del caché", async () => {
    const deps = depsCon(ALBUM);
    await datosDeAlbum("AbCdEf", deps);
    await datosDeAlbum("AbCdEf", deps);
    expect(deps.llamadas).toHaveLength(1);
  });
});

describe("el caché no crece sin límite", () => {
  test("poda lo vencido cuando el mapa ya creció", async () => {
    // La página la elige quien mira (`?p=` en la dirección), sin tope: sin poda, cada número
    // distinto deja una entrada con hasta 50 fotos adentro para siempre. Este proyecto ya se
    // quedó sin memoria en Vercel una vez; no conviene estrenar un caché sin poda.
    let reloj = 0;
    const deps = { ...depsCon(cuerpoConFotos(50, 100000)), ahora: () => reloj };
    for (let i = 1; i <= 600; i++) {
      reloj += 10 * 60 * 1000; // más que los cinco minutos del caché
      await listarFotosDeAlbum("AbCdEf", { pagina: i, porPagina: 50 }, deps);
    }
    expect(tamanoDelCacheDeAlbumes()).toBeLessThan(600);
  });
});
