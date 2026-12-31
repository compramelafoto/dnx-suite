import { describe, expect, test } from "vitest";

import {
  anularAccesoDeOng,
  darAccesoAOng,
  enlaceDeOng,
  marcarEnlaceMandado,
  regenerarEnlaceDeOng,
  resolverAccesoPorToken,
  whatsappDeOng,
  type FilaDeAcceso,
  type RepoDeAcceso,
} from "./galeria-acceso";
import { hashDeToken, tokenDeAccesoAGaleria } from "./galeria-enlace";

const CLAVE = "clave-de-prueba";
const AHORA = new Date("2026-12-09T12:00:00Z");

type Mundo = {
  entregas: Record<string, { status: string; workspaceId: string }>;
  accesos: FilaDeAcceso[];
  descargas: Record<string, number>;
  slugs: Record<string, { workspaceId: string; customDomain: string | null }>;
  vistos: { accessId: string; workspaceId: string; ahora: Date }[];
};

function mundo(): Mundo {
  return {
    entregas: {
      "ent-aprobada": { status: "APROBADO", workspaceId: "ws-1" },
      "ent-preparacion": { status: "EN_PREPARACION", workspaceId: "ws-1" },
      "ent-de-otra": { status: "APROBADO", workspaceId: "ws-2" },
    },
    accesos: [],
    descargas: {},
    slugs: {
      "foto-positiva": { workspaceId: "ws-1", customDomain: null },
      "otra-institucion": { workspaceId: "ws-2", customDomain: null },
    },
    vistos: [],
  };
}

function repo(m: Mundo): RepoDeAcceso {
  return {
    leerEntrega: async ({ deliverableId, workspaceId }) => {
      const e = m.entregas[deliverableId];
      return e && e.workspaceId === workspaceId ? { status: e.status } : null;
    },
    crearAcceso: async (fila) => {
      m.accesos.push({ ...fila, revokedAt: null });
    },
    leerAcceso: async ({ accessId, workspaceId }) =>
      m.accesos.find((a) => a.id === accessId && a.workspaceId === workspaceId) ?? null,
    reemitir: async ({ accessId, workspaceId, tokenHash, emitidoEn }) => {
      const a = m.accesos.find((x) => x.id === accessId && x.workspaceId === workspaceId);
      if (!a) return 0;
      a.tokenHash = tokenHash;
      a.tokenIssuedAt = emitidoEn;
      a.revokedAt = null;
      return 1;
    },
    anular: async ({ accessId, workspaceId, ahora }) => {
      const a = m.accesos.find((x) => x.id === accessId && x.workspaceId === workspaceId);
      if (!a || a.revokedAt) return 0;
      a.revokedAt = ahora;
      return 1;
    },
    buscarPorHash: async ({ tokenHash, workspaceSlug }) => {
      const ws = m.slugs[workspaceSlug];
      if (!ws) return null;
      const a = m.accesos.find((x) => x.tokenHash === tokenHash && x.workspaceId === ws.workspaceId);
      if (!a) return null;
      return {
        id: a.id,
        deliverableId: a.deliverableId,
        workspaceId: a.workspaceId,
        revokedAt: a.revokedAt,
      };
    },
    marcarVisto: async (input) => {
      m.vistos.push(input);
    },
    datosDeEnlace: async ({ workspaceId }) => {
      const entrada = Object.entries(m.slugs).find(([, v]) => v.workspaceId === workspaceId);
      return entrada
        ? { slug: entrada[0], customDomain: entrada[1].customDomain }
        : { slug: null, customDomain: null };
    },
    cerrarEntrega: async ({ deliverableId, workspaceId }) => {
      const e = m.entregas[deliverableId];
      if (!e || e.workspaceId !== workspaceId || e.status === "CERRADO") return 0;
      e.status = "CERRADO";
      return 1;
    },
  };
}

function ctxDe(m: Mundo, workspaceId = "ws-1", clave: string | null = CLAVE) {
  let n = 0;
  return {
    workspaceId,
    clave,
    repo: repo(m),
    ahora: () => AHORA,
    nuevoId: () => `acc-${++n}`,
    appOrigin: "https://fotoffice.com",
  };
}

