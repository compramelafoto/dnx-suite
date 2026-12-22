import { describe, expect, it } from "vitest";
import { claveDeLoQueEscribieron, loQueEscribieron, emparejarAlbum, type DepsDeEmparejar } from "./emparejar-album";

const ALBUM = {
  albumKey: "AbCdEf",
  nombre: "Colecta 2019",
  uri: "/api/v2/album/AbCdEf",
  webUri: "https://fotopositiva.smugmug.com/ONGs/Banco/Colecta-2019",
  urlPath: "/ONGs/Banco/Colecta-2019",
  cantidadDeFotos: 142,
  privacidad: "Unlisted",
  uploadKey: null,
};

function deps(sobre: Partial<DepsDeEmparejar> = {}): DepsDeEmparejar {
  return {
    leerAlbum: async () => ({ ok: true, album: ALBUM }),
    albumPorDireccion: async () => ({ ok: true, album: ALBUM }),
    guardar: async () => 1,
    anotar: async () => undefined,
    ...sobre,
  };
}

const CTX = { workspaceId: "w1", coverageId: "cv1", deliverableId: "d1", userId: 7, actorLabel: "Ana" };

describe("claveDeLoQueEscribieron", () => {
  it("acepta la clave pelada", () => {
    expect(claveDeLoQueEscribieron("AbCdEf")).toBe("AbCdEf");
  });

  it("acepta la dirección de la API, con o sin dominio", () => {
    expect(claveDeLoQueEscribieron("/api/v2/album/AbCdEf")).toBe("AbCdEf");
    expect(claveDeLoQueEscribieron("https://api.smugmug.com/api/v2/album/AbCdEf")).toBe("AbCdEf");
  });

  it("le saca los espacios de los costados", () => {
    expect(claveDeLoQueEscribieron("  AbCdEf  ")).toBe("AbCdEf");
  });

  /**
   * La dirección pública NO trae la clave adentro: hay que buscarla en el HTML de la página. Si
   * la aceptáramos, guardaríamos como clave un pedazo del nombre del álbum y la galería quedaría
   * rota sin que nadie entienda por qué.
   */
  it("no acepta la dirección pública de una galería", () => {
    expect(
      claveDeLoQueEscribieron("https://fotopositiva.smugmug.com/ONGs/Banco/Colecta-2019"),
    ).toBeNull();
  });

  it("no acepta cualquier cosa", () => {
    expect(claveDeLoQueEscribieron("")).toBeNull();
    expect(claveDeLoQueEscribieron("la galería de la colecta")).toBeNull();
    expect(claveDeLoQueEscribieron("Ab/Cd")).toBeNull();
  });
});

describe("emparejarAlbum", () => {
  it("guarda el álbum en la entrega, con su dirección de API y su clave", async () => {
    let guardado: unknown = null;
    const r = await emparejarAlbum(CTX, "AbCdEf", deps({
      guardar: async (datos) => {
        guardado = datos;
        return 1;
      },
    }));

    expect(r.ok).toBe(true);
    expect(r.ok && r.album.nombre).toBe("Colecta 2019");
    expect(guardado).toEqual({
      workspaceId: "w1",
      deliverableId: "d1",
      externalProvider: "SMUGMUG",
      externalAlbumUri: "/api/v2/album/AbCdEf",
      externalAlbumKey: "AbCdEf",
    });
  });

  it("deja anotado en el historial qué álbum se emparejó", async () => {
    let nota: string | null = null;
    await emparejarAlbum(CTX, "AbCdEf", deps({
      anotar: async (texto) => {
        nota = texto;
      },
    }));
    expect(nota).toContain("Colecta 2019");
    expect(nota).toContain("AbCdEf");
  });

  /** El control que importa: la clave viene de un campo del formulario. */
  it("no guarda un álbum que no está en la cuenta conectada", async () => {
    let guardo = false;
    const r = await emparejarAlbum(CTX, "Inventado", deps({
      leerAlbum: async () => ({ ok: false, motivo: "NO_EXISTE", detalle: null }),
      guardar: async () => {
        guardo = true;
        return 1;
      },
    }));

    expect(guardo).toBe(false);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toContain("no está");
  });

  it("sin clave no hace nada", async () => {
    const r = await emparejarAlbum(CTX, "  ", deps());
    expect(r.ok).toBe(false);
  });

  it("avisa cuando lo escrito no tiene forma de clave", async () => {
    const r = await emparejarAlbum(CTX, "la galería de la colecta", deps());
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toContain("clave");
  });

  it("si la entrega no era de esta institución, no se escribió nada", async () => {
    const r = await emparejarAlbum(CTX, "AbCdEf", deps({ guardar: async () => 0 }));
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toContain("encontró");
  });
});

