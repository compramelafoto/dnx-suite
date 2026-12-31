import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const sesion = vi.hoisted(() => ({ esAdmin: true }));

vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/equipo/acceso", () => ({ contextoEquipo: async () => ({ workspaceId: "ws-1", userId: 997 }) }));
vi.mock("@/lib/mi-dia/acceso", () => ({ contextoDeMiDia: async () => ({ workspaceId: "ws-1", userId: 997, esAdmin: sesion.esAdmin }) }));

const { cambiarResponsable, leerResponsables, responsableDe } = await import("./responsables");
const { cambiarResponsableAction, guardarAgentesEncendidoAction } = await import("../../app/(shell)/equipo/mi-dia/actions");

const WS = "ws-1";
const CTX = { workspaceId: WS };

function miembro(userId: number, workspaceId = WS) {
  B.agregar("workspaceMembership", { id: `m-${workspaceId}-${userId}`, workspaceId, userId, role: "STAFF" });
}

function formulario(campos: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  B.vaciar();
  sesion.esAdmin = true;
  for (const u of [1, 997, 1123]) miembro(u);
  miembro(555, "ws-otro");
});

describe("leerResponsables y responsableDe", () => {
  it("sin filas devuelve los seis agentes sin persona y con el plazo por omisión", async () => {
    expect(await leerResponsables(WS)).toEqual([
      { agente: "PERIODISTA", userId: null, plazoHoras: 24 },
      { agente: "VENDEDOR", userId: null, plazoHoras: 48 },
      { agente: "SALUDOS", userId: null, plazoHoras: null },
      { agente: "COBRANZAS", userId: null, plazoHoras: 48 },
      { agente: "SEGUIMIENTO", userId: null, plazoHoras: 48 },
      { agente: "STOCK", userId: null, plazoHoras: 48 },
    ]);
  });

  it("una fila sin plazo cae al del agente y no se mezcla con la de otro espacio", async () => {
    B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "VENDEDOR", userId: 1123 });
    B.agregar("fotofficeAgenteResponsable", { workspaceId: "ws-otro", agente: "PERIODISTA", userId: 555, plazoHoras: 5 });
    expect(await responsableDe(WS, "VENDEDOR")).toEqual({ agente: "VENDEDOR", userId: 1123, plazoHoras: 48 });
    expect(await responsableDe(WS, "PERIODISTA")).toEqual({ agente: "PERIODISTA", userId: null, plazoHoras: 24 });
  });
});

describe("cambiarResponsable", () => {
  it("guarda, responsableDe lo devuelve y volver a guardar no duplica la fila", async () => {
    expect(await cambiarResponsable(CTX, "PERIODISTA", 1123, 12)).toEqual({ ok: true });
    expect(await responsableDe(WS, "PERIODISTA")).toEqual({ agente: "PERIODISTA", userId: 1123, plazoHoras: 12 });
    expect(await cambiarResponsable(CTX, "PERIODISTA", null, null)).toEqual({ ok: true });
    expect(await responsableDe(WS, "PERIODISTA")).toEqual({ agente: "PERIODISTA", userId: null, plazoHoras: 24 });
    expect(B.datos.fotofficeAgenteResponsable).toHaveLength(1);
  });

  it("acepta los extremos 1 y 168", async () => {
    expect(await cambiarResponsable(CTX, "VENDEDOR", 1, 1)).toEqual({ ok: true });
    expect(await cambiarResponsable(CTX, "VENDEDOR", 1, 168)).toEqual({ ok: true });
  });

  it("rechaza a quien no es del equipo", async () => {
    expect(await cambiarResponsable(CTX, "VENDEDOR", 555, 24)).toEqual({ ok: false, error: "Esa persona no es del equipo." });
    expect(B.datos.fotofficeAgenteResponsable).toHaveLength(0);
  });

  it.each([0, 200, 169, 1.5, NaN])("rechaza un plazo de %s horas", async (plazo) => {
    expect(await cambiarResponsable(CTX, "VENDEDOR", 1, plazo)).toEqual({ ok: false, error: "El plazo tiene que ser de 1 a 168 horas." });
    expect(B.datos.fotofficeAgenteResponsable).toHaveLength(0);
  });

  it("rechaza un agente desconocido", async () => {
    expect(await cambiarResponsable(CTX, "BUSCADOR" as never, 1, 24)).toEqual({ ok: false, error: "Ese agente no existe." });
  });
});

describe("acciones de la pantalla", () => {
  it("guarda el responsable con su plazo; vacío es nadie y sin plazo", async () => {
    await expect(cambiarResponsableAction(formulario({ agente: "VENDEDOR", userId: "1123", plazoHoras: "10" }))).rejects.toThrow("?ok=1");
    expect(await responsableDe(WS, "VENDEDOR")).toEqual({ agente: "VENDEDOR", userId: 1123, plazoHoras: 10 });
    await expect(cambiarResponsableAction(formulario({ agente: "SALUDOS", userId: "" }))).rejects.toThrow("?ok=1");
    expect(await responsableDe(WS, "SALUDOS")).toEqual({ agente: "SALUDOS", userId: null, plazoHoras: null });
  });

  it("el interruptor de agentes no toca el resto de los ajustes", async () => {
    B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, respaldoUserId: 1 });
    await expect(guardarAgentesEncendidoAction(formulario({ agentesEncendido: "on" }))).rejects.toThrow("?ok=1");
    expect(B.datos.fotofficeMiDiaAjustes[0]).toMatchObject({ encendido: true, respaldoUserId: 1, agentesEncendido: true });
  });

  it("quien no es dueño ni administrador rebota al inicio y no se guarda nada", async () => {
    sesion.esAdmin = false;
    await expect(cambiarResponsableAction(formulario({ agente: "VENDEDOR", userId: "1" }))).rejects.toThrow("REDIRECT:/dashboard");
    await expect(guardarAgentesEncendidoAction(formulario({ agentesEncendido: "on" }))).rejects.toThrow("REDIRECT:/dashboard");
    expect(B.datos.fotofficeAgenteResponsable).toHaveLength(0);
    expect(B.datos.fotofficeMiDiaAjustes).toHaveLength(0);
  });
});
