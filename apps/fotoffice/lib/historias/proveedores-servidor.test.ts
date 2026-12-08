import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ galeria: vi.fn(), envio: vi.fn(), update: vi.fn(async (_a: any) => ({})) }));
vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeGaleria: { findUnique: H.galeria, update: H.update },
    fotofficeCuestionarioEnvio: { findFirst: H.envio },
  },
}));

import { sincronizarProtagonistasDeGaleria } from "./proveedores-servidor";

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
