import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));

const S = await import("./secciones");
const { MENSAJES_GALERIA: M } = await import("./acceso");

const ctx = (gallery: "NONE" | "VIEW" | "MANAGE", workspaceId = "ws-1") => ({
  workspaceId, userId: 7, userLabel: "Ana", role: "STAFF", acceso: { role: "STAFF", levels: { gallery } } as never,
});
const GESTIONA = ctx("MANAGE");
const ERROR_NOMBRE = "El nombre de la sección tiene que tener entre 1 y 60 letras.";

function foto(id: string, galeriaId = "g1", workspaceId = "ws-1") {
  B.agregar("fotofficeGaleriaFoto", { id, workspaceId, galeriaId, fileName: `${id}.jpg`, originalKey: `k/${id}` });
}
const seccionDeFoto = (id: string) => B.datos.fotofficeGaleriaFoto.find((f) => f.id === id)?.seccionId;

beforeEach(() => {
  B.vaciar();
  B.agregar("fotofficeGaleria", { id: "g1", workspaceId: "ws-1", proyectoId: "pr1", number: "G-1", name: "Boda" });
  B.agregar("fotofficeGaleria", { id: "g2", workspaceId: "ws-1", proyectoId: "pr1", number: "G-2", name: "Otra" });
  B.agregar("fotofficeGaleria", { id: "g-ajena", workspaceId: "ws-2", proyectoId: "pr-x", number: "G-9", name: "Ajena" });
});

async function crear(nombre: string, galeriaId = "g1") {
  const r = await S.crearSeccion(GESTIONA, galeriaId, { nombre });
  if (!r.ok) throw new Error(r.error);
  return r.seccion;
}

describe("crear y listar secciones", () => {
  it("«Ceremonia» y «Fiesta» quedan con orden 0 y 1 y registran el evento", async () => {
    const a = await crear("Ceremonia");
    const b = await crear("Fiesta");
    expect([a.orden, b.orden]).toEqual([0, 1]);
    expect((await S.listarSecciones(GESTIONA, "g1")).map((s) => s.nombre)).toEqual(["Ceremonia", "Fiesta"]);
    expect(B.datos.fotofficeGaleriaEvento.map((e) => e.type)).toEqual(["GALERIA_SECCIONES_EDITADAS", "GALERIA_SECCIONES_EDITADAS"]);
  });
  it("recorta el nombre y deja el texto vacío como null", async () => {
    const r = await S.crearSeccion(GESTIONA, "g1", { nombre: "  Civil ", texto: "   " });
    expect(r).toMatchObject({ ok: true, seccion: { nombre: "Civil", texto: null } });
  });
  it("un nombre vacío o de 61 letras da el error del nombre", async () => {
    expect(await S.crearSeccion(GESTIONA, "g1", { nombre: "   " })).toEqual({ ok: false, error: ERROR_NOMBRE });
    expect(await S.crearSeccion(GESTIONA, "g1", { nombre: "a".repeat(61) })).toEqual({ ok: false, error: ERROR_NOMBRE });
    expect((await S.crearSeccion(GESTIONA, "g1", { nombre: "a".repeat(60) })).ok).toBe(true);
  });
  it("un texto de más de 400 letras se rechaza", async () => {
    expect((await S.crearSeccion(GESTIONA, "g1", { nombre: "X", texto: "a".repeat(401) })).ok).toBe(false);
  });
  it("hasta 30 secciones por galería: la 31 se rechaza con el mensaje y no se crea; otra galería no cuenta", async () => {
    for (let i = 1; i <= 30; i++) await crear(`Sección ${i}`);
    expect(S.MAX_SECCIONES_POR_GALERIA).toBe(30);
    expect(await S.crearSeccion(GESTIONA, "g1", { nombre: "Una más" })).toEqual({ ok: false, error: "Una galería puede tener hasta 30 secciones." });
    expect(B.datos.fotofficeGaleriaSeccion.filter((s) => s.galeriaId === "g1")).toHaveLength(30);
    expect((await S.crearSeccion(GESTIONA, "g2", { nombre: "Otra" })).ok).toBe(true);
  });
  it("exige Gestionar y no toca galerías de otro workspace", async () => {
    expect(await S.crearSeccion(ctx("VIEW"), "g1", { nombre: "X" })).toEqual({ ok: false, error: M.sinPermiso });
    expect(await S.crearSeccion(GESTIONA, "g-ajena", { nombre: "X" })).toEqual({ ok: false, error: M.noExiste });
    expect(await S.listarSecciones(ctx("VIEW"), "g1")).toEqual([]);
    expect(B.datos.fotofficeGaleriaSeccion).toHaveLength(0);
  });
});

