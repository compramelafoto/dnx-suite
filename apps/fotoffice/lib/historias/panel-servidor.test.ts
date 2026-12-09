import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  historia: {
    findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(async (_a: any) => ({})), updateMany: vi.fn(async (_a: any) => ({ count: 1 })),
    delete: vi.fn(async (_a: any) => ({})), create: vi.fn(async (_a: any) => ({ id: "h-nueva" })),
    deleteMany: vi.fn(async (_a: any) => ({ count: 1 })),
  },
  solicitud: { findUnique: vi.fn(), findMany: vi.fn(async (_a: any) => [] as any[]), updateMany: vi.fn(async (_a: any) => ({ count: 1 })) },
  galeria: { findFirst: vi.fn(), findMany: vi.fn(async (_a: any) => [] as any[]), update: vi.fn(async (_a: any) => ({})) },
  proveedor: { deleteMany: vi.fn((a: any) => ({ op: "deleteMany", a })), createMany: vi.fn((a: any) => ({ op: "createMany", a })) },
  cuenta: { findMany: vi.fn(async (_a: any) => [] as any[]) },
  transaction: vi.fn(async (ops: any): Promise<any> => (typeof ops === "function" ? ops({ fotofficeHistoria: H.historia, dnxSocialPublishRequest: H.solicitud, fotofficeGaleria: H.galeria }) : ops)),
  prepararUna: vi.fn(async (_id: string) => {}),
  publicarUna: vi.fn(async (_id: string, _o: any) => "PUBLICADA"),
  leerAjustes: vi.fn(),
  url: vi.fn(async (k: string) => `https://firmada/${k}`),
  sincProv: vi.fn(async (_g: string) => ({ agregados: 2 })),
  sincProt: vi.fn(async (_g: string) => ({ agregados: 1 })),
}));

vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeHistoria: H.historia,
    dnxSocialPublishRequest: H.solicitud,
    fotofficeGaleria: H.galeria,
    fotofficeGaleriaProveedor: H.proveedor,
    dnxSocialAccount: H.cuenta,
    $transaction: H.transaction,
  },
}));
vi.mock("./preparar", () => ({ prepararUna: H.prepararUna }));
vi.mock("./publicar", () => ({ publicarUna: H.publicarUna }));
vi.mock("./ajustes", () => ({ leerAjustes: H.leerAjustes }));
vi.mock("./almacen-historias", () => ({ urlFirmadaHistoria: H.url }));
vi.mock("./proveedores-servidor", () => ({
  sincronizarProveedoresDeGaleria: H.sincProv,
  sincronizarProtagonistasDeGaleria: H.sincProt,
  sincronizarNacimientoDeGaleria: async () => ({ agregados: 0 }),
  sincronizarNombreYFechaDeGaleria: async () => ({ nombre: false, fecha: false }),
}));

import {
  cargarCajaGaleria,
  cargarPanel,
  guardarHistoriasGaleria,
  guardarProveedores,
  listarAniversarios,
  publicarYa,
  rehacerHistoria,
  reintentarHistoria,
  releerCuestionario,
  sacarHistoria,
} from "./panel-servidor";

const AJUSTES = { publicar: false, porDiaPorCuenta: 5, porEvento: 3, horarios: ["10:00"], cuentaEstudioId: "ce", cuentaFotografiaId: null };

beforeEach(() => {
  vi.clearAllMocks();
  H.leerAjustes.mockResolvedValue(AJUSTES);
  H.historia.updateMany.mockResolvedValue({ count: 1 });
  H.solicitud.updateMany.mockResolvedValue({ count: 1 });
  H.historia.findMany.mockResolvedValue([]);
  process.env.DNX_SOCIAL_PUBLISHER_LIVE = "true";
});

