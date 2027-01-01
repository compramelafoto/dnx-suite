import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("@/lib/circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

const H = vi.hoisted(() => ({
  usuario: { id: 7 } as { id: number } | null,
  workspace: { id: "ws-1", name: "DNX" } as { id: string; name: string } | null,
  rol: "STAFF" as string | null,
  revalidadas: [] as string[],
  enlace: vi.fn(),
  resolver: vi.fn(),
}));

vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: (ruta: string) => H.revalidadas.push(ruta) }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => H.usuario }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => H.workspace }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: async () => H.rol }));
vi.mock("@/lib/mi-dia/telegram", () => ({ generarEnlaceTelegram: H.enlace }));
// Arrastra a los agentes (y su SDK de Claude): tiene sus propias pruebas.
vi.mock("@/lib/mi-dia/resolver-aprobacion", () => ({ resolverAprobacion: H.resolver }));

const { tildarDesdeMiDia, noAplicaDesdeMiDia, conectarTelegram, resolverDesdeMiDia } = await import("./acciones");

const WS = "ws-1";
const YO = 7;
const OTRA = 8;

function tarea(id: string, datos: Record<string, unknown> = {}) {
  B.agregar("fotofficeTask", { id, workspaceId: WS, subjectType: "PROYECTO", subjectId: "pr1", title: id, assigneeUserId: YO, noAplicaAt: null, noAplicaByUserId: null, ...datos });
}
const fila = (id: string) => B.datos.fotofficeTask.find((t) => t.id === id)!;

beforeEach(() => {
  B.vaciar();
  H.usuario = { id: YO };
  H.workspace = { id: WS, name: "DNX" };
  H.rol = "STAFF";
  H.revalidadas = [];
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00.000Z") });
});

describe("tildarDesdeMiDia", () => {
  it("tilda la tarea propia a nombre de quien está en sesión y refresca «Mi día»", async () => {
    tarea("t1");
    expect(await tildarDesdeMiDia("t1", true)).toEqual({ ok: true });
    expect(fila("t1").doneAt).toBeInstanceOf(Date);
    expect(fila("t1").doneByUserId).toBe(YO);
    expect(H.revalidadas).toEqual(["/mi-dia"]);
  });

  it("no deja tildar ni destildar a mano la aprobación de las tarjetas", async () => {
    tarea("t1", { origenKey: "tarjetas:a1:7" });
    tarea("t2", { origenKey: "tarjetas:a1:8", doneAt: new Date() });
    expect(await tildarDesdeMiDia("t1", true)).toMatchObject({ ok: false });
    expect(await tildarDesdeMiDia("t2", false)).toMatchObject({ ok: false });
    expect(fila("t1").doneAt).toBeNull();
  });

  it("destilda una tarea hecha", async () => {
    tarea("t1", { doneAt: new Date("2026-12-22T12:00:00Z"), doneByUserId: YO });
    expect(await tildarDesdeMiDia("t1", false)).toEqual({ ok: true });
    expect(fila("t1")).toMatchObject({ doneAt: null, doneByUserId: null });
  });

  it("una persona del equipo no puede tildar la tarea de otra", async () => {
    tarea("t1", { assigneeUserId: OTRA });
    expect(await tildarDesdeMiDia("t1", true)).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    expect(fila("t1").doneAt).toBeNull();
    expect(H.revalidadas).toEqual([]);
  });

  it("dueño y administrador sí pueden tildar la tarea de otra persona", async () => {
    tarea("t1", { assigneeUserId: OTRA });
    tarea("t2", { assigneeUserId: OTRA });
    H.rol = "WORKSPACE_OWNER";
    expect(await tildarDesdeMiDia("t1", true)).toEqual({ ok: true });
    H.rol = "WORKSPACE_ADMIN";
    expect(await tildarDesdeMiDia("t2", true)).toEqual({ ok: true });
    expect(fila("t1").doneByUserId).toBe(YO);
    expect(fila("t2").doneByUserId).toBe(YO);
  });

  it("sin sesión o sin espacio activo no toca nada", async () => {
    tarea("t1");
    H.usuario = null;
    expect((await tildarDesdeMiDia("t1", true)).ok).toBe(false);
    H.usuario = { id: YO };
    H.workspace = null;
    expect((await tildarDesdeMiDia("t1", true)).ok).toBe(false);
    expect(fila("t1").doneAt).toBeNull();
  });

  it("no encuentra una tarea de otro espacio", async () => {
    tarea("t1", { workspaceId: "ws-otro" });
    expect(await tildarDesdeMiDia("t1", true)).toEqual({ ok: false, error: "No se encontró la tarea." });
    expect(fila("t1").doneAt).toBeNull();
  });

  it("con «Mi día» apagado no toca nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.encendido = false;
    tarea("t1");
    expect(await tildarDesdeMiDia("t1", true)).toEqual({ ok: false, error: "«Mi día» no está encendido." });
    expect(fila("t1").doneAt).toBeNull();
  });

  it("encendido sin fecha de encendido cuenta como apagado: no toca nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.encendidoDesde = null;
    tarea("t1");
    expect(await tildarDesdeMiDia("t1", true)).toEqual({ ok: false, error: "«Mi día» no está encendido." });
    expect(fila("t1").doneAt).toBeNull();
  });

  it("rechaza datos con forma rara", async () => {
    tarea("t1");
    expect((await tildarDesdeMiDia("", true)).ok).toBe(false);
    expect((await tildarDesdeMiDia("t1", "sí" as unknown as boolean)).ok).toBe(false);
    expect(fila("t1").doneAt).toBeNull();
  });
});

