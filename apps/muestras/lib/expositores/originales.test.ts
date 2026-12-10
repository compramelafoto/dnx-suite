import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  culturalExhibitorWork: { findFirst: vi.fn(), findUnique: vi.fn() },
  culturalActivity: { findUnique: vi.fn() },
}));
const usuarioActual = vi.hoisted(() => ({ valor: null as null | { id: number; esSuperAdmin: boolean; email: string; name: string | null } }));
const r2 = vi.hoisted(() => ({
  urlDeSubida: vi.fn(),
  cabeceraPrivado: vi.fn(),
  leerInicioPrivado: vi.fn(),
  copiarPrivado: vi.fn(),
  borrarPrivado: vi.fn(),
  urlDeDescargaPrivada: vi.fn(),
}));
vi.mock("@repo/db", () => ({ prisma: db }));
vi.mock("@/lib/usuario", () => ({ getUsuario: async () => usuarioActual.valor }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/ventas/r2-privado", () => r2);

const { confirmarOriginalExpositor, pedirSubidaDeOriginalExpositor } = await import("./originales");
const { descargarOriginalDeExpositor } = await import("./originales-consultas");
const { resetRateLimit } = await import("@/lib/limite");

const DIA = 86_400_000;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
let obra: Record<string, unknown> & { exhibitor: Record<string, unknown> & { activity: Record<string, unknown> } };
function nuevaObra() {
  return {
    id: "w1", status: "APPROVED", activityId: "a1", activityWorkId: "aw1", exhibitorId: "e1", title: "Silos",
    exhibitor: {
      id: "e1", userId: 7, status: "ACTIVE", activityId: "a1", profile: { bio: "x" },
      activity: {
        id: "a1", type: "MUESTRA", reviewStatus: "APPROVED", isCancelled: false,
        startsAt: new Date(Date.now() - DIA), endsAt: new Date(Date.now() + 30 * DIA), exhibitorLink: null,
      },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimit();
  usuarioActual.valor = { id: 7, esSuperAdmin: false, email: "a@x", name: "Ana" };
  obra = nuevaObra();
  // Como `obraPropia`: sólo si es de la cuenta.
  db.culturalExhibitorWork.findFirst.mockImplementation(async ({ where }: { where: { id: string; exhibitor: { userId: number } } }) =>
    where.id === obra.id && where.exhibitor.userId === obra.exhibitor.userId ? obra : null,
  );
  r2.urlDeSubida.mockResolvedValue("https://r2.test/firmada");
  r2.cabeceraPrivado.mockResolvedValue({ bytes: 25_000_000, contentType: "image/jpeg", metadata: {} });
  r2.leerInicioPrivado.mockResolvedValue(JPEG);
  r2.copiarPrivado.mockResolvedValue(undefined);
  r2.borrarPrivado.mockResolvedValue(undefined);
  r2.urlDeDescargaPrivada.mockResolvedValue("https://r2.test/bajar");
});

describe("pedir la subida del original", () => {
  it("de una obra propia en juego: URL firmada a una clave temporal de esa obra", async () => {
    const r = await pedirSubidaDeOriginalExpositor("w1", { mime: "image/tiff", bytes: 90_000_000 });
    expect(r).toMatchObject({ ok: true, url: "https://r2.test/firmada" });
    if (!r.ok) throw new Error();
    expect(r.clave).toMatch(/^originales-expositores\/a1\/w1\.subida-[a-z0-9]{12}$/);
    expect(r2.urlDeSubida).toHaveBeenCalledWith(r.clave, "image/tiff", 90_000_000);
  });
  it("sin sesión, de otra cuenta, sacada, o con la muestra cancelada o cerrada: no", async () => {
    usuarioActual.valor = null;
    expect((await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 10 })).ok).toBe(false);
    usuarioActual.valor = { id: 8, esSuperAdmin: false, email: "b@x", name: "B" };
    expect(await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 10 })).toEqual({ ok: false, errores: ["La obra no existe."] });
    usuarioActual.valor = { id: 7, esSuperAdmin: false, email: "a@x", name: "Ana" };
    obra.status = "REMOVED";
    expect((await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 10 })).ok).toBe(false);
    obra = nuevaObra();
    obra.exhibitor.status = "REMOVED";
    expect(await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 10 })).toEqual({ ok: false, errores: ["Quien organiza te sacó de esta muestra."] });
    obra = nuevaObra();
    obra.exhibitor.activity.isCancelled = true;
    expect(await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 10 })).toEqual({ ok: false, errores: ["La muestra está cancelada."] });
    obra = nuevaObra();
    obra.exhibitor.activity.endsAt = new Date(Date.now() - 2 * DIA);
    obra.exhibitor.activity.startsAt = new Date(Date.now() - 20 * DIA);
    expect(await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 10 })).toEqual({ ok: false, errores: ["La muestra ya cerró."] });
    expect(r2.urlDeSubida).not.toHaveBeenCalled();
  });
  it("tipo o tamaño fuera de regla: no se firma nada", async () => {
    expect((await pedirSubidaDeOriginalExpositor("w1", { mime: "image/webp", bytes: 10 })).ok).toBe(false);
    expect((await pedirSubidaDeOriginalExpositor("w1", { mime: "image/jpeg", bytes: 101 * 1024 * 1024 })).ok).toBe(false);
    expect(r2.urlDeSubida).not.toHaveBeenCalled();
  });
});

