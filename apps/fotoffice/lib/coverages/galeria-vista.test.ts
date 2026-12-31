import { beforeEach, describe, expect, test } from "vitest";

import { limpiarCacheDeAlbumes, type DepsSmugmug } from "../smugmug/album";
import {
  etiquetaDeEstadoDeEntrega,
  vistaDeGaleria,
  type EntregaDeGaleria,
} from "./galeria-vista";

const MINIATURA = "https://photos.smugmug.com/photos/i-tGfPFZL/0/a8d59d17/Th/i-tGfPFZL.png";

const ALBUM = {
  Title: "Maratón solidaria 2026",
  WebUri: "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
  ImageCount: 2,
  Downloadable: true,
};

function fotos(cuantas: number) {
  return Array.from({ length: cuantas }, (_, i) => ({
    ImageKey: `i-foto${i + 1}`,
    Title: `Foto ${i + 1}`,
    ThumbnailUrl: MINIATURA,
    ArchivedUri: MINIATURA,
    OriginalWidth: 6000,
    OriginalHeight: 4000,
  }));
}

/** Responde el álbum y sus fotos según qué le pidan, y anota cada pedido. */
function depsNormales(cuantasTiene = 2): DepsSmugmug & { llamadas: string[] } {
  const llamadas: string[] = [];
  return {
    llamadas,
    apiKey: "clave-de-prueba",
    fetch: async (url: string) => {
      llamadas.push(url);
      const cuerpo = url.includes("!images")
        ? { Response: { AlbumImage: fotos(2), Pages: { Total: cuantasTiene } } }
        : { Response: { Album: { ...ALBUM, ImageCount: cuantasTiene } } };
      return new Response(JSON.stringify(cuerpo), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

function deps404(): DepsSmugmug & { llamadas: string[] } {
  const llamadas: string[] = [];
  return {
    llamadas,
    apiKey: "clave-de-prueba",
    fetch: async (url: string) => {
      llamadas.push(url);
      return new Response(JSON.stringify({ Code: 404 }), { status: 404 });
    },
  };
}

const CON_ALBUM: EntregaDeGaleria = {
  id: "ent-1",
  status: "APROBADO",
  url: "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
  externalAlbumUri: "/api/v2/album/AbCdEf",
  externalAlbumKey: "AbCdEf",
};

beforeEach(() => {
  limpiarCacheDeAlbumes();
});

describe("la página pedida se acota al álbum", () => {
  test("una página que no existe muestra la última, no una pantalla vacía", async () => {
    const v = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "GESTOR",
      pagina: 999,
      porPagina: 1,
      albumDeps: depsNormales(),
    });
    expect(v.tipo).toBe("GRILLA");
    expect(v.pagina?.fotos.length).toBeGreaterThan(0);
    // El álbum tiene dos fotos: con una por página, la última es la 2.
    expect(v.pagina?.pagina).toBe(2);
  });

  test("la página cero o negativa es la primera", async () => {
    const v = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "GESTOR",
      pagina: -5,
      albumDeps: depsNormales(),
    });
    expect(v.pagina?.pagina).toBe(1);
  });
});