describe("sacarHistoria", () => {
  it("busca sólo en el espacio de la sesión", async () => {
    H.historia.findFirst.mockResolvedValue(null);
    expect(await sacarHistoria("w", "h1")).toEqual({ ok: false, error: expect.any(String) });
    expect(H.historia.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "h1", workspaceId: "w" } }));
    expect(H.historia.updateMany).not.toHaveBeenCalled();
  });

  it("cancela la solicitud de publicación y deja la historia SACADA", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    expect((await sacarHistoria("w", "h1")).ok).toBe(true);
    expect(H.solicitud.updateMany).toHaveBeenCalledWith({
      where: { id: "s1", status: { in: ["SCHEDULED", "FAILED"] } },
      data: { status: "CANCELLED" },
    });
    expect(H.historia.updateMany).toHaveBeenCalledWith({
      where: { id: "h1", workspaceId: "w", estado: { in: ["PREPARANDO", "PROGRAMADA"] } },
      data: expect.objectContaining({ estado: "SACADA" }),
    });
  });

  it("si se está publicando en ese momento no la saca", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    H.solicitud.updateMany.mockResolvedValue({ count: 0 });
    H.solicitud.findUnique.mockResolvedValue({ status: "PUBLISHING" });
    const r = await sacarHistoria("w", "h1");
    expect(r.ok).toBe(false);
    expect(H.historia.updateMany).not.toHaveBeenCalled();
  });

  it("una ya publicada o sacada no se toca", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PUBLICADA", publishRequestId: "s1" });
    expect((await sacarHistoria("w", "h1")).ok).toBe(false);
    expect(H.solicitud.updateMany).not.toHaveBeenCalled();
  });

  it("cancela la solicitud y saca la historia en una sola transacción", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    expect((await sacarHistoria("w", "h1")).ok).toBe(true);
    expect(H.transaction).toHaveBeenCalledTimes(1);
    expect(typeof H.transaction.mock.calls[0]![0]).toBe("function");
  });

  it("si la historia dejó de estar en la cola después de cancelar, avisa (la transacción se deshace)", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    H.historia.updateMany.mockResolvedValue({ count: 0 });
    expect(await sacarHistoria("w", "h1")).toEqual({ ok: false, error: "Esta historia ya no está en la cola." });
  });
});