describe("darAccesoAOng", () => {
  test("con la entrega aprobada se da el acceso", async () => {
    const m = mundo();
    const r = await darAccesoAOng(ctxDe(m), {
      deliverableId: "ent-aprobada",
      name: "Banco de Alimentos",
      email: "contacto@banco.org",
    });
    expect(r.ok).toBe(true);
    expect(m.accesos).toHaveLength(1);
    expect(m.accesos[0]?.name).toBe("Banco de Alimentos");
  });

  test("en la base queda el hash, nunca el token", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const esperado = hashDeToken(tokenDeAccesoAGaleria("acc-1", AHORA, CLAVE));
    expect(m.accesos[0]?.tokenHash).toBe(esperado);
    expect(m.accesos[0]?.tokenHash).toHaveLength(64);
  });

  test("no se puede dar acceso a una entrega que no está aprobada", async () => {
    const m = mundo();
    const r = await darAccesoAOng(ctxDe(m), {
      deliverableId: "ent-preparacion",
      name: "Banco de Alimentos",
    });
    expect(r.ok).toBe(false);
    expect(m.accesos).toHaveLength(0);
  });

  test("una entrega de otra institución no existe para este gestor", async () => {
    const m = mundo();
    const r = await darAccesoAOng(ctxDe(m), { deliverableId: "ent-de-otra", name: "Banco" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("no se encontró");
  });

  test("sin nombre no se da", async () => {
    const m = mundo();
    const r = await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "  " });
    expect(r.ok).toBe(false);
    expect(m.accesos).toHaveLength(0);
  });

  test("un correo que no es correo se rechaza y no deja nada a medias", async () => {
    const m = mundo();
    const r = await darAccesoAOng(ctxDe(m), {
      deliverableId: "ent-aprobada",
      name: "Banco",
      email: "no-es-un-correo",
    });
    expect(r.ok).toBe(false);
    expect(m.accesos).toHaveLength(0);
  });

  test("sin clave de enlaces no se da acceso: sería un enlace que no se puede verificar", async () => {
    const m = mundo();
    const r = await darAccesoAOng(ctxDe(m, "ws-1", null), {
      deliverableId: "ent-aprobada",
      name: "Banco",
    });
    expect(r.ok).toBe(false);
    expect(m.accesos).toHaveLength(0);
  });
});

describe("enlaceDeOng", () => {
  test("el enlace se vuelve a derivar, no se guarda en claro", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const r = await enlaceDeOng(ctxDe(m), "acc-1");
    const token = tokenDeAccesoAGaleria("acc-1", AHORA, CLAVE);
    expect(r.ok && r.url).toBe(`https://fotoffice.com/entrega/foto-positiva/${token}`);
  });

  test("un acceso de otra institución no se puede leer", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const r = await enlaceDeOng(ctxDe(m, "ws-2"), "acc-1");
    expect(r.ok).toBe(false);
  });

  test("un acceso anulado no da enlace", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    await anularAccesoDeOng(ctxDe(m), "acc-1");
    const r = await enlaceDeOng(ctxDe(m), "acc-1");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("anulado");
  });
});

describe("regenerarEnlaceDeOng", () => {
  test("el enlace viejo deja de andar en el mismo instante", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const viejo = m.accesos[0]!.tokenHash;
    const r = await regenerarEnlaceDeOng(ctxDe(m), "acc-1");
    expect(r.ok).toBe(true);
    expect(m.accesos[0]?.tokenHash).not.toBe(viejo);
  });

  test("regenerar en el mismo segundo igual cambia el token", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const viejo = m.accesos[0]!.tokenIssuedAt;
    await regenerarEnlaceDeOng(ctxDe(m), "acc-1");
    expect(m.accesos[0]!.tokenIssuedAt.getTime()).toBeGreaterThan(viejo.getTime());
  });

  test("regenerar un acceso anulado lo vuelve a habilitar con un enlace nuevo", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    await anularAccesoDeOng(ctxDe(m), "acc-1");
    const r = await regenerarEnlaceDeOng(ctxDe(m), "acc-1");
    expect(r.ok).toBe(true);
    expect(m.accesos[0]?.revokedAt).toBeNull();
  });
});

describe("anularAccesoDeOng", () => {
  test("anular no borra lo que ya se registró", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    m.descargas["acc-1"] = 2;
    await anularAccesoDeOng(ctxDe(m), "acc-1");
    expect(m.descargas["acc-1"]).toBe(2);
    expect(m.accesos[0]?.revokedAt).toEqual(AHORA);
  });

  test("anular dos veces no es un error nuevo ni cambia la fecha", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    await anularAccesoDeOng(ctxDe(m), "acc-1");
    const r = await anularAccesoDeOng(ctxDe(m), "acc-1");
    expect(r.ok).toBe(false);
    expect(m.accesos[0]?.revokedAt).toEqual(AHORA);
  });
});

