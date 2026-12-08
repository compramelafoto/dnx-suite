import { beforeEach, describe, expect, it, vi } from "vitest";

const { orden, historias, solicitudes, cuentas, estado, prismaMock, publish, urlFirmadaHistoria } = vi.hoisted(() => {
  const orden: string[] = [];
  const historias = new Map<string, any>();
  const solicitudes = new Map<string, any>();
  const cuentas = new Map<string, any>();
  const estado: { ajustes: any; fallarEscrituraPublished: boolean } = { ajustes: null, fallarEscrituraPublished: false };

  // Evalúa los filtros que el código usa: igualdad, in, lt, lte, not, OR.
  const cumple = (fila: any, where: any = {}): boolean =>
    Object.entries(where).every(([k, v]: [string, any]) => {
      if (k === "OR") return v.some((w: any) => cumple(fila, w));
      const x = fila[k];
      if (v && typeof v === "object" && !(v instanceof Date)) {
        if ("in" in v) return v.in.includes(x);
        if ("lte" in v) return x != null && x <= v.lte;
        if ("lt" in v) return x != null && x < v.lt;
        if ("not" in v) return x !== v.not;
      }
      return x === v;
    });
  const buscar = (mapa: Map<string, any>, args: any = {}) => {
    let r = [...mapa.values()].filter((f) => cumple(f, args.where));
    if (args.orderBy?.scheduleAt === "asc") r = r.sort((a, b) => a.scheduleAt - b.scheduleAt);
    return args.take ? r.slice(0, args.take) : r;
  };
  const actualizarVarias = (mapa: Map<string, any>) => async ({ where, data }: any) => {
    const filas = buscar(mapa, { where });
    filas.forEach((f) => Object.assign(f, data));
    return { count: filas.length };
  };

  const prismaMock = {
    fotofficeHistoria: {
      findUnique: async ({ where }: any) => {
        orden.push("leerHistoria");
        return historias.get(where.id) ?? null;
      },
      findMany: async (args: any) => buscar(historias, args),
      update: async ({ where, data }: any) => Object.assign(historias.get(where.id), data),
      updateMany: actualizarVarias(historias),
    },
    dnxSocialPublishRequest: {
      findUnique: async ({ where }: any) => solicitudes.get(where.id) ?? null,
      findMany: async (args: any) => buscar(solicitudes, args),
      update: vi.fn(async ({ where, data }: any) => {
        if (estado.fallarEscrituraPublished && data.status === "PUBLISHED") throw new Error("base caída");
        return Object.assign(solicitudes.get(where.id), data);
      }),
      updateMany: actualizarVarias(solicitudes),
    },
    dnxSocialPublishAttempt: { create: async () => ({}) },
    $transaction: async (ops: any): Promise<any> => (typeof ops === "function" ? ops(prismaMock) : Promise.all(ops)),
    dnxSocialAccount: { findUnique: async ({ where }: any) => cuentas.get(where.id) ?? null },
  };
  const publish = vi.fn();
  const urlFirmadaHistoria = vi.fn(async (k: string) => {
    orden.push("urlFirmada");
    return `https://firmada/${k}`;
  });
  return { orden, historias, solicitudes, cuentas, estado, prismaMock, publish, urlFirmadaHistoria };
});

vi.mock("@repo/db", () => ({ prisma: prismaMock }));
vi.mock("./ajustes", () => ({ leerAjustes: async () => estado.ajustes }));
vi.mock("./almacen-historias", () => ({ urlFirmadaHistoria: (k: string) => urlFirmadaHistoria(k) }));
vi.mock("@repo/social-publisher", () => ({
  SocialPublisherError: class extends Error {
    constructor(readonly code: string, message: string) {
      super(message);
    }
  },
  createInstagramPublishProvider: () => ({ publish }),
  decryptSecret: () => "token",
  tryLoadSocialMasterKeyFromEnv: () => Buffer.alloc(32),
  fetchPublishingLimit: async () => null,
  hasQuotaFor: () => true,
}));

import { MENSAJE_CORTADA, mensajeLegible, publicarUna, publicarVencidas } from "./publicar";

const AHORA = new Date("2026-12-08T15:00:00.000Z");