describe("rehacerHistoria", () => {
  const copia = {
    galeriaId: "g", motivo: "EVENTO", ordinal: 2, formato: "COLLAGE", cuenta: "ESTUDIO",
    scheduleAt: new Date("2026-12-10T13:00:00Z"), fotoIds: ["f1", "f2"],
  };
  const vieja = (publishRequestId: string | null) => ({ ...copia, publishRequestId });

  it("en una transacción cancela y libera la solicitud vieja y la reemplaza por una nueva a la misma hora; después la dibuja", async () => {
    H.historia.findFirst
      .mockResolvedValueOnce({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" })
      .mockResolvedValueOnce(vieja("s1"));
    expect((await rehacerHistoria("w", "h1")).ok).toBe(true);
    expect(H.transaction).toHaveBeenCalledTimes(1);
    const cancelar = H.solicitud.updateMany.mock.calls[0]![0];
    expect(cancelar.where).toEqual({ id: "s1", status: { in: ["SCHEDULED", "FAILED"] } });
    expect(cancelar.data.status).toBe("CANCELLED");
    expect(cancelar.data.idempotencyKey).toMatch(/^fotoffice:historia:h1:rehecha:\d+$/);
    expect(H.historia.findFirst.mock.calls[1]![0].where).toEqual({ id: "h1", workspaceId: "w", estado: { in: ["PREPARANDO", "PROGRAMADA"] } });
    expect(H.historia.delete).toHaveBeenCalledWith({ where: { id: "h1" } });
    expect(H.historia.create).toHaveBeenCalledWith({ data: { workspaceId: "w", ...copia, estado: "PREPARANDO" }, select: { id: true } });
    expect(H.prepararUna).toHaveBeenCalledWith("h-nueva");
  });

  it("si mientras tanto dejó de estar en la cola, no cancela la solicitud ni borra nada", async () => {
    H.historia.findFirst
      .mockResolvedValueOnce({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" })
      .mockResolvedValueOnce(null);
    expect((await rehacerHistoria("w", "h1")).ok).toBe(false);
    expect(H.solicitud.updateMany).not.toHaveBeenCalled();
    expect(H.historia.delete).not.toHaveBeenCalled();
    expect(H.prepararUna).not.toHaveBeenCalled();
  });

  it("si se está publicando, no la reemplaza", async () => {
    H.historia.findFirst
      .mockResolvedValueOnce({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" })
      .mockResolvedValueOnce(vieja("s1"));
    H.solicitud.updateMany.mockResolvedValue({ count: 0 });
    H.solicitud.findUnique.mockResolvedValue({ status: "PUBLISHING" });
    expect(await rehacerHistoria("w", "h1")).toEqual({ ok: false, error: expect.stringContaining("Se está publicando") });
    expect(H.historia.delete).not.toHaveBeenCalled();
    expect(H.historia.create).not.toHaveBeenCalled();
  });

  it("si no se puede dibujar, guarda el motivo en la nueva y avisa «No se pudo dibujar ahora»", async () => {
    H.historia.findFirst
      .mockResolvedValueOnce({ id: "h1", estado: "PREPARANDO", publishRequestId: null })
      .mockResolvedValueOnce(vieja(null));
    H.historia.update.mockResolvedValueOnce({ archivoKey: null });
    H.prepararUna.mockRejectedValueOnce(new Error("No quedan fotos buenas sin usar en la galería."));
    const r = await rehacerHistoria("w", "h1");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/^No se pudo dibujar ahora: No quedan fotos buenas/) });
    expect(H.historia.update).toHaveBeenCalledWith({
      where: { id: "h-nueva" }, data: { error: "No quedan fotos buenas sin usar en la galería." }, select: { archivoKey: true },
    });
  });

  it("si quedó dibujada pero no se pudo programar, avisa «No se pudo programar»", async () => {
    H.historia.findFirst
      .mockResolvedValueOnce({ id: "h1", estado: "PREPARANDO", publishRequestId: null })
      .mockResolvedValueOnce(vieja(null));
    H.historia.update.mockResolvedValueOnce({ archivoKey: "historias/w/h-nueva.jpg" });
    H.prepararUna.mockRejectedValueOnce(new Error("La cuenta @dnxestudio no está conectada."));
    expect(await rehacerHistoria("w", "h1")).toEqual({ ok: false, error: expect.stringMatching(/^No se pudo programar: La cuenta @dnxestudio/) });
  });
});

describe("galería apagada al rehacer o publicar ya", () => {
  it("rehacer: si la preparación la saltea (galería apagada) lo avisa", async () => {
    H.historia.findFirst
      .mockResolvedValueOnce({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" })
      .mockResolvedValueOnce({ galeriaId: "g", motivo: "EVENTO", ordinal: 2, formato: "COLLAGE", cuenta: "ESTUDIO", scheduleAt: new Date(), fotoIds: [], publishRequestId: "s1" });
    H.prepararUna.mockResolvedValueOnce("SALTEADA" as any);
    expect(await rehacerHistoria("w", "h1")).toEqual({ ok: false, error: expect.stringContaining("historias apagadas") });
  });

  it("publicar ya: una sin dibujar de una galería apagada no se publica", async () => {
    H.leerAjustes.mockResolvedValue({ ...AJUSTES, publicar: true });
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PREPARANDO", publishRequestId: null });
    H.prepararUna.mockResolvedValueOnce("SALTEADA" as any);
    expect(await publicarYa("w", "h1")).toEqual({ ok: false, error: expect.stringContaining("historias apagadas") });
    expect(H.publicarUna).not.toHaveBeenCalled();
  });
});

describe("publicarYa", () => {
  it("con «Publicar» encendido publica forzando (sin tocar la hora) y sin pedir confirmación", async () => {
    H.leerAjustes.mockResolvedValue({ ...AJUSTES, publicar: true });
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    expect(await publicarYa("w", "h1")).toEqual({ ok: true, mensaje: expect.any(String) });
    expect(H.publicarUna).toHaveBeenCalledWith("h1", { forzar: true });
    expect(H.historia.update).not.toHaveBeenCalled();
  });

  it("con «Publicar» apagado y sin confirmar: no publica", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    expect(await publicarYa("w", "h1")).toEqual({ ok: false, error: expect.stringContaining("«Publicar» está apagado") });
    expect(await publicarYa("w", "h1", { confirmado: "true" })).toMatchObject({ ok: false });
    expect(H.publicarUna).not.toHaveBeenCalled();
    expect(H.prepararUna).not.toHaveBeenCalled();
  });

  it("con «Publicar» apagado y confirmado: publica", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    expect((await publicarYa("w", "h1", { confirmado: true })).ok).toBe(true);
    expect(H.publicarUna).toHaveBeenCalledWith("h1", { forzar: true });
  });

  it("una que todavía no se dibujó se prepara primero", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PREPARANDO", publishRequestId: null });
    await publicarYa("w", "h1", { confirmado: true });
    expect(H.prepararUna).toHaveBeenCalledWith("h1");
    expect(H.publicarUna).toHaveBeenCalled();
  });

  it("dibujada pero sin poder programarse: «No se pudo programar» y no publica", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PREPARANDO", publishRequestId: null });
    H.historia.update.mockResolvedValueOnce({ archivoKey: "historias/w/h1.jpg" });
    H.prepararUna.mockRejectedValueOnce(new Error("La cuenta @dnxestudio no está conectada."));
    expect(await publicarYa("w", "h1", { confirmado: true })).toEqual({ ok: false, error: expect.stringMatching(/^No se pudo programar/) });
    expect(H.publicarUna).not.toHaveBeenCalled();
  });

  it("si Instagram la rechaza, devuelve el motivo legible", async () => {
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    H.publicarUna.mockResolvedValueOnce("FALLIDA");
    H.solicitud.findUnique.mockResolvedValue({ lastErrorMessage: "Instagram no pudo procesar la imagen." });
    expect(await publicarYa("w", "h1", { confirmado: true })).toEqual({ ok: false, error: expect.stringContaining("no pudo procesar la imagen") });
  });

  it("con la publicación real apagada en el servidor no llama a Instagram (aunque esté confirmado)", async () => {
    process.env.DNX_SOCIAL_PUBLISHER_LIVE = "false";
    H.historia.findFirst.mockResolvedValue({ id: "h1", estado: "PROGRAMADA", publishRequestId: "s1" });
    expect((await publicarYa("w", "h1", { confirmado: true })).ok).toBe(false);
    expect(H.publicarUna).not.toHaveBeenCalled();
  });
});

describe("reintentarHistoria", () => {
  const fallida = { id: "h1", estado: "FALLIDA", publishRequestId: "s1" };
  beforeEach(() => {
    H.historia.findFirst.mockResolvedValue(fallida);
    H.solicitud.findUnique.mockResolvedValue({ status: "FAILED", nextRetryAt: null });
  });

  it("sin confirmar no hace nada", async () => {
    expect(await reintentarHistoria("w", "h1")).toMatchObject({ ok: false });
    expect(await reintentarHistoria("w", "h1", { confirmado: "true" })).toMatchObject({ ok: false });
    expect(H.historia.updateMany).not.toHaveBeenCalled();
    expect(H.publicarUna).not.toHaveBeenCalled();
  });

  it("confirmado: la vuelve a PROGRAMADA dentro del espacio y la publica forzando", async () => {
    expect(await reintentarHistoria("w", "h1", { confirmado: true })).toEqual({ ok: true, mensaje: "Publicada en Instagram." });
    expect(H.historia.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "h1", workspaceId: "w" } }));
    expect(H.historia.updateMany).toHaveBeenCalledWith({
      where: { id: "h1", workspaceId: "w", estado: "FALLIDA" },
      data: { estado: "PROGRAMADA", error: null },
    });
    expect(H.publicarUna).toHaveBeenCalledWith("h1", { forzar: true });
  });

  it("sólo las FALLIDAS", async () => {
    H.historia.findFirst.mockResolvedValue({ ...fallida, estado: "PUBLICADA" });
    expect((await reintentarHistoria("w", "h1", { confirmado: true })).ok).toBe(false);
    H.historia.findFirst.mockResolvedValue(null);
    expect((await reintentarHistoria("w", "h1", { confirmado: true })).ok).toBe(false);
    expect(H.publicarUna).not.toHaveBeenCalled();
  });

  it("si la solicitud no quedó FAILED (por ejemplo, ya publicada) no la toca", async () => {
    H.solicitud.findUnique.mockResolvedValue({ status: "PUBLISHED", nextRetryAt: null });
    expect((await reintentarHistoria("w", "h1", { confirmado: true })).ok).toBe(false);
    expect(H.historia.updateMany).not.toHaveBeenCalled();
    expect(H.publicarUna).not.toHaveBeenCalled();
  });

  it("con la publicación real apagada en el servidor no la toca", async () => {
    process.env.DNX_SOCIAL_PUBLISHER_LIVE = "false";
    expect((await reintentarHistoria("w", "h1", { confirmado: true })).ok).toBe(false);
    expect(H.historia.updateMany).not.toHaveBeenCalled();
    expect(H.publicarUna).not.toHaveBeenCalled();
  });

  it("si vuelve a fallar devuelve el motivo", async () => {
    H.publicarUna.mockResolvedValueOnce("FALLIDA");
    H.solicitud.findUnique
      .mockResolvedValueOnce({ status: "FAILED", nextRetryAt: null })
      .mockResolvedValueOnce({ lastErrorMessage: "Instagram no pudo procesar la imagen." });
    expect(await reintentarHistoria("w", "h1", { confirmado: true })).toEqual({ ok: false, error: expect.stringContaining("no pudo procesar la imagen") });
  });

  it("si no llegó a intentarse (otro la tomó) y la solicitud sigue FAILED sin reintento, vuelve a FALLIDA", async () => {
    H.publicarUna.mockResolvedValueOnce("SALTEADA");
    expect((await reintentarHistoria("w", "h1", { confirmado: true })).ok).toBe(false);
    expect(H.historia.updateMany).toHaveBeenLastCalledWith({
      where: { id: "h1", workspaceId: "w", estado: "PROGRAMADA" },
      data: { estado: "FALLIDA", error: expect.any(String) },
    });
  });
});