describe("whatsappDeOng", () => {
  test("arma el enlace de WhatsApp con el texto y la dirección", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), {
      deliverableId: "ent-aprobada",
      name: "Ana Pérez",
      phone: "+54 9 341 555 1234",
    });
    const r = await whatsappDeOng(ctxDe(m), "acc-1", {
      evento: "Maratón solidaria",
      institucion: "Foto Positiva",
    });
    expect(r.ok).toBe(true);
    expect(r.ok && r.url).toContain("wa.me");
    expect(r.ok && decodeURIComponent(r.url)).toContain("Maratón solidaria");
  });

  test("sin teléfono no hay WhatsApp y se dice así", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const r = await whatsappDeOng(ctxDe(m), "acc-1", { evento: "Maratón", institucion: null });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("teléfono");
  });
});

describe("marcarEnlaceMandado", () => {
  test("mandar el enlace cierra la entrega", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const r = await marcarEnlaceMandado(ctxDe(m), "acc-1");
    expect(r.ok).toBe(true);
    expect(m.entregas["ent-aprobada"]?.status).toBe("CERRADO");
  });

  test("mandar el enlace por segunda vez no vuelve a tocar la entrega", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    await marcarEnlaceMandado(ctxDe(m), "acc-1");
    let escrituras = 0;
    const ctx = ctxDe(m);
    const original = ctx.repo.cerrarEntrega;
    ctx.repo.cerrarEntrega = async (i) => {
      const n = await original(i);
      escrituras += n;
      return n;
    };
    const r = await marcarEnlaceMandado(ctx, "acc-1");
    expect(r.ok).toBe(true);
    expect(escrituras).toBe(0);
  });

  test("un acceso de otra institución no cierra nada", async () => {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const r = await marcarEnlaceMandado(ctxDe(m, "ws-2"), "acc-1");
    expect(r.ok).toBe(false);
    expect(m.entregas["ent-aprobada"]?.status).toBe("APROBADO");
  });
});

describe("resolverAccesoPorToken", () => {
  async function conUnAcceso() {
    const m = mundo();
    await darAccesoAOng(ctxDe(m), { deliverableId: "ent-aprobada", name: "Banco" });
    const token = tokenDeAccesoAGaleria("acc-1", AHORA, CLAVE);
    return { m, token };
  }

  test("el token bueno abre la entrega", async () => {
    const { m, token } = await conUnAcceso();
    const r = await resolverAccesoPorToken(ctxDe(m), "foto-positiva", token);
    expect(r.tipo).toBe("OK");
    expect(r.tipo === "OK" && r.deliverableId).toBe("ent-aprobada");
  });

  test("entrar deja registrada la visita", async () => {
    const { m, token } = await conUnAcceso();
    await resolverAccesoPorToken(ctxDe(m), "foto-positiva", token);
    expect(m.vistos).toEqual([{ accessId: "acc-1", workspaceId: "ws-1", ahora: AHORA }]);
  });

  test("el token de una institución no abre la galería de otra", async () => {
    const { m, token } = await conUnAcceso();
    const r = await resolverAccesoPorToken(ctxDe(m), "otra-institucion", token);
    expect(r.tipo).toBe("NO_EXISTE");
  });

  test("un token con forma válida pero inexistente no deja ver que no existe", async () => {
    const { m } = await conUnAcceso();
    const inventado = tokenDeAccesoAGaleria("acc-999", AHORA, CLAVE);
    const r = await resolverAccesoPorToken(ctxDe(m), "foto-positiva", inventado);
    expect(r.tipo).toBe("NO_EXISTE");
  });

  test("un acceso anulado da el mismo resultado que uno que nunca existió", async () => {
    const { m, token } = await conUnAcceso();
    await anularAccesoDeOng(ctxDe(m), "acc-1");
    const r = await resolverAccesoPorToken(ctxDe(m), "foto-positiva", token);
    expect(r.tipo).toBe("NO_EXISTE");
  });

  test("una institución que no existe tampoco dice nada distinto", async () => {
    const { m, token } = await conUnAcceso();
    const r = await resolverAccesoPorToken(ctxDe(m), "no-existe", token);
    expect(r.tipo).toBe("NO_EXISTE");
  });

  test("un token sin forma de token no se busca en la base", async () => {
    const { m } = await conUnAcceso();
    let busquedas = 0;
    const ctx = ctxDe(m);
    const original = ctx.repo.buscarPorHash;
    ctx.repo.buscarPorHash = async (i) => {
      busquedas += 1;
      return original(i);
    };
    const r = await resolverAccesoPorToken(ctx, "foto-positiva", "no-es-un-token");
    expect(r.tipo).toBe("NO_EXISTE");
    expect(busquedas).toBe(0);
  });

  test("sin clave de enlaces nada se abre", async () => {
    const { m, token } = await conUnAcceso();
    const r = await resolverAccesoPorToken(ctxDe(m, "ws-1", null), "foto-positiva", token);
    expect(r.tipo).toBe("NO_EXISTE");
  });
});
