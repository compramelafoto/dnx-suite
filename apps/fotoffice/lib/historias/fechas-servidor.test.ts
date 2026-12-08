import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  galeriaFind: vi.fn(),
  galeriaUpdate: vi.fn(),
  fotoFindMany: vi.fn(),
  send: vi.fn(),
  fechaDeToma: vi.fn(),
}));

vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeGaleria: { findUnique: H.galeriaFind, update: H.galeriaUpdate },
    fotofficeGaleriaFoto: { findMany: H.fotoFindMany },
  },
}));
vi.mock("@/lib/ficha/adjuntos-r2", () => ({
  clienteR2Privado: () => ({ send: H.send }),
  bucketR2Privado: () => "privado",
}));
vi.mock("@/lib/fotolibro/modo/exif", () => ({ fechaDeToma: H.fechaDeToma }));

import { leerFechasDeGaleria } from "./fechas-servidor";

const cuerpo = { transformToByteArray: async () => new Uint8Array([1, 2, 3]) };

function galeria(extra: Record<string, unknown> = {}) {
  return {
    name: "XV Sofía", tipoEvento: "XV", fechaFestejo: null, fechasLeidasEn: null,
    createdAt: new Date("2025-03-20T00:00:00Z"), proyecto: { eventDate: new Date("2025-03-10T00:00:00Z") }, ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  H.galeriaUpdate.mockResolvedValue({});
  H.send.mockResolvedValue({ Body: cuerpo });
});

describe("leerFechasDeGaleria", () => {
  it("camino OK: pide sólo los primeros 256 KB y guarda las fechas con fechasLeidasEn", async () => {
    H.galeriaFind.mockResolvedValue(galeria());
    H.fotoFindMany
      .mockResolvedValueOnce([{ originalKey: "a" }, { originalKey: "b" }])
      .mockResolvedValueOnce([{ originalKey: "b" }, { originalKey: "z" }]);
    H.fechaDeToma
      .mockReturnValueOnce("2025-03-08T21:10:00")
      .mockReturnValueOnce("2025-03-08T23:30:00")
      .mockReturnValueOnce("2025-03-09T01:00:00");

    expect(await leerFechasDeGaleria("g1")).toBe("OK");

    expect(H.send).toHaveBeenCalledTimes(3); // "b" repetida se lee una sola vez
    expect(H.send.mock.calls[0]![0].input).toEqual({ Bucket: "privado", Key: "a", Range: "bytes=0-262143" });
    const data = H.galeriaUpdate.mock.calls[0]![0].data;
    expect(data.fechaEvento).toEqual(new Date("2025-03-08T00:00:00Z"));
    expect(data.fechaFestejo).toEqual(new Date("2025-03-09T00:00:00Z"));
    expect(data).toMatchObject({ pasoMedianoche: true, fechasRevisar: false });
    expect(data.fechasLeidasEn).toBeInstanceOf(Date);
  });

  it("sin EXIF: SIN_DATOS pero deja fechasLeidasEn para no reintentar siempre", async () => {
    H.galeriaFind.mockResolvedValue(galeria());
    H.fotoFindMany.mockResolvedValue([{ originalKey: "a" }]);
    H.fechaDeToma.mockReturnValue(null);

    expect(await leerFechasDeGaleria("g1")).toBe("SIN_DATOS");
    const data = H.galeriaUpdate.mock.calls[0]![0].data;
    expect(Object.keys(data)).toEqual(["fechasLeidasEn"]);
  });

  it("una foto que falla al leerse no frena a las otras", async () => {
    H.galeriaFind.mockResolvedValue(galeria());
    H.fotoFindMany.mockResolvedValueOnce([{ originalKey: "a" }, { originalKey: "b" }]).mockResolvedValueOnce([]);
    H.send.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ Body: cuerpo });
    H.fechaDeToma.mockReturnValue("2025-03-08T16:00:00");

    expect(await leerFechasDeGaleria("g1")).toBe("OK");
  });

  it("fechas raras: REVISAR y fechasRevisar true", async () => {
    H.galeriaFind.mockResolvedValue(galeria());
    H.fotoFindMany.mockResolvedValueOnce([{ originalKey: "a" }, { originalKey: "b" }]).mockResolvedValueOnce([{ originalKey: "c" }, { originalKey: "d" }]);
    H.fechaDeToma
      .mockReturnValueOnce("2025-03-01T12:00:00")
      .mockReturnValueOnce("2025-03-02T12:00:00")
      .mockReturnValueOnce("2025-03-03T12:00:00")
      .mockReturnValueOnce("2025-03-04T12:00:00");

    expect(await leerFechasDeGaleria("g1")).toBe("REVISAR");
    expect(H.galeriaUpdate.mock.calls[0]![0].data.fechasRevisar).toBe(true);
  });

  it("año de la galería lejano al de las fotos: REVISAR", async () => {
    H.galeriaFind.mockResolvedValue(galeria({ proyecto: { eventDate: new Date("2021-01-01T00:00:00Z") } }));
    H.fotoFindMany.mockResolvedValueOnce([{ originalKey: "a" }]).mockResolvedValueOnce([]);
    H.fechaDeToma.mockReturnValue("2025-03-08T16:00:00");
    expect(await leerFechasDeGaleria("g1")).toBe("REVISAR");
  });

  it("sin eventDate usa el año de creación de la galería", async () => {
    H.galeriaFind.mockResolvedValue(galeria({ proyecto: { eventDate: null }, createdAt: new Date("2019-05-01T00:00:00Z") }));
    H.fotoFindMany.mockResolvedValueOnce([{ originalKey: "a" }]).mockResolvedValueOnce([]);
    H.fechaDeToma.mockReturnValue("2025-03-08T16:00:00");
    expect(await leerFechasDeGaleria("g1")).toBe("REVISAR");
  });

  it("nunca pisa una fecha cargada a mano (fechaFestejo con fechasLeidasEn nulo)", async () => {
    H.galeriaFind.mockResolvedValue(galeria({ fechaFestejo: new Date("2025-03-08T00:00:00Z") }));
    expect(await leerFechasDeGaleria("g1")).toBe("SIN_DATOS");
    expect(H.galeriaUpdate).not.toHaveBeenCalled();
    expect(H.send).not.toHaveBeenCalled();
  });

  it("una lectura previa sí se puede volver a leer", async () => {
    H.galeriaFind.mockResolvedValue(galeria({ fechaFestejo: new Date("2025-03-08T00:00:00Z"), fechasLeidasEn: new Date() }));
    H.fotoFindMany.mockResolvedValueOnce([{ originalKey: "a" }]).mockResolvedValueOnce([]);
    H.fechaDeToma.mockReturnValue("2025-03-08T16:00:00");
    expect(await leerFechasDeGaleria("g1")).toBe("OK");
  });

  it("una sesión o un cumpleaños no se leen: SIN_DATOS sin tocar el bucket", async () => {
    H.galeriaFind.mockResolvedValue(galeria({ name: "Sesión XV Sofía" }));
    expect(await leerFechasDeGaleria("g1")).toBe("SIN_DATOS");
    expect(H.send).not.toHaveBeenCalled();
    expect(Object.keys(H.galeriaUpdate.mock.calls[0]![0].data)).toEqual(["fechasLeidasEn"]);
  });

  it("galería inexistente: SIN_DATOS", async () => {
    H.galeriaFind.mockResolvedValue(null);
    expect(await leerFechasDeGaleria("nope")).toBe("SIN_DATOS");
  });
});