describe("guardarHistoriasGaleria", () => {
  const datos = { historiasActivas: true, tipoEvento: "XV", nombreHistoria: " ", protagonistas: "@Jaz.Mi", fechaFestejo: "2024-03-09", fechaConfirmada: false };

  it("galería de otro espacio: no existe", async () => {
    H.galeria.findFirst.mockResolvedValue(null);
    expect((await guardarHistoriasGaleria("w", "g", datos)).ok).toBe(false);
    expect(H.galeria.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "g", workspaceId: "w" } }));
    expect(H.galeria.update).not.toHaveBeenCalled();
  });

  it("fecha cambiada a mano: queda como manual (sin fechasLeidasEn) y sin «revisar»", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", fechaFestejo: new Date("2024-03-08T00:00:00Z"), fechasLeidasEn: new Date(), fechasRevisar: true });
    expect((await guardarHistoriasGaleria("w", "g", datos)).ok).toBe(true);
    expect(H.galeria.update).toHaveBeenCalledWith({
      where: { id: "g" },
      data: {
        historiasActivas: true,
        tipoEvento: "XV",
        nombreHistoria: null,
        protagonistas: ["jaz.mi"],
        fechaFestejo: new Date("2024-03-09T00:00:00Z"),
        fechasLeidasEn: null,
        fechasRevisar: false,
      },
    });
  });

  it("misma fecha: no toca las fechas", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: new Date(), fechasRevisar: false });
    await guardarHistoriasGaleria("w", "g", datos);
    const data = H.galeria.update.mock.calls[0]![0].data;
    expect(data).not.toHaveProperty("fechaFestejo");
    expect(data).not.toHaveProperty("fechasLeidasEn");
  });

  it("misma fecha con «revisar» y confirmada: saca el aviso y la deja como confirmada a mano", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: new Date(), fechasRevisar: true });
    await guardarHistoriasGaleria("w", "g", { ...datos, fechaConfirmada: true });
    expect(H.galeria.update.mock.calls[0]![0].data).toMatchObject({ fechasRevisar: false, fechasLeidasEn: null });
  });

  it("fecha borrada: se vuelve a leer de las fotos", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: null, fechasRevisar: false });
    await guardarHistoriasGaleria("w", "g", { ...datos, fechaFestejo: "" });
    expect(H.galeria.update.mock.calls[0]![0].data).toMatchObject({ fechaFestejo: null, fechasLeidasEn: null, fechasRevisar: false });
  });

  it("al apagar las historias, en una transacción saca las pendientes de la galería y cancela sus solicitudes", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", historiasActivas: true, tipoEvento: "XV", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: null, fechasRevisar: false });
    H.historia.findMany.mockResolvedValue([
      { id: "h1", publishRequestId: "s1" },
      { id: "h2", publishRequestId: null },
    ]);
    expect((await guardarHistoriasGaleria("w", "g", { ...datos, historiasActivas: false })).ok).toBe(true);
    expect(H.transaction).toHaveBeenCalledTimes(1);
    expect(H.historia.findMany).toHaveBeenCalledWith({
      where: { galeriaId: "g", estado: { in: ["PREPARANDO", "PROGRAMADA"] } },
      select: { id: true, publishRequestId: true },
    });
    expect(H.solicitud.updateMany).toHaveBeenCalledWith({ where: { id: "s1", status: { in: ["SCHEDULED", "FAILED"] } }, data: { status: "CANCELLED" } });
    for (const id of ["h1", "h2"]) {
      expect(H.historia.updateMany).toHaveBeenCalledWith({
        where: { galeriaId: "g", id, estado: { in: ["PREPARANDO", "PROGRAMADA"] } },
        data: { estado: "SACADA", error: expect.any(String) },
      });
    }
    expect(H.galeria.update).toHaveBeenCalledWith({ where: { id: "g" }, data: expect.objectContaining({ historiasActivas: false }) });
  });

  it("al apagar, una historia que se está publicando no se toca", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", historiasActivas: true, tipoEvento: "XV", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: null, fechasRevisar: false });
    H.historia.findMany.mockResolvedValue([{ id: "h1", publishRequestId: "s1" }]);
    H.solicitud.updateMany.mockResolvedValue({ count: 0 });
    H.solicitud.findUnique.mockResolvedValue({ status: "PUBLISHING" });
    expect((await guardarHistoriasGaleria("w", "g", { ...datos, historiasActivas: false })).ok).toBe(true);
    expect(H.historia.updateMany).not.toHaveBeenCalled();
  });

  it("si ya estaban apagadas (o siguen encendidas) no saca nada", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g", historiasActivas: false, tipoEvento: "XV", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: null, fechasRevisar: false });
    await guardarHistoriasGaleria("w", "g", { ...datos, historiasActivas: false });
    H.galeria.findFirst.mockResolvedValue({ id: "g", historiasActivas: true, tipoEvento: "XV", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: null, fechasRevisar: false });
    await guardarHistoriasGaleria("w", "g", datos);
    expect(H.historia.findMany).not.toHaveBeenCalled();
    expect(H.historia.updateMany).not.toHaveBeenCalled();
  });

  describe("dedicatorias pendientes al corregir la fecha, el tipo o «revisar»", () => {
    const base = { id: "g", name: "XV Jazmín", historiasActivas: true, tipoEvento: "XV", fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechasLeidasEn: new Date(), fechasRevisar: false };
    const buscaDedicatorias = {
      where: { galeriaId: "g", motivo: { in: ["ANIVERSARIO", "CUMPLE"] }, estado: { in: ["PREPARANDO", "PROGRAMADA"] } },
      select: { id: true, publishRequestId: true },
    };
    beforeEach(() => {
      H.historia.findMany.mockImplementation(async (a: any) => (a.where.motivo ? [{ id: "d1", publishRequestId: "s9" }, { id: "d2", publishRequestId: null }] : []));
    });

    const borradas = () => H.historia.deleteMany.mock.calls.map((c: any) => c[0].where.id);

    it("fecha cambiada: en la misma transacción borra las dedicatorias pendientes y cancela sus solicitudes", async () => {
      H.galeria.findFirst.mockResolvedValue(base);
      expect((await guardarHistoriasGaleria("w", "g", { ...datos, fechaFestejo: "2024-03-10" })).ok).toBe(true);
      expect(H.transaction).toHaveBeenCalledTimes(1);
      expect(H.historia.findMany).toHaveBeenCalledWith(buscaDedicatorias);
      expect(H.solicitud.updateMany).toHaveBeenCalledWith({ where: { id: "s9", status: { in: ["SCHEDULED", "FAILED"] } }, data: { status: "CANCELLED" } });
      expect(H.historia.deleteMany).toHaveBeenCalledWith({ where: { id: "d1", estado: { in: ["PREPARANDO", "PROGRAMADA"] } } });
      expect(borradas()).toEqual(["d1", "d2"]);
    });

    it("tipo cambiado: también", async () => {
      H.galeria.findFirst.mockResolvedValue(base);
      await guardarHistoriasGaleria("w", "g", { ...datos, tipoEvento: "BODA" });
      expect(borradas()).toEqual(["d1", "d2"]);
    });

    it("«revisar» confirmado: también", async () => {
      H.galeria.findFirst.mockResolvedValue({ ...base, fechasRevisar: true });
      await guardarHistoriasGaleria("w", "g", { ...datos, fechaConfirmada: true });
      expect(borradas()).toEqual(["d1", "d2"]);
    });

    it("sin cambios en fecha, tipo ni «revisar»: no toca las dedicatorias", async () => {
      H.galeria.findFirst.mockResolvedValue(base);
      await guardarHistoriasGaleria("w", "g", { ...datos, nombreHistoria: "XV Jaz" });
      expect(H.historia.findMany).not.toHaveBeenCalled();
      expect(H.historia.deleteMany).not.toHaveBeenCalled();
    });

    it("el tipo vacío que coincide con el adivinado no cuenta como cambio", async () => {
      H.galeria.findFirst.mockResolvedValue({ ...base, tipoEvento: null });
      await guardarHistoriasGaleria("w", "g", datos);
      expect(H.historia.deleteMany).not.toHaveBeenCalled();
    });

    it("una dedicatoria que se está publicando no se borra", async () => {
      H.galeria.findFirst.mockResolvedValue(base);
      H.solicitud.updateMany.mockResolvedValue({ count: 0 });
      H.solicitud.findUnique.mockResolvedValue({ status: "PUBLISHING" });
      await guardarHistoriasGaleria("w", "g", { ...datos, fechaFestejo: "2024-03-10" });
      expect(borradas()).toEqual(["d2"]);
    });
  });

  it("datos inválidos no llegan a la base", async () => {
    expect((await guardarHistoriasGaleria("w", "g", { ...datos, tipoEvento: "FIESTA" })).ok).toBe(false);
    expect((await guardarHistoriasGaleria("w", "g", { ...datos, nombreHistoria: "x".repeat(61) })).ok).toBe(false);
    expect((await guardarHistoriasGaleria("w", "g", { ...datos, protagonistas: "a b!" })).ok).toBe(false);
    expect((await guardarHistoriasGaleria("w", "g", { ...datos, fechaFestejo: "2024-02-30" })).ok).toBe(false);
    expect(H.galeria.findFirst).not.toHaveBeenCalled();
  });
});