describe("noAplicaDesdeMiDia", () => {
  it("marca «No aplica» una tarea propia no obligatoria", async () => {
    tarea("t1", { required: false });
    expect(await noAplicaDesdeMiDia("t1")).toEqual({ ok: true });
    expect(fila("t1").noAplicaAt).toBeInstanceOf(Date);
    expect(fila("t1").noAplicaByUserId).toBe(YO);
    expect(fila("t1").doneAt).toBeNull();
    expect(H.revalidadas).toEqual(["/mi-dia"]);
  });

  it("no acepta una obligatoria: seguiría trabando su etapa", async () => {
    tarea("t1", { required: true });
    expect(await noAplicaDesdeMiDia("t1")).toEqual({ ok: false, error: "Una tarea obligatoria no se puede marcar «No aplica»." });
    expect(fila("t1").noAplicaAt).toBeNull();
  });

  it("no acepta una tarea ya hecha", async () => {
    tarea("t1", { doneAt: new Date("2026-12-22T12:00:00Z") });
    expect(await noAplicaDesdeMiDia("t1")).toEqual({ ok: false, error: "Esa tarea ya está hecha." });
    expect(fila("t1").noAplicaAt).toBeNull();
  });

  it("una persona del equipo no puede marcar la tarea de otra; quien administra sí", async () => {
    tarea("t1", { assigneeUserId: OTRA });
    expect((await noAplicaDesdeMiDia("t1")).ok).toBe(false);
    expect(fila("t1").noAplicaAt).toBeNull();
    H.rol = "WORKSPACE_ADMIN";
    expect(await noAplicaDesdeMiDia("t1")).toEqual({ ok: true });
    expect(fila("t1").noAplicaByUserId).toBe(YO);
  });

  it("marcarla dos veces no cambia la primera marca", async () => {
    const antes = new Date("2026-12-21T12:00:00Z");
    tarea("t1", { noAplicaAt: antes, noAplicaByUserId: OTRA });
    expect(await noAplicaDesdeMiDia("t1")).toEqual({ ok: true });
    expect(fila("t1")).toMatchObject({ noAplicaAt: antes, noAplicaByUserId: OTRA });
  });
});

