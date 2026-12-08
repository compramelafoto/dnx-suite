import { beforeEach, describe, expect, it, vi } from "vitest";

const { orden, historias, solicitudes, cuentas, estado, prismaMock, publish, urlFirmadaHistoria } = vi.hoisted(() => {
const orden: string[] = [];
const historias = new Map<string, any>();
const solicitudes = new Map<string, any>();
const cuentas = new Map<string, any>();
const estado: { ajustes: any } = { ajustes: null };

const prismaMock = {
  fotofficeHistoria: {
    findUnique: vi.fn(async ({ where }: any) => {
      orden.push("leerHistoria");
      return historias.get(where.id) ?? null;
    }),
    findMany: vi.fn(async () => [...historias.values()].filter((h) => h.estado === "PROGRAMADA")),
    update: vi.fn(async ({ where, data }: any) => Object.assign(historias.get(where.id), data)),
  },
  dnxSocialPublishRequest: {
    findUnique: vi.fn(async ({ where }: any) => solicitudes.get(where.id) ?? null),
    update: vi.fn(async ({ where, data }: any) => Object.assign(solicitudes.get(where.id), data)),
  },
  dnxSocialPublishAttempt: { create: vi.fn(async () => ({})) },
  dnxSocialAccount: { findUnique: vi.fn(async ({ where }: any) => cuentas.get(where.id) ?? null) },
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
  createInstagramPublishProvider: () => ({ publish }),
  decryptSecret: () => "token",
  tryLoadSocialMasterKeyFromEnv: () => Buffer.alloc(32),
  fetchPublishingLimit: async () => null,
  hasQuotaFor: () => true,
}));

import { publicarUna, publicarVencidas } from "./publicar";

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
    ...extra,
  });
  solicitudes.set(`r-${id}`, {
    id: `r-${id}`,
    status: "SCHEDULED",
    attemptCount: 0,
    nextRetryAt: null,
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
});