describe("guardarProveedores", () => {
  it("reemplaza todos los proveedores de la galería y todos quedan MANUAL", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g" });
    const r = await guardarProveedores("w", "g", [
      { rubro: "dj", nombre: "DJ Tito", instagram: "@djtito" },
      { rubro: "salon", nombre: "", instagram: "losalamos" },
    ]);
    expect(r.ok).toBe(true);
    expect(H.proveedor.deleteMany).toHaveBeenCalledWith({ where: { galeriaId: "g" } });
    expect(H.proveedor.createMany).toHaveBeenCalledWith({
      data: [
        { workspaceId: "w", galeriaId: "g", rubro: "dj", nombre: "DJ Tito", instagram: "djtito", origen: "MANUAL", orden: 0 },
        { workspaceId: "w", galeriaId: "g", rubro: "salon", nombre: null, instagram: "losalamos", origen: "MANUAL", orden: 1 },
      ],
    });
  });
});

describe("releerCuestionario", () => {
  it("relee proveedores y protagonistas de una galería del espacio", async () => {
    H.galeria.findFirst.mockResolvedValue({ id: "g" });
    const r = await releerCuestionario("w", "g");
    expect(r.ok).toBe(true);
    expect(H.sincProv).toHaveBeenCalledWith("g");
    expect(H.sincProt).toHaveBeenCalledWith("g");
  });
});

