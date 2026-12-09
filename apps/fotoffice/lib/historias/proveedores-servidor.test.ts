import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  galeria: vi.fn(),
  envio: vi.fn(),
  update: vi.fn(async (_a: any) => ({})),
  borrar: vi.fn(async (_db: any, _id: string) => 0),
}));
vi.mock("@repo/db", () => {
  const prisma: any = {
    fotofficeGaleria: { findUnique: H.galeria, update: H.update },
    fotofficeCuestionarioEnvio: { findFirst: H.envio },
  };
  prisma.$transaction = async (fn: (tx: any) => Promise<unknown>) => fn(prisma);
  return { prisma };
});
vi.mock("./sacar", () => ({ borrarDedicatoriasPendientes: H.borrar }));

import { sincronizarNacimientoDeGaleria, sincronizarProtagonistasDeGaleria } from "./proveedores-servidor";

const respuestas = [
  { preguntaId: "novia_instagram", etiqueta: "x", seccion: "s", valor: "Sofi.Gomez " },
  { preguntaId: "novio_instagram", etiqueta: "x", seccion: "s", valor: "@fran" },
];

beforeEach(() => {
  vi.clearAllMocks();
  H.envio.mockResolvedValue({ respuestas });
});

describe("sincronizarProtagonistasDeGaleria", () => {
  it("galería sin protagonistas: los completa del cuestionario (acepta la cuenta sin @)", async () => {
    H.galeria.mockResolvedValue({ workspaceId: "w", protagonistas: [], proyecto: { clientId: 1 } });
    expect(await sincronizarProtagonistasDeGaleria("g")).toEqual({ agregados: 2 });
    expect(H.update).toHaveBeenCalledWith({ where: { id: "g" }, data: { protagonistas: ["sofi.gomez", "fran"] } });
  });

  it("si ya tiene (cargados o editados a mano) no los toca nunca", async () => {
    H.galeria.mockResolvedValue({ workspaceId: "w", protagonistas: ["sofi.gomez"], proyecto: { clientId: 1 } });
    expect(await sincronizarProtagonistasDeGaleria("g")).toEqual({ agregados: 0 });
    expect(H.update).not.toHaveBeenCalled();
  });

  it("sin cuestionario respondido no hace nada", async () => {
    H.galeria.mockResolvedValue({ workspaceId: "w", protagonistas: [], proyecto: { clientId: 1 } });
    H.envio.mockResolvedValue(null);
    expect(await sincronizarProtagonistasDeGaleria("g")).toEqual({ agregados: 0 });
    expect(H.update).not.toHaveBeenCalled();
  });
});

describe("sincronizarNacimientoDeGaleria", () => {
  const conNac = [{ preguntaId: "fecha_nacimiento", etiqueta: "x", seccion: "s", valor: "2010-03-13" }];

  it("sin fecha cargada: la toma del cuestionario y rearma los saludos pendientes", async () => {
    H.envio.mockResolvedValue({ respuestas: conNac });
    H.galeria.mockResolvedValue({ workspaceId: "w", protagonistas: [], fechaNacimiento: null, proyecto: { clientId: 1 } });
    expect(await sincronizarNacimientoDeGaleria("g")).toEqual({ agregados: 1 });
    expect(H.update).toHaveBeenCalledWith({ where: { id: "g" }, data: { fechaNacimiento: new Date("2010-03-13T00:00:00Z") } });
    expect(H.borrar).toHaveBeenCalledWith(expect.anything(), "g");
  });

  it("con fecha ya cargada no la pisa", async () => {
    H.envio.mockResolvedValue({ respuestas: conNac });
    H.galeria.mockResolvedValue({ workspaceId: "w", protagonistas: [], fechaNacimiento: new Date("2010-01-01T00:00:00Z"), proyecto: { clientId: 1 } });
    expect(await sincronizarNacimientoDeGaleria("g")).toEqual({ agregados: 0 });
    expect(H.update).not.toHaveBeenCalled();
    expect(H.borrar).not.toHaveBeenCalled();
  });

  it("sin la pregunta en el cuestionario no hace nada", async () => {
    H.galeria.mockResolvedValue({ workspaceId: "w", protagonistas: [], fechaNacimiento: null, proyecto: { clientId: 1 } });
    expect(await sincronizarNacimientoDeGaleria("g")).toEqual({ agregados: 0 });
    expect(H.update).not.toHaveBeenCalled();
  });
});
