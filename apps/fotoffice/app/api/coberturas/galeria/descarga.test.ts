import { beforeEach, describe, expect, test } from "vitest";

import {
  descargarFoto,
  rutasDeDescarga,
  type EntregaDeDescarga,
} from "@/lib/coverages/galeria-descarga";
import { vistaDeGaleria } from "@/lib/coverages/galeria-vista";
import { limpiarCacheDeAlbumes } from "@/lib/smugmug/album";

const BASE_CDN = "https://photos.smugmug.com/evento/i-abc/0/aBcDeF/Th/i-abc.jpg";
const ORIGINAL_ESPERADO = "https://photos.smugmug.com/evento/i-abc/0/aBcDeF/O/i-abc-O.jpg";
const LIVIANA_ESPERADA = "https://photos.smugmug.com/evento/i-abc/0/aBcDeF/X3/i-abc.jpg";

const FOTO = {
  ImageKey: "i-abc",
  Title: "La largada",
  ThumbnailUrl: BASE_CDN,
  ArchivedUri: ORIGINAL_ESPERADO,
  OriginalWidth: 4000,
  OriginalHeight: 3000,
};

function fetchDeSmugmug() {
  return async (url: string) => {
    if (url.includes("/album/ALB/image/i-abc-0")) {
      return new Response(JSON.stringify({ Response: { AlbumImage: FOTO } }), { status: 200 });
    }
    if (url.includes("/album/ALB/image/")) return new Response("no", { status: 404 });
    if (url.includes("/album/ALB")) {
      return new Response(
        JSON.stringify({ Response: { Album: { Title: "Maratón", ImageCount: 1 } } }),
        { status: 200 },
      );
    }
    return new Response("no", { status: 404 });
  };
}

const albumDeps = () => ({ fetch: fetchDeSmugmug(), apiKey: "k" });

// Con el tipo puesto: sin esto `status` se ensancha a `string` y el compilador de CI lo rechaza,
// aunque las pruebas pasen (vitest no chequea tipos).
const entrega = (
  campos: Partial<Pick<EntregaDeDescarga, "status" | "downloadSize">> = {},
): EntregaDeDescarga => ({
  id: "ent-1",
  status: "APROBADO",
  url: null,
  externalAlbumUri: "/api/v2/album/ALB",
  externalAlbumKey: "ALB",
  downloadSize: "LIVIANA",
  ...campos,
});

const base = () => ({
  deliverable: entrega(),
  imageKey: "i-abc",
  publico: "ONG" as const,
  albumDeps: albumDeps(),
});

beforeEach(() => {
  limpiarCacheDeAlbumes();
});