function cargar(id: string, cuenta: "ESTUDIO" | "FOTOGRAFIA", extra: any = {}) {
  historias.set(id, {
    id,
    workspaceId: "w1",
    cuenta,
    estado: "PROGRAMADA",
    scheduleAt: new Date("2026-12-08T13:00:00.000Z"),
    archivoKey: `k/${id}.jpg`,
    publishRequestId: `r-${id}`,
    galeria: { historiasActivas: true, status: "PUBLICADA", archivedAt: null },
    ...extra,
  });
  solicitudes.set(`r-${id}`, {
    id: `r-${id}`,
    application: "FOTOFFICE_HISTORIAS",
    status: "SCHEDULED",
    attemptCount: 0,
    nextRetryAt: null,
    updatedAt: new Date("2026-12-08T14:00:00.000Z"),
    caption: "",
    assets: [{ assetId: `${id}-0`, kind: "IMAGE", publicUrl: "", mimeType: "image/jpeg", sortOrder: 0 }],
    metadata: { format: "STORY", userTags: ["foto.uno"] },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  orden.length = 0;
  historias.clear();
  solicitudes.clear();
  cuentas.clear();
  process.env.DNX_SOCIAL_PUBLISHER_LIVE = "true";
  estado.fallarEscrituraPublished = false;
  estado.ajustes = {
    publicar: true,
    horarios: ["10:00", "19:00"],
    cuentaEstudioId: "cE",
    cuentaFotografiaId: "cF",
  };
  const base = { externalAccountId: "ig", tokenCiphertext: "a", tokenNonce: "b", tokenAuthTag: "c" };
  cuentas.set("cE", { id: "cE", status: "ACTIVE", ...base });
  cuentas.set("cF", { id: "cF", status: "ACTIVE", ...base });
  publish.mockResolvedValue({
    ok: true,
    dryRun: false,
    externalMediaId: "m1",
    permalink: "https://ig/p",
    providerRawSanitized: { droppedUserTags: ["privada"] },
  });
});

describe("publicar historias", () => {
  it("con publicar=false no llama al proveedor y la historia sigue programada", async () => {
    estado.ajustes.publicar = false;
    cargar("h1", "ESTUDIO");
    expect(await publicarUna("h1", { ahora: AHORA })).toBe("SALTEADA");
    expect(publish).not.toHaveBeenCalled();
    expect(historias.get("h1").estado).toBe("PROGRAMADA");
  });

  it("con una cuenta desconectada falla esa historia nombrando la cuenta y publica la de la otra", async () => {
    cuentas.set("cF", { ...cuentas.get("cF"), status: "EXPIRED" });
    cargar("h1", "FOTOGRAFIA", { scheduleAt: new Date("2026-12-08T12:00:00.000Z") });
    cargar("h2", "ESTUDIO");
    const r = await publicarVencidas(AHORA);
    expect(r).toEqual({ publicadas: 1, fallidas: 1, salteadas: 0 });
    expect(historias.get("h2").estado).toBe("PUBLICADA");
    expect(solicitudes.get("r-h2")).toMatchObject({ status: "PUBLISHED", externalMediaId: "m1" });
    expect(solicitudes.get("r-h2").metadata.droppedUserTags).toEqual(["privada"]);
    const f = solicitudes.get("r-h1");
    expect(f.status).toBe("FAILED");
    expect(f.lastErrorMessage).toContain("@dnxfotografia");
    expect(f.nextRetryAt.toISOString()).toBe("2026-12-08T22:00:00.000Z"); // 19:00 ART
    expect(historias.get("h1").estado).toBe("PROGRAMADA");
  });

  it("pide la URL firmada dentro de publicarUna, después de leer la historia, y no la guarda", async () => {
    cargar("h1", "ESTUDIO");
    await publicarUna("h1", { ahora: AHORA });
    expect(orden.indexOf("leerHistoria")).toBeGreaterThanOrEqual(0);
    expect(orden.indexOf("urlFirmada")).toBeGreaterThan(orden.indexOf("leerHistoria"));
    const entrada = publish.mock.calls[0][0];
    expect(entrada.assets[0].publicUrl).toBe("https://firmada/k/h1.jpg");
    expect(entrada).toMatchObject({ format: "STORY", userTags: ["foto.uno"], dryRun: false });
    for (const [arg] of prismaMock.dnxSocialPublishRequest.update.mock.calls) {
      expect(JSON.stringify(arg)).not.toContain("firmada");
    }
  });

  it("a la 3.ª falla la historia queda FALLIDA con el motivo", async () => {
    cuentas.set("cE", { ...cuentas.get("cE"), status: "REVOKED" });
    cargar("h1", "ESTUDIO");
    for (let i = 0; i < 3; i++) {
      solicitudes.get("r-h1").nextRetryAt = new Date(AHORA.getTime() - 1000);
      expect(await publicarUna("h1", { ahora: AHORA })).toBe("FALLIDA");
      if (i < 2) expect(historias.get("h1").estado).toBe("PROGRAMADA");
    }
    expect(historias.get("h1")).toMatchObject({ estado: "FALLIDA" });
    expect(historias.get("h1").error).toContain("@dnxestudio");
    expect(solicitudes.get("r-h1")).toMatchObject({ attemptCount: 3, nextRetryAt: null });
  });

  it("reclamo atómico: dos publicarUna a la vez publican una sola vez", async () => {
    cargar("h1", "ESTUDIO");
    const [a, b] = await Promise.all([publicarUna("h1", { ahora: AHORA }), publicarUna("h1", { ahora: AHORA })]);
    expect([a, b].sort()).toEqual(["PUBLICADA", "SALTEADA"]);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("si falla la base después de publicar en Meta no se marca FAILED ni se programa reintento", async () => {
    cargar("h1", "ESTUDIO");
    estado.fallarEscrituraPublished = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await publicarUna("h1", { ahora: AHORA })).toBe("PUBLICADA");
    err.mockRestore();
    expect(solicitudes.get("r-h1").status).not.toBe("FAILED");
    expect(solicitudes.get("r-h1").nextRetryAt).toBeNull();
    // una pasada posterior no la vuelve a publicar
    await publicarVencidas(AHORA);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("una solicitud PUBLISHING de hace más de 15 min pasa a FALLIDA con el aviso y sin reintento", async () => {
    cargar("h1", "ESTUDIO");
    Object.assign(solicitudes.get("r-h1"), { status: "PUBLISHING", updatedAt: new Date(AHORA.getTime() - 16 * 60_000) });
    await publicarVencidas(AHORA);
    expect(historias.get("h1")).toMatchObject({ estado: "FALLIDA", error: MENSAJE_CORTADA });
    expect(solicitudes.get("r-h1")).toMatchObject({ status: "FAILED", nextRetryAt: null });
    expect(publish).not.toHaveBeenCalled();
  });

  it("una PUBLISHING reciente no se toca", async () => {
    cargar("h1", "ESTUDIO");
    Object.assign(solicitudes.get("r-h1"), { status: "PUBLISHING", updatedAt: new Date(AHORA.getTime() - 60_000) });
    await publicarVencidas(AHORA);
    expect(historias.get("h1").estado).toBe("PROGRAMADA");
  });

  it("forzar con DNX_SOCIAL_PUBLISHER_LIVE apagado es SALTEADA y no llama al proveedor", async () => {
    process.env.DNX_SOCIAL_PUBLISHER_LIVE = "false";
    cargar("h1", "ESTUDIO");
    expect(await publicarUna("h1", { forzar: true, ahora: AHORA })).toBe("SALTEADA");
    expect(publish).not.toHaveBeenCalled();
  });

  it("vencidas salta una solicitud FAILED con nextRetryAt futuro sin gastar lugar del take", async () => {
    cargar("h1", "ESTUDIO", { scheduleAt: new Date("2026-12-08T10:00:00.000Z") });
    Object.assign(solicitudes.get("r-h1"), { status: "FAILED", nextRetryAt: new Date(AHORA.getTime() + 3600_000) });
    cargar("h2", "FOTOGRAFIA");
    const r = await publicarVencidas(AHORA, 1);
    expect(r).toEqual({ publicadas: 1, fallidas: 0, salteadas: 0 });
    expect(historias.get("h2").estado).toBe("PUBLICADA");
    expect(historias.get("h1").estado).toBe("PROGRAMADA");
  });

  it("respeta nextRetryAt también en SCHEDULED (por ejemplo tras saltear por cupo)", async () => {
    cargar("h1", "ESTUDIO");
    solicitudes.get("r-h1").nextRetryAt = new Date(AHORA.getTime() + 3600_000);
    expect(await publicarUna("h1", { ahora: AHORA })).toBe("SALTEADA");
    expect(publish).not.toHaveBeenCalled();
  });

  it("mensajes legibles en español", () => {
    expect(mensajeLegible(new Error("Error validating access token (190)"), "dnxestudio")).toContain("@dnxestudio perdió el permiso");
    expect(mensajeLegible(new Error("CONTAINER_FAILED"), "x")).toBe("Instagram no pudo procesar la imagen.");
    expect(mensajeLegible(new Error("algo raro"), "x")).toBe("Instagram rechazó la publicación: algo raro");
  });

  it("una solicitud FAILED sin nextRetryAt es terminal: no sale sola pero sí con forzar", async () => {
    cargar("h1", "ESTUDIO");
    Object.assign(solicitudes.get("r-h1"), { status: "FAILED", nextRetryAt: null });
    expect(await publicarVencidas(AHORA)).toEqual({ publicadas: 0, fallidas: 0, salteadas: 0 });
    expect(await publicarUna("h1", { ahora: AHORA })).toBe("SALTEADA");
    expect(publish).not.toHaveBeenCalled();
    expect(await publicarUna("h1", { forzar: true, ahora: AHORA })).toBe("PUBLICADA");
    expect(publish).toHaveBeenCalledTimes(1);
  });

  describe("galería con las historias apagadas, archivada o despublicada", () => {
    const casos: [string, any][] = [
      ["historias apagadas", { historiasActivas: false, status: "PUBLICADA", archivedAt: null }],
      ["archivada", { historiasActivas: true, status: "PUBLICADA", archivedAt: new Date("2026-12-01T00:00:00Z") }],
      ["despublicada", { historiasActivas: true, status: "BORRADOR", archivedAt: null }],
    ];
    for (const [nombre, galeria] of casos) {
      it(`${nombre}: no publica, la historia queda SACADA y la solicitud CANCELLED`, async () => {
        cargar("h1", "ESTUDIO", { galeria });
        expect(await publicarUna("h1", { ahora: AHORA })).toBe("SALTEADA");
        expect(publish).not.toHaveBeenCalled();
        expect(historias.get("h1").estado).toBe("SACADA");
        expect(solicitudes.get("r-h1").status).toBe("CANCELLED");
      });
    }

    it("tampoco con forzar, y publicarVencidas la cuenta como salteada", async () => {
      cargar("h1", "ESTUDIO", { galeria: casos[0]![1] });
      expect(await publicarUna("h1", { forzar: true, ahora: AHORA })).toBe("SALTEADA");
      cargar("h2", "ESTUDIO", { galeria: casos[0]![1] });
      expect(await publicarVencidas(AHORA)).toEqual({ publicadas: 0, fallidas: 0, salteadas: 1 });
      expect(publish).not.toHaveBeenCalled();
      expect(historias.get("h2").estado).toBe("SACADA");
    });

    it("una solicitud que ya se está publicando no se cancela", async () => {
      cargar("h1", "ESTUDIO", { galeria: casos[0]![1] });
      solicitudes.get("r-h1").status = "PUBLISHING";
      expect(await publicarUna("h1", { ahora: AHORA })).toBe("SALTEADA");
      expect(solicitudes.get("r-h1").status).toBe("PUBLISHING");
      expect(historias.get("h1").estado).toBe("PROGRAMADA");
    });
  });

  it("reintento forzado de una que ya agotó los intentos: si vuelve a fallar queda FALLIDA otra vez", async () => {
    cuentas.set("cE", { ...cuentas.get("cE"), status: "REVOKED" });
    cargar("h1", "ESTUDIO");
    Object.assign(solicitudes.get("r-h1"), { status: "FAILED", nextRetryAt: null, attemptCount: 3 });
    expect(await publicarUna("h1", { forzar: true, ahora: AHORA })).toBe("FALLIDA");
    expect(historias.get("h1").estado).toBe("FALLIDA");
    expect(solicitudes.get("r-h1")).toMatchObject({ status: "FAILED", attemptCount: 4, nextRetryAt: null });
  });
});