describe("vistaDeGaleria", () => {
  test("una entrega sin externalAlbumUri muestra el enlace y no llama a SmugMug", async () => {
    const deps = depsNormales();
    const vista = await vistaDeGaleria({
      deliverable: {
        ...CON_ALBUM,
        url: "https://x.smugmug.com/a",
        externalAlbumUri: null,
        externalAlbumKey: null,
      },
      publico: "GESTOR",
      albumDeps: deps,
    });
    expect(vista.tipo).toBe("SOLO_ENLACE");
    expect(vista.url).toBe("https://x.smugmug.com/a");
    expect(deps.llamadas).toHaveLength(0);
  });

  test("si el enlace guardado es de la cuenta dada de baja, no se ofrece: se explica", async () => {
    // 30 entregas apuntan a `andrespreumayr.smugmug.com`, que ya no existe. Ofrecerlo mandaba a
    // la pantalla de error de SmugMug, que es de dónde salió el «la galería no existe».
    const deps = depsNormales();
    const vista = await vistaDeGaleria({
      deliverable: {
        ...CON_ALBUM,
        url: "https://andrespreumayr.smugmug.com/FotoPositiva-entregas/BAR-jul15/",
        externalAlbumUri: null,
        externalAlbumKey: null,
      },
      publico: "GESTOR",
      albumDeps: deps,
    });
    expect(vista.tipo).toBe("SOLO_ENLACE");
    expect(vista.url).toBeUndefined();
    expect(vista.texto).toContain("ya no existe");
    expect(deps.llamadas).toHaveLength(0);
  });

  test("si en el campo del enlace hay una frase, tampoco se ofrece", async () => {
    const vista = await vistaDeGaleria({
      deliverable: {
        ...CON_ALBUM,
        url: "se suspendió el mismo día - sin aviso previo",
        externalAlbumUri: null,
        externalAlbumKey: null,
      },
      publico: "GESTOR",
      albumDeps: depsNormales(),
    });
    expect(vista.tipo).toBe("SOLO_ENLACE");
    expect(vista.url).toBeUndefined();
    expect(vista.texto).toContain("no es una dirección");
  });

  test("sin enlace guardado, la ficha dice que no hay nada que abrir", async () => {
    const vista = await vistaDeGaleria({
      deliverable: { ...CON_ALBUM, url: null, externalAlbumUri: null, externalAlbumKey: null },
      publico: "GESTOR",
      albumDeps: depsNormales(),
    });
    expect(vista.tipo).toBe("SOLO_ENLACE");
    expect(vista.url).toBeUndefined();
    expect(vista.texto).toContain("no quedó guardado");
  });

  test("si el álbum no existe la ficha no rompe: muestra el aviso", async () => {
    const vista = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "GESTOR",
      albumDeps: deps404(),
    });
    expect(vista.tipo).toBe("AVISO");
    expect(vista.texto).toContain("no se pudo leer");
  });

  test("el aviso del álbum ilegible le dice al gestor que revise la privacidad", async () => {
    const vista = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "GESTOR",
      albumDeps: deps404(),
    });
    expect(vista.texto).toContain("SmugMug");
  });

  test("el voluntario no asignado no recibe los botones de administrar", async () => {
    const vista = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "VOLUNTARIO",
      albumDeps: depsNormales(),
    });
    expect(vista.permisos.administrar).toBe(false);
    expect(vista.tipo).toBe("GRILLA");
  });

  test("la grilla trae las fotos de la página y el total del álbum entero", async () => {
    const vista = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "GESTOR",
      albumDeps: depsNormales(),
    });
    expect(vista.tipo).toBe("GRILLA");
    expect(vista.pagina?.fotos).toHaveLength(2);
    expect(vista.pagina?.total).toBe(2);
    expect(vista.titulo).toBe("Maratón solidaria 2026");
  });

  test("urlDescargarTodas es la página del álbum en SmugMug", async () => {
    const vista = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "ONG",
      albumDeps: depsNormales(),
    });
    expect(vista.urlDescargarTodas).toBe(
      "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
    );
  });

  test("si el álbum no permite descargas, urlDescargarTodas es null", async () => {
    const vista = await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "ONG",
      albumPermiteDescargas: false,
      albumDeps: depsNormales(),
    });
    expect(vista.urlDescargarTodas).toBeNull();
    expect(vista.permisos.descargarTodo).toBe(false);
  });

  test("la entrega que volvió a OBSERVADO le cierra la puerta a la ONG sin anular nada", async () => {
    const deps = depsNormales();
    const vista = await vistaDeGaleria({
      deliverable: { ...CON_ALBUM, status: "OBSERVADO" },
      publico: "ONG",
      albumDeps: deps,
    });
    expect(vista.tipo).toBe("AVISO");
    expect(vista.permisos.ver).toBe(false);
    expect(vista.urlDescargarTodas).toBeNull();
    // Ni una foto sale a la red para alguien que no puede verlas.
    expect(deps.llamadas).toHaveLength(0);
  });

  test("al gestor la entrega en preparación se le ve igual", async () => {
    const vista = await vistaDeGaleria({
      deliverable: { ...CON_ALBUM, status: "EN_PREPARACION" },
      publico: "GESTOR",
      albumDeps: depsNormales(),
    });
    expect(vista.tipo).toBe("GRILLA");
    expect(vista.permisos.darAccesoAOng).toBe(false);
  });

  test("la clave del álbum se saca de la dirección cuando la columna está vacía", async () => {
    const deps = depsNormales();
    await vistaDeGaleria({
      deliverable: { ...CON_ALBUM, externalAlbumKey: null },
      publico: "GESTOR",
      albumDeps: deps,
    });
    expect(deps.llamadas.some((u) => u.includes("/album/AbCdEf"))).toBe(true);
  });

  test("cada estado tiene su nombre en español, sin mayúsculas de máquina", () => {
    expect(etiquetaDeEstadoDeEntrega("EN_PREPARACION")).toBe("En preparación");
    expect(etiquetaDeEstadoDeEntrega("OBSERVADO")).toBe("Con observaciones");
    expect(etiquetaDeEstadoDeEntrega("APROBADO")).toBe("Aprobada");
    expect(etiquetaDeEstadoDeEntrega("CERRADO")).toBe("Cerrada");
  });

  test("pide la página que le piden, no siempre la primera", async () => {
    // Un álbum de 200 fotos: con 50 por página, la 3 existe. (Con un álbum de dos fotos la
    // página 3 se acota a la última, que es lo que prueba el bloque de arriba.)
    const deps = depsNormales(200);
    await vistaDeGaleria({
      deliverable: CON_ALBUM,
      publico: "GESTOR",
      pagina: 3,
      porPagina: 50,
      albumDeps: deps,
    });
    // La página 3 de 50 arranca en la foto 101.
    expect(deps.llamadas.some((u) => u.includes("start=101"))).toBe(true);
  });
});
