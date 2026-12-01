import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("./fotos", () => ({ borrarFoto: vi.fn() }));
vi.mock("./almacen", () => ({ urlsDeLecturaPorLote: vi.fn() }));

const P = await import("./presentacion-servidor");
const G = await import("./galerias");
const { MENSAJES_GALERIA: M } = await import("./acceso");

const ctx = (gallery: "NONE" | "VIEW" | "MANAGE", workspaceId = "ws-1") => ({
  workspaceId, userId: 7, userLabel: "Ana", role: "STAFF", acceso: { role: "STAFF", levels: { gallery } } as never,
});
const GESTIONA = ctx("MANAGE");
const BUENOS = { coverStyle: "NOCHE", gridStyle: "CUADRADA", foco: { x: 0.2, y: 0.8 } };

beforeEach(() => {
  B.vaciar();
  B.agregar("fotofficeProyecto", { id: "pr1", workspaceId: "ws-1", number: "PY-1", name: "Boda", clientId: "c1", ownerUserId: 3 });
  B.agregar("fotofficeGaleria", { id: "g1", workspaceId: "ws-1", proyectoId: "pr1", number: "G-1", name: "Boda" });
  B.agregar("fotofficeGaleria", { id: "g-ajena", workspaceId: "ws-2", proyectoId: "pr-x", number: "G-9", name: "Ajena" });
});

describe("guardar la presentación de una galería", () => {
  it("guarda portada, grilla y foco, y registra el evento", async () => {
    expect(await P.guardarPresentacionGaleria(GESTIONA, "g1", BUENOS)).toEqual({ ok: true });
    expect(B.datos.fotofficeGaleria.find((g) => g.id === "g1")).toMatchObject({ coverStyle: "NOCHE", gridStyle: "CUADRADA", coverFocusX: 0.2, coverFocusY: 0.8 });
    expect(B.datos.fotofficeGaleriaEvento.map((e) => e.type)).toEqual(["GALERIA_DISENO_EDITADO"]);
  });
  it("sin foco deja las columnas del foco vacías", async () => {
    await P.guardarPresentacionGaleria(GESTIONA, "g1", BUENOS);
    await P.guardarPresentacionGaleria(GESTIONA, "g1", { ...BUENOS, foco: null });
    expect(B.datos.fotofficeGaleria.find((g) => g.id === "g1")).toMatchObject({ coverFocusX: null, coverFocusY: null });
  });
  it("una galería de otro workspace no se toca", async () => {
    expect(await P.guardarPresentacionGaleria(GESTIONA, "g-ajena", BUENOS)).toEqual({ ok: false, error: M.noExiste });
    expect(B.datos.fotofficeGaleria.find((g) => g.id === "g-ajena")).toMatchObject({ coverStyle: "TAPA", gridStyle: "JUSTIFICADA" });
    expect(B.datos.fotofficeGaleriaEvento).toHaveLength(0);
  });
  it("exige Gestionar y datos válidos", async () => {
    expect(await P.guardarPresentacionGaleria(ctx("VIEW"), "g1", BUENOS)).toEqual({ ok: false, error: M.sinPermiso });
    expect((await P.guardarPresentacionGaleria(GESTIONA, "g1", { ...BUENOS, coverStyle: "X" })).ok).toBe(false);
    expect((await P.guardarPresentacionGaleria(GESTIONA, "../x", BUENOS)).ok).toBe(false);
    expect(B.datos.fotofficeGaleriaEvento).toHaveLength(0);
  });
});

describe("valores predeterminados", () => {
  it("una galería nueva copia la portada y la grilla de los ajustes", async () => {
    B.agregar("fotofficeGaleriaAjustes", { workspaceId: "ws-1", defaultCoverStyle: "MARCO", defaultGridStyle: "RELATO" });
    const r = await G.crearGaleria(GESTIONA, { proyectoId: "pr1" });
    if (!r.ok) throw new Error(r.error);
    expect(B.datos.fotofficeGaleria.find((g) => g.id === r.id)).toMatchObject({ coverStyle: "MARCO", gridStyle: "RELATO" });
  });
});
