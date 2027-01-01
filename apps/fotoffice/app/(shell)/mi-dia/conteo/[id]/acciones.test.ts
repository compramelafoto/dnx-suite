import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("@/lib/circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

const H = vi.hoisted(() => ({
  usuario: { id: 7 } as { id: number } | null,
  rol: "STAFF" as string | null,
  responsable: 7 as number | null,
  revalidadas: [] as string[],
  guardar: vi.fn(),
  resolver: vi.fn(),
}));

vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: (ruta: string) => H.revalidadas.push(ruta) }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => H.usuario }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => ({ id: "ws-1", name: "DNX" }) }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: async () => H.rol }));
vi.mock("@/lib/agentes/canal", () => ({ responsableVigente: async (_ws: string, agente: string) => (agente === "STOCK" ? H.responsable : null) }));
vi.mock("@/lib/agentes/stock/conteo-servidor", () => ({ guardarConteo: H.guardar, TEXTOS_CONTEO: { fallo: "falló" } }));
vi.mock("@/lib/mi-dia/tareas", () => ({ resolverTarea: H.resolver }));

const { guardarConteoAccion } = await import("./acciones");

const datos = {
  llegaron: [{ renglonCompraId: "c1", cantidad: 640 }],
  renglones: [{ renglonId: "r1", detalle: { rollos: 1, copias: 212, extra: "x" } }],
};

beforeEach(() => {
  B.vaciar();
  H.usuario = { id: 7 };
  H.rol = "STAFF";
  H.responsable = 7;
  H.revalidadas = [];
  H.guardar.mockReset().mockResolvedValue({ ok: true, diferenciasGrandes: 1 });
  H.resolver.mockReset().mockResolvedValue({ ok: true, titulo: "Contar stock", cambio: true });
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: "ws-1", encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00Z") });
  B.agregar("fotofficeTask", { id: "t1", workspaceId: "ws-1", subjectType: "CONTEO_STOCK", subjectId: "con1" });
  B.agregar("fotofficeConteoStock", { id: "con1", workspaceId: "ws-1" });
  B.agregar("fotofficeConteoStockRenglon", { id: "r1", conteoId: "con1", productId: "prod1" });
});

describe("guardarConteoAccion", () => {
  it("la responsable guarda: pasa sólo los campos conocidos y tilda la tarea", async () => {
    expect(await guardarConteoAccion("con1", datos)).toEqual({ ok: true, diferenciasGrandes: 1 });
    expect(H.guardar).toHaveBeenCalledWith("ws-1", "con1", 7, {
      llegaron: datos.llegaron,
      renglones: [{ renglonId: "r1", detalle: { rollos: 1, copias: 212 } }],
    });
    expect(H.resolver).toHaveBeenCalledWith({ workspaceId: "ws-1", userId: 7, esAdmin: true }, "t1", "hecha");
    expect(H.revalidadas).toEqual(["/mi-dia", "/mi-dia/conteo/con1"]);
  });

  it("dueño y administrador también; otra persona del equipo no", async () => {
    H.responsable = 8;
    expect(await guardarConteoAccion("con1", datos)).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    expect(H.guardar).not.toHaveBeenCalled();
    for (const rol of ["WORKSPACE_OWNER", "WORKSPACE_ADMIN"]) {
      H.rol = rol;
      expect((await guardarConteoAccion("con1", datos)).ok).toBe(true);
    }
  });

  it("sin responsable vigente (se fue del espacio o los agentes no están vigentes) no guarda quien no administra", async () => {
    H.responsable = null;
    expect(await guardarConteoAccion("con1", datos)).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    expect(H.guardar).not.toHaveBeenCalled();
  });

  it("rechaza un conteo con renglones de menos, de más o repetidos", async () => {
    B.agregar("fotofficeConteoStockRenglon", { id: "r2", conteoId: "con1", productId: "prod2" });
    const r = (id: string) => ({ renglonId: id, detalle: { sueltos: 1 } });
    for (const renglones of [[], [r("r1")], [r("r1"), r("r1")], [r("r1"), r("ajeno")], [r("r1"), r("r2"), r("ajeno")]]) {
      expect(await guardarConteoAccion("con1", { llegaron: [], renglones })).toEqual({ ok: false, error: "Faltan renglones por contar." });
    }
    expect(H.guardar).not.toHaveBeenCalled();
    expect((await guardarConteoAccion("con1", { llegaron: [], renglones: [r("r2"), r("r1")] })).ok).toBe(true);
  });

  it("si no se pudo guardar no tilda la tarea", async () => {
    H.guardar.mockResolvedValue({ ok: false, error: "Este conteo ya se guardó." });
    expect(await guardarConteoAccion("con1", datos)).toEqual({ ok: false, error: "Este conteo ya se guardó." });
    expect(H.resolver).not.toHaveBeenCalled();
    H.guardar.mockRejectedValue(new Error("x"));
    expect(await guardarConteoAccion("con1", datos)).toEqual({ ok: false, error: "falló" });
    expect(H.resolver).not.toHaveBeenCalled();
  });

  it("si falla el tildado el conteo igual queda guardado", async () => {
    H.resolver.mockRejectedValue(new Error("x"));
    expect((await guardarConteoAccion("con1", datos)).ok).toBe(true);
  });

  it("sin sesión, apagado o con datos raros no guarda", async () => {
    for (const raro of [null, {}, { llegaron: [], renglones: [{ renglonId: "r1", detalle: { sueltos: -1 } }] }, { llegaron: [{ renglonCompraId: "c1", cantidad: 0 }], renglones: [] }]) {
      expect((await guardarConteoAccion("con1", raro)).ok).toBe(false);
    }
    expect((await guardarConteoAccion("", datos)).ok).toBe(false);
    H.usuario = null;
    expect((await guardarConteoAccion("con1", datos)).ok).toBe(false);
    H.usuario = { id: 7 };
    B.datos.fotofficeMiDiaAjustes[0]!.encendido = false;
    expect((await guardarConteoAccion("con1", datos)).ok).toBe(false);
    expect(H.guardar).not.toHaveBeenCalled();
  });
});