describe("descargarFoto", () => {
  test("sirve la liviana cuando el gestor eligió LIVIANA", async () => {
    const r = await descargarFoto({ ...base(), deliverable: entrega({ downloadSize: "LIVIANA" }) });
    expect(r.ok).toBe(true);
    expect(r.ok && r.urlPedida).toContain("/X3/");
    expect(r.ok && r.urlPedida).toBe(LIVIANA_ESPERADA);
  });

  test("sirve el original cuando el gestor eligió ORIGINAL", async () => {
    const r = await descargarFoto({ ...base(), deliverable: entrega({ downloadSize: "ORIGINAL" }) });
    expect(r.ok && r.urlPedida).toBe(ORIGINAL_ESPERADO);
  });

  test("un tamaño guardado que no se entiende sirve la liviana, no el original", async () => {
    const r = await descargarFoto({ ...base(), deliverable: entrega({ downloadSize: "XXL" }) });
    expect(r.ok && r.tamano).toBe("LIVIANA");
  });

  test("el archivo se llama como la foto, no como su clave", async () => {
    const r = await descargarFoto(base());
    expect(r.ok && r.nombreDeArchivo).toContain("largada");
    expect(r.ok && r.nombreDeArchivo.endsWith(".jpg")).toBe(true);
  });

  test("registra la descarga con el tamaño que se sirvió", async () => {
    const registradas: unknown[] = [];
    await descargarFoto({
      ...base(),
      accessId: "acc-1",
      workspaceId: "ws-1",
      registrar: async (i) => {
        registradas.push(i);
      },
    });
    expect(registradas[0]).toMatchObject({ imageKey: "i-abc", size: "LIVIANA", accessId: "acc-1" });
  });

  test("la descarga del equipo no se registra: el registro es de la organización", async () => {
    const registradas: unknown[] = [];
    await descargarFoto({
      ...base(),
      publico: "GESTOR",
      workspaceId: "ws-1",
      registrar: async (i) => {
        registradas.push(i);
      },
    });
    expect(registradas).toHaveLength(0);
  });

  test("una entrega que no se encontró no descarga", async () => {
    const r = await descargarFoto({ ...base(), deliverable: null });
    expect(r.ok).toBe(false);
  });

  test("la organización no descarga de una entrega que todavía no está aprobada", async () => {
    const r = await descargarFoto({
      ...base(),
      deliverable: entrega({ status: "EN_PREPARACION" }),
    });
    expect(r.ok).toBe(false);
  });

  test("el gestor sí descarga de una entrega que todavía no está aprobada", async () => {
    const r = await descargarFoto({
      ...base(),
      publico: "GESTOR",
      deliverable: entrega({ status: "EN_PREPARACION" }),
    });
    expect(r.ok).toBe(true);
  });

  test("una foto que no es de ese álbum no se descarga", async () => {
    const r = await descargarFoto({ ...base(), imageKey: "i-de-otro-album" });
    expect(r.ok).toBe(false);
  });

  test("una entrega sin álbum emparejado no descarga", async () => {
    const r = await descargarFoto({
      ...base(),
      deliverable: { ...entrega(), externalAlbumUri: null, externalAlbumKey: null },
    });
    expect(r.ok).toBe(false);
  });

  test("todos los casos que no descargan dicen lo mismo: no se cuenta cuál fue", async () => {
    const motivos = await Promise.all([
      descargarFoto({ ...base(), deliverable: null }),
      descargarFoto({ ...base(), imageKey: "i-de-otro-album" }),
      descargarFoto({ ...base(), deliverable: entrega({ status: "EN_PREPARACION" }) }),
    ]);
    const textos = new Set(motivos.map((m) => (m.ok ? "ok" : m.error)));
    expect(textos.size).toBe(1);
  });
});

describe("rutasDeDescarga", () => {
  const FOTOS = [
    { imageKey: "i-abc" },
    { imageKey: "i def" },
  ] as Parameters<typeof rutasDeDescarga>[0]["fotos"];

  test("arma una dirección por foto, lista para el navegador", () => {
    const r = rutasDeDescarga({ deliverableId: "ent-1", fotos: FOTOS });
    expect(r["i-abc"]).toBe("/api/coberturas/galeria/ent-1/foto/i-abc");
  });

  test("devuelve texto, no funciones: va de un componente de servidor a uno de cliente", () => {
    const r = rutasDeDescarga({ deliverableId: "ent-1", fotos: FOTOS });
    expect(Object.values(r).every((v) => typeof v === "string")).toBe(true);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });

  test("lleva la institución y el token cuando la pide la organización", () => {
    const r = rutasDeDescarga({
      deliverableId: "ent-1",
      fotos: FOTOS,
      acceso: { workspaceSlug: "foto-positiva", token: "ab/cd" },
    });
    expect(r["i-abc"]).toContain("ws=foto-positiva");
    expect(r["i-abc"]).toContain("t=ab%2Fcd");
  });

  test("una clave de foto con caracteres raros no rompe la dirección", () => {
    const r = rutasDeDescarga({ deliverableId: "ent-1", fotos: FOTOS });
    expect(r["i def"]).toBe("/api/coberturas/galeria/ent-1/foto/i%20def");
  });
});

describe("el enlace de descargar todas", () => {
  test("si el álbum no permite descargas, no hay enlace de descargar todas", async () => {
    const v = await vistaDeGaleria({
      deliverable: entrega(),
      publico: "ONG",
      albumPermiteDescargas: false,
      albumDeps: albumDeps(),
    });
    expect(v.urlDescargarTodas).toBeNull();
  });
});