describe("loQueEscribieron", () => {
  it("reconoce la clave pelada", () => {
    expect(loQueEscribieron("8r7jQC")).toEqual({ tipo: "clave", clave: "8r7jQC" });
  });

  it("reconoce la dirección de la API", () => {
    expect(loQueEscribieron("/api/v2/album/8r7jQC")).toEqual({ tipo: "clave", clave: "8r7jQC" });
  });

  it("reconoce la dirección pública de la galería, que es la que una persona copia del navegador", () => {
    const direccion = "https://fotopositiva.smugmug.com/Entregas/ALMA/20170918-Charla-Alzheimer";
    expect(loQueEscribieron(direccion)).toEqual({ tipo: "direccion", direccion });
  });

  it("le saca lo que viene pegado atrás de la dirección", () => {
    const r = loQueEscribieron("  https://fotopositiva.smugmug.com/Entregas/ALMA/algo?foo=1#x  ");
    expect(r).toEqual({ tipo: "direccion", direccion: "https://fotopositiva.smugmug.com/Entregas/ALMA/algo" });
  });

  it("no toma una dirección que no sea de SmugMug", () => {
    expect(loQueEscribieron("https://photos.google.com/share/AF1Qip")).toBeNull();
  });

  it("no se come un dominio que sólo termina parecido", () => {
    expect(loQueEscribieron("https://nosmugmug.com/Entregas/x")).toBeNull();
  });

  it("no toma cualquier cosa", () => {
    expect(loQueEscribieron("el álbum de la kermés")).toBeNull();
    expect(loQueEscribieron("   ")).toBeNull();
  });
});

describe("emparejarAlbum con la dirección pública", () => {
  it("se la hace resolver a SmugMug y guarda el álbum que vuelve", async () => {
    let pedida = "";
    let guardado: { externalAlbumKey?: string } = {};
    const r = await emparejarAlbum(CTX, "https://fotopositiva.smugmug.com/ONGs/Banco/Colecta-2019", deps({
      leerAlbum: async () => {
        throw new Error("con una dirección no se busca por clave");
      },
      albumPorDireccion: async (d) => {
        pedida = d;
        return { ok: true, album: ALBUM };
      },
      guardar: async (datos) => {
        guardado = datos;
        return 1;
      },
    }));
    expect(pedida).toBe("https://fotopositiva.smugmug.com/ONGs/Banco/Colecta-2019");
    expect(guardado.externalAlbumKey).toBe("AbCdEf");
    expect(r).toEqual({ ok: true, album: ALBUM });
  });

  it("si en esa dirección no hay ningún álbum, lo dice sin hablar de claves", async () => {
    const r = await emparejarAlbum(CTX, "https://fotopositiva.smugmug.com/ONGs/Banco", deps({
      albumPorDireccion: async () => ({ ok: false, motivo: "NO_EXISTE", detalle: null }),
    }));
    expect(r.ok).toBe(false);
    const error = (r as { error: string }).error;
    expect(error).toContain("En esa dirección no hay ningún álbum");
    // No se le habla de claves a quien pegó una dirección: no tiene ninguna clave que revisar.
    expect(error).not.toContain("clave");
  });
});
