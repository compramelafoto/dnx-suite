import { beforeEach, describe, expect, test } from "vitest";

import {
  anularAccesoDeOng,
  darAccesoAOng,
  type FilaDeAcceso,
  type RepoDeAcceso,
} from "@/lib/coverages/galeria-acceso";
import { tokenDeAccesoAGaleria } from "@/lib/coverages/galeria-enlace";
import type { EntregaDeGaleria } from "@/lib/coverages/galeria-vista";
import { limpiarCacheDeAlbumes, type DepsSmugmug } from "@/lib/smugmug/album";
import { pantallaDeEntrega } from "./pantalla";

const CLAVE = "clave-de-prueba";
const AHORA = new Date("2026-12-09T12:00:00Z");
const MINIATURA = "https://photos.smugmug.com/photos/i-tGfPFZL/0/a8d59d17/Th/i-tGfPFZL.png";

const ALBUM = {
  Title: "Maratón solidaria 2026",
  WebUri: "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
  ImageCount: 2,
  Downloadable: true,
};

function depsDeAlbum(): DepsSmugmug {
  return {
    apiKey: "clave-de-prueba",
    fetch: async (url: string) => {
      const cuerpo = url.includes("!images")
        ? {
            Response: {
              AlbumImage: [
                { ImageKey: "i-uno", Title: "Una", ThumbnailUrl: MINIATURA },
                { ImageKey: "i-dos", Title: "Dos", ThumbnailUrl: MINIATURA },
              ],
              Pages: { Total: 2 },
            },
          }
        : { Response: { Album: ALBUM } };
      return new Response(JSON.stringify(cuerpo), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

type Mundo = {
  accesos: FilaDeAcceso[];
  entrega: EntregaDeGaleria;
  vistos: { accessId: string; workspaceId: string; ahora: Date }[];
};

function mundo(status: EntregaDeGaleria["status"] = "APROBADO"): Mundo {
  return {
    accesos: [],
    entrega: {
      id: "ent-1",
      status,
      url: "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
      externalAlbumUri: "/api/v2/album/AbCdEf",
      externalAlbumKey: "AbCdEf",
    },
    vistos: [],
  };
}

function repo(m: Mundo): RepoDeAcceso {
  return {
    leerEntrega: async ({ deliverableId, workspaceId }) =>
      deliverableId === m.entrega.id && workspaceId === "ws-1" ? { status: m.entrega.status } : null,
    crearAcceso: async (fila) => {
      m.accesos.push({ ...fila, revokedAt: null });
    },
    leerAcceso: async ({ accessId, workspaceId }) =>
      m.accesos.find((a) => a.id === accessId && a.workspaceId === workspaceId) ?? null,
    reemitir: async () => 1,
    anular: async ({ accessId, ahora }) => {
      const a = m.accesos.find((x) => x.id === accessId);
      if (!a || a.revokedAt) return 0;
      a.revokedAt = ahora;
      return 1;
    },
    buscarPorHash: async ({ tokenHash, workspaceSlug }) => {
      if (workspaceSlug !== "foto-positiva") return null;
      const a = m.accesos.find((x) => x.tokenHash === tokenHash);
      return a
        ? {
            id: a.id,
            deliverableId: a.deliverableId,
            workspaceId: a.workspaceId,
            revokedAt: a.revokedAt,
          }
        : null;
    },
    marcarVisto: async (i) => {
      m.vistos.push(i);
    },
    datosDeEnlace: async () => ({ slug: "foto-positiva", customDomain: null }),
    cerrarEntrega: async () => 1,
  };
}

function ctxDe(m: Mundo) {
  let n = 0;
  return {
    workspaceId: "ws-1",
    clave: CLAVE,
    repo: repo(m),
    ahora: () => AHORA,
    nuevoId: () => `acc-${++n}`,
    appOrigin: "https://fotoffice.com",
  };
}

/** Un acceso dado sobre una entrega aprobada, y su token. */
async function conAcceso(m: Mundo) {
  const antes = m.entrega.status;
  m.entrega.status = "APROBADO";
  await darAccesoAOng(ctxDe(m), { deliverableId: "ent-1", name: "Banco de Alimentos" });
  m.entrega.status = antes;
  return tokenDeAccesoAGaleria("acc-1", AHORA, CLAVE);
}

function entrada(m: Mundo, token: string, extra: { registrarVisita?: boolean } = {}) {
  return {
    workspaceSlug: "foto-positiva",
    token,
    ctx: ctxDe(m),
    leerEntrega: async ({
      deliverableId,
      workspaceId,
    }: {
      deliverableId: string;
      workspaceId: string;
    }) => (deliverableId === m.entrega.id && workspaceId === "ws-1" ? m.entrega : null),
    albumDeps: depsDeAlbum(),
    ...extra,
  };
}

beforeEach(() => {
  limpiarCacheDeAlbumes();
});

describe("pantallaDeEntrega", () => {
  test("cuando está aprobada, el enlace muestra las fotos", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    const p = await pantallaDeEntrega(entrada(m, token));
    expect(p.tipo).toBe("GALERIA");
    expect(p.pagina?.fotos).toHaveLength(2);
    expect(p.titulo).toBe("Maratón solidaria 2026");
  });

  test("un token inexistente y uno anulado dan la misma pantalla", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    await anularAccesoDeOng(ctxDe(m), "acc-1");
    const anulado = await pantallaDeEntrega(entrada(m, token));

    const m2 = mundo("APROBADO");
    await conAcceso(m2);
    const inventado = tokenDeAccesoAGaleria("acc-999", AHORA, CLAVE);
    const inexistente = await pantallaDeEntrega(entrada(m2, inventado));

    expect(anulado.tipo).toBe("NO_EXISTE");
    expect(inexistente.tipo).toBe("NO_EXISTE");
    expect(anulado.texto).toBe(inexistente.texto);
  });

  test("la pantalla de enlace cerrado dice a quién pedirle uno nuevo", async () => {
    const m = mundo("APROBADO");
    const p = await pantallaDeEntrega(entrada(m, "no-es-un-token"));
    expect(p.tipo).toBe("NO_EXISTE");
    expect(p.texto).toContain("institución");
  });

  test("si la entrega retrocede a OBSERVADO el enlace deja de mostrar fotos", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    m.entrega.status = "OBSERVADO";
    const p = await pantallaDeEntrega(entrada(m, token));
    expect(p.tipo).toBe("EN_REVISION");
    expect(p.texto).toContain("revisión");
    expect(p.pagina).toBeUndefined();
  });

  test("cuando vuelve a estar aprobada, el mismo enlace muestra las fotos", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    m.entrega.status = "OBSERVADO";
    expect((await pantallaDeEntrega(entrada(m, token))).tipo).toBe("EN_REVISION");
    m.entrega.status = "APROBADO";
    expect((await pantallaDeEntrega(entrada(m, token))).tipo).toBe("GALERIA");
  });

  test("la pantalla registra la visita", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    await pantallaDeEntrega(entrada(m, token));
    expect(m.vistos).toHaveLength(1);
    expect(m.vistos[0]?.accessId).toBe("acc-1");
  });

  test("si la abre alguien del equipo, no cuenta como que entró la organización", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    await pantallaDeEntrega(entrada(m, token, { registrarVisita: false }));
    expect(m.vistos).toHaveLength(0);
  });

  test("la organización no ve ningún botón de administración", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    const p = await pantallaDeEntrega(entrada(m, token));
    expect(p.permisos.administrar).toBe(false);
    expect(p.permisos.darAccesoAOng).toBe(false);
    expect(p.permisos.subir).toBe(false);
    expect(p.permisos.elegirTamano).toBe(false);
  });

  test("puede bajar una foto suelta y ve el botón de bajar todas", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    const p = await pantallaDeEntrega(entrada(m, token));
    expect(p.permisos.descargarFoto).toBe(true);
    expect(p.urlDescargarTodas).toBe(
      "https://fotopositiva.smugmug.com/Entregas/Maraton-2026",
    );
  });

  test("una entrega sin emparejar no manda a la organización a SmugMug: le dice que todavía no están", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    m.entrega.externalAlbumUri = null;
    m.entrega.externalAlbumKey = null;
    const p = await pantallaDeEntrega(entrada(m, token));
    expect(p.tipo).toBe("NO_DISPONIBLE");
    expect(p.texto).not.toContain("SmugMug");
    expect(p.urlDescargarTodas).toBeNull();
  });

  test("si el álbum no se puede leer, la organización no se entera de por qué", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    const p = await pantallaDeEntrega({
      ...entrada(m, token),
      albumDeps: {
        apiKey: "clave-de-prueba",
        fetch: async () => new Response("{}", { status: 404 }),
      },
    });
    expect(p.tipo).toBe("NO_DISPONIBLE");
    expect(p.texto).not.toContain("SmugMug");
    expect(p.texto).not.toContain("privacidad");
  });

  test("una entrega que no está en esa institución es un enlace cerrado", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    const p = await pantallaDeEntrega({
      ...entrada(m, token),
      leerEntrega: async () => null,
    });
    expect(p.tipo).toBe("NO_EXISTE");
  });

  test("pide la página que le piden", async () => {
    const m = mundo("APROBADO");
    const token = await conAcceso(m);
    const pedidos: string[] = [];
    const p = await pantallaDeEntrega({
      ...entrada(m, token),
      pagina: 2,
      albumDeps: {
        apiKey: "clave-de-prueba",
        fetch: async (url: string) => {
          pedidos.push(url);
          const cuerpo = url.includes("!images")
            ? { Response: { AlbumImage: [], Pages: { Total: 120 } } }
            // 120 fotos: la página 2 existe de verdad. Si el álbum dijera que tiene dos,
            // `vistaDeGaleria` acota la página a la última y no pediría la 2.
            : { Response: { Album: { ...ALBUM, ImageCount: 120 } } };
          return new Response(JSON.stringify(cuerpo), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        },
      },
    });
    expect(p.tipo).toBe("GALERIA");
    expect(pedidos.some((u) => u.includes("start=51"))).toBe(true);
  });
});