describe("cargarCajaGaleria", () => {
  it("con el módulo apagado en el espacio no hay caja", async () => {
    H.leerAjustes.mockResolvedValue(null);
    expect(await cargarCajaGaleria("w", "g")).toBeNull();
    expect(H.galeria.findFirst).not.toHaveBeenCalled();
  });

  it("muestra el nombre automático, el origen de la fecha y los proveedores", async () => {
    H.galeria.findFirst.mockResolvedValue({
      id: "g", name: "XV Jazmin", kind: "ENTREGA", historiasActivas: true, tipoEvento: null, nombreHistoria: null,
      protagonistas: ["jaz"], fechaFestejo: new Date("2024-03-09T00:00:00Z"), fechaEvento: new Date("2024-03-08T00:00:00Z"),
      pasoMedianoche: true, fechasRevisar: false, fechasLeidasEn: new Date(),
      proveedores: [{ id: "p", rubro: "dj", nombre: "Tito", instagram: "tito", origen: "CUESTIONARIO" }],
    });
    const c = await cargarCajaGaleria("w", "g");
    expect(c).toMatchObject({
      tipoEvento: "XV", tipoAdivinado: true, nombreAutomatico: "XV Jazmin", fechaFestejo: "2024-03-09", fechaEvento: "2024-03-08",
      origenFecha: "FOTOS", esFiesta: true, proveedores: [{ rubro: "dj", nombre: "Tito", instagram: "tito", origen: "CUESTIONARIO" }],
    });
  });
});