describe("conectarTelegram", () => {
  it("prepara el enlace para quien está en sesión, en su espacio activo", async () => {
    H.enlace.mockReset().mockResolvedValue("https://t.me/dnx_agentes_bot?start=ABCDEFGH23");
    expect(await conectarTelegram()).toEqual({ ok: true, enlace: "https://t.me/dnx_agentes_bot?start=ABCDEFGH23" });
    expect(H.enlace).toHaveBeenCalledWith(WS, YO);
  });

  it("sin sesión o con «Mi día» apagado no hay enlace", async () => {
    H.enlace.mockReset();
    H.usuario = null;
    expect(await conectarTelegram()).toEqual({ ok: false, error: "No tenés permiso para hacer esto." });
    H.usuario = { id: YO };
    B.datos.fotofficeMiDiaAjustes[0]!.encendido = false;
    expect(await conectarTelegram()).toEqual({ ok: false, error: "«Mi día» no está encendido." });
    expect(H.enlace).not.toHaveBeenCalled();
  });

  it("sin bot de agentes conectado lo explica", async () => {
    H.enlace.mockReset().mockResolvedValue(null);
    expect(await conectarTelegram()).toMatchObject({ ok: false, error: expect.stringContaining("bot de Telegram") });
  });
});

describe("resolverDesdeMiDia", () => {
  const pedido = { agente: "PERIODISTA", tipo: "NOTA", id: "n1", accion: "APROBAR" } as const;

  beforeEach(() => {
    H.resolver.mockReset().mockResolvedValue({ ok: true, texto: "Aprobada" });
  });

  it("resuelve a nombre de quien está en sesión, con el respaldo del espacio, y refresca", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.respaldoUserId = OTRA;
    expect(await resolverDesdeMiDia(pedido)).toEqual({ ok: true, texto: "Aprobada" });
    expect(H.resolver).toHaveBeenCalledWith({ workspaceId: WS, userId: YO, respaldoUserId: OTRA, esAdmin: false }, pedido, expect.any(Date));
    expect(H.revalidadas).toEqual(["/mi-dia"]);
  });

  it("sin sesión, apagado o con datos raros no llama a nada", async () => {
    expect((await resolverDesdeMiDia({ ...pedido, accion: "BORRAR" as never })).ok).toBe(false);
    expect((await resolverDesdeMiDia({ ...pedido, id: "" })).ok).toBe(false);
    H.usuario = null;
    expect((await resolverDesdeMiDia(pedido)).ok).toBe(false);
    H.usuario = { id: YO };
    B.datos.fotofficeMiDiaAjustes[0]!.encendido = false;
    expect(await resolverDesdeMiDia(pedido)).toEqual({ ok: false, texto: "«Mi día» no está encendido." });
    expect(H.resolver).not.toHaveBeenCalled();
  });
});

describe("resolverDesdeMiDia: seguimiento de consultas", () => {
  const pedir = { agente: "SEGUIMIENTO" as const, tipo: "SEGUIMIENTO" as const, id: "seg1" };

  it("acepta «perdida» con su motivo y lo pasa", async () => {
    H.resolver.mockReset().mockResolvedValue({ ok: true, texto: "Listo" });
    expect(await resolverDesdeMiDia({ ...pedir, accion: "PERDIDA", motivoId: "m1" })).toEqual({ ok: true, texto: "Listo" });
    expect(H.resolver.mock.calls[0]![1]).toEqual({ ...pedir, accion: "PERDIDA", pedido: undefined, motivoId: "m1" });
  });

  it("«posponer» y «perdida» sólo para Seguimiento", async () => {
    H.resolver.mockReset();
    const r = await resolverDesdeMiDia({ agente: "PERIODISTA", tipo: "NOTA", id: "n1", accion: "PERDIDA" });
    expect(r.ok).toBe(false);
    expect(H.resolver).not.toHaveBeenCalled();
  });
});