describe("confirmar el original", () => {
  const CLAVE = "originales-expositores/a1/w1.subida-abcdefghijkl";
  it("revisa la firma, copia a la clave final con el nombre en la metadata y borra la temporal", async () => {
    const r = await confirmarOriginalExpositor("w1", CLAVE, "Silos al amanecer.jpg");
    expect(r).toEqual({ ok: true, original: { nombre: "Silos al amanecer.jpg", bytes: 25_000_000, mime: "image/jpeg" } });
    expect(r2.copiarPrivado).toHaveBeenCalledWith(CLAVE, "originales-expositores/a1/w1", {
      contentType: "image/jpeg",
      metadata: { nombre: "Silos%20al%20amanecer.jpg", bytes: "25000000", tipo: "image/jpeg", "subido-por": "7" },
    });
    expect(r2.borrarPrivado).toHaveBeenCalledWith(CLAVE);
  });
  it("una clave de otra obra no se toca", async () => {
    const r = await confirmarOriginalExpositor("w1", "originales-expositores/a1/w2.subida-abcdefghijkl", "x.jpg");
    expect(r.ok).toBe(false);
    expect(r2.cabeceraPrivado).not.toHaveBeenCalled();
    expect(r2.borrarPrivado).not.toHaveBeenCalled();
  });
  it("un archivo que no es imagen: se borra y no pisa el original", async () => {
    r2.leerInicioPrivado.mockResolvedValue(new TextEncoder().encode("<html>"));
    const r = await confirmarOriginalExpositor("w1", CLAVE, "x.jpg");
    expect(r.ok).toBe(false);
    expect(r2.copiarPrivado).not.toHaveBeenCalled();
    expect(r2.borrarPrivado).toHaveBeenCalledWith(CLAVE);
  });
  it("más pesado que el tope: se borra", async () => {
    r2.cabeceraPrivado.mockResolvedValue({ bytes: 200 * 1024 * 1024, contentType: "image/jpeg", metadata: {} });
    expect((await confirmarOriginalExpositor("w1", CLAVE, "x.jpg")).ok).toBe(false);
    expect(r2.copiarPrivado).not.toHaveBeenCalled();
    expect(r2.borrarPrivado).toHaveBeenCalledWith(CLAVE);
  });
});

describe("descargar el original", () => {
  const conObra = (dueno = 7) =>
    db.culturalExhibitorWork.findUnique.mockResolvedValue({ id: "w1", activityId: "a1", title: "Silos", exhibitor: { activityId: "a1", userId: dueno, displayName: "Ana Pérez" } });
  const conRol = (proposedByUserId: number, members: { userId: number; role: string; status: string }[] = []) =>
    db.culturalActivity.findUnique.mockResolvedValue({ proposedByUserId, members });

  it("quien organiza: redirige a la URL firmada, como adjunto con el nombre original", async () => {
    usuarioActual.valor = { id: 1, esSuperAdmin: false, email: "o@x", name: "Org" };
    conObra();
    conRol(1);
    r2.cabeceraPrivado.mockResolvedValue({ bytes: 10, contentType: "image/tiff", metadata: { nombre: "Silos%20final.tif" } });
    const res = await descargarOriginalDeExpositor("w1");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://r2.test/bajar");
    expect(r2.urlDeDescargaPrivada).toHaveBeenCalledWith("originales-expositores/a1/w1", {
      contentDisposition: `attachment; filename="Silos final.tif"; filename*=UTF-8''Silos%20final.tif`,
      contentType: "image/tiff",
    });
  });
  it("sin nombre guardado: <Autor> - <Título>", async () => {
    usuarioActual.valor = { id: 1, esSuperAdmin: false, email: "o@x", name: "Org" };
    conObra();
    conRol(1);
    await descargarOriginalDeExpositor("w1");
    expect(r2.urlDeDescargaPrivada.mock.calls[0]![1].contentDisposition).toContain(`filename="Ana Perez - Silos.jpg"`);
  });
  it("coorganización y super admin, sí; quien sólo edita textos o es ajeno, 404", async () => {
    conObra();
    usuarioActual.valor = { id: 2, esSuperAdmin: false, email: "c@x", name: "Co" };
    conRol(1, [{ userId: 2, role: "CO_ORGANIZER", status: "ACTIVE" }]);
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(302);
    usuarioActual.valor = { id: 3, esSuperAdmin: true, email: "s@x", name: "Super" };
    conRol(1);
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(302);
    usuarioActual.valor = { id: 4, esSuperAdmin: false, email: "t@x", name: "Textos" };
    conRol(1, [{ userId: 4, role: "TEXT_EDITOR", status: "ACTIVE" }]);
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(404);
    usuarioActual.valor = { id: 5, esSuperAdmin: false, email: "x@x", name: "Ajeno" };
    conRol(1);
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(404);
  });
  it("quien lo subió también lo baja; sin sesión o sin archivo, 404", async () => {
    conObra(7);
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(302);
    expect(db.culturalActivity.findUnique).not.toHaveBeenCalled();
    r2.cabeceraPrivado.mockResolvedValue(null);
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(404);
    usuarioActual.valor = null;
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(404);
    expect((await descargarOriginalDeExpositor("../x")).status).toBe(404);
  });
  it("una obra cuya muestra no coincide con la de su participación: 404", async () => {
    db.culturalExhibitorWork.findUnique.mockResolvedValue({ id: "w1", activityId: "a1", title: "S", exhibitor: { activityId: "a2", userId: 7, displayName: "Ana" } });
    expect((await descargarOriginalDeExpositor("w1")).status).toBe(404);
  });
});