describe("editar y borrar", () => {
  it("edita nombre y texto", async () => {
    const a = await crear("Ceremonia");
    const r = await S.editarSeccion(GESTIONA, a.id, { nombre: "Iglesia", texto: "El sí" });
    expect(r).toMatchObject({ ok: true, seccion: { id: a.id, nombre: "Iglesia", texto: "El sí" } });
    expect((await S.editarSeccion(GESTIONA, a.id, { nombre: "" })).ok).toBe(false);
  });
  it("borrar una sección deja sus fotos con seccionId null", async () => {
    const a = await crear("Ceremonia");
    foto("f1"); foto("f2");
    await S.asignarFotosASeccion(GESTIONA, "g1", ["f1", "f2"], a.id);
    expect(seccionDeFoto("f1")).toBe(a.id);
    expect(await S.borrarSeccion(GESTIONA, a.id)).toEqual({ ok: true });
    expect(B.datos.fotofficeGaleriaSeccion).toHaveLength(0);
    expect(seccionDeFoto("f1")).toBeNull();
    expect(seccionDeFoto("f2")).toBeNull();
    expect(B.datos.fotofficeGaleriaFoto).toHaveLength(2);
  });
  it("no borra la sección de otro workspace", async () => {
    B.agregar("fotofficeGaleriaSeccion", { id: "s-ajena", workspaceId: "ws-2", galeriaId: "g-ajena", name: "X" });
    expect((await S.borrarSeccion(GESTIONA, "s-ajena")).ok).toBe(false);
    expect(B.datos.fotofficeGaleriaSeccion).toHaveLength(1);
  });
});

describe("ordenar", () => {
  it("reordena cuando los ids son exactamente los de la galería", async () => {
    const a = await crear("A"); const b = await crear("B");
    expect(await S.ordenarSecciones(GESTIONA, "g1", [b.id, a.id])).toEqual({ ok: true });
    expect((await S.listarSecciones(GESTIONA, "g1")).map((s) => s.nombre)).toEqual(["B", "A"]);
  });
  it("ids de más, de menos, repetidos o de otra galería dan error", async () => {
    const a = await crear("A"); const b = await crear("B"); const c = await crear("C", "g2");
    expect((await S.ordenarSecciones(GESTIONA, "g1", [a.id])).ok).toBe(false);
    expect((await S.ordenarSecciones(GESTIONA, "g1", [a.id, b.id, c.id])).ok).toBe(false);
    expect((await S.ordenarSecciones(GESTIONA, "g1", [a.id, a.id])).ok).toBe(false);
    expect((await S.ordenarSecciones(GESTIONA, "g1", [a.id, c.id])).ok).toBe(false);
    expect((await S.listarSecciones(GESTIONA, "g1")).map((s) => s.nombre)).toEqual(["A", "B"]);
  });
});

describe("asignar fotos", () => {
  it("una foto de otra galería da ok:false y no cambia nada", async () => {
    const a = await crear("A");
    foto("f1"); foto("f-otra", "g2");
    expect((await S.asignarFotosASeccion(GESTIONA, "g1", ["f1", "f-otra"], a.id)).ok).toBe(false);
    expect(seccionDeFoto("f1")).toBeNull();
  });
  it("una sección de otra galería da ok:false", async () => {
    const c = await crear("C", "g2");
    foto("f1");
    expect((await S.asignarFotosASeccion(GESTIONA, "g1", ["f1"], c.id)).ok).toBe(false);
  });
  it("con null las deja sin sección", async () => {
    const a = await crear("A");
    foto("f1");
    await S.asignarFotosASeccion(GESTIONA, "g1", ["f1"], a.id);
    expect(await S.asignarFotosASeccion(GESTIONA, "g1", ["f1"], null)).toEqual({ ok: true });
    expect(seccionDeFoto("f1")).toBeNull();
  });
});