describe("listarAniversarios", () => {
  it("lee las galerías de entrega publicadas del espacio y arma las filas", async () => {
    H.galeria.findMany.mockResolvedValue([
      { id: "a", name: "XV Jazmin", tipoEvento: "XV", historiasActivas: true, fechaFestejo: new Date("2024-12-21T00:00:00Z"), fechasLeidasEn: new Date(), fechasRevisar: false, protagonistas: [] },
    ]);
    const filas = await listarAniversarios("w", "2026-12-08");
    expect(H.galeria.findMany.mock.calls[0]![0].where).toEqual({ workspaceId: "w", kind: "ENTREGA", status: "PUBLICADA", archivedAt: null });
    expect(filas[0]).toMatchObject({ galeriaId: "a", proxima: "2026-12-21", cumple: "Cumple 17" });
  });
});

describe("cargarPanel", () => {
  it("cola de 7 días por cuenta con vista previa firmada y etiquetas; cuentas con su estado", async () => {
    const ahora = new Date("2026-12-08T12:00:00Z");
    H.cuenta.findMany.mockResolvedValue([{ id: "ce", username: "dnxestudio", status: "ACTIVE", lastValidatedAt: ahora }]);
    H.historia.findMany
      .mockResolvedValueOnce([
        {
          id: "h1", galeriaId: "g1", cuenta: "ESTUDIO", motivo: "EVENTO", estado: "PROGRAMADA", scheduleAt: new Date("2026-12-09T13:00:00Z"),
          archivoKey: "historias/w/h1.jpg", publishRequestId: "s1", error: null,
          galeria: { name: "XV Jazmin", protagonistas: ["jaz"], proveedores: [{ instagram: "tito" }] },
        },
        {
          id: "h2", galeriaId: "g2", cuenta: "FOTOGRAFIA", motivo: "EVENTO", estado: "PREPARANDO", scheduleAt: new Date("2026-12-10T13:00:00Z"),
          archivoKey: null, publishRequestId: null, error: null,
          galeria: { name: "Boda Ana y Luis", protagonistas: [], proveedores: [{ instagram: "salon" }] },
        },
      ])
      .mockResolvedValueOnce([]);
    H.solicitud.findMany.mockResolvedValue([{ id: "s1", metadata: { userTags: ["dnxfotografia", "jaz"] }, permalink: null, lastErrorMessage: null }]);

    const p = await cargarPanel("w", ahora);
    expect(p!.cuentas.ESTUDIO).toMatchObject({ username: "dnxestudio", status: "ACTIVE" });
    expect(p!.cuentas.FOTOGRAFIA).toBeNull();
    expect(p!.cola.ESTUDIO).toEqual([
      expect.objectContaining({ id: "h1", evento: "XV Jazmin", previa: "https://firmada/historias/w/h1.jpg", etiquetas: ["dnxfotografia", "jaz"] }),
    ]);
    // Sin solicitud todavía: las etiquetas se calculan como las va a calcular la preparación.
    expect(p!.cola.FOTOGRAFIA).toEqual([expect.objectContaining({ id: "h2", previa: null, etiquetas: ["dnxestudio", "salon"] })]);
  });

  it("sin ajustes (módulo apagado): null", async () => {
    H.leerAjustes.mockResolvedValue(null);
    expect(await cargarPanel("w", new Date())).toBeNull();
  });
});
