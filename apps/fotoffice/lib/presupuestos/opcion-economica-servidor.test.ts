import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOMBRE_FIESTA_ELECCION, NOMBRE_PAQUETE_BASE } from "./fiesta-eleccion";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ paquetes: vi.fn(), sitio: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/bandeja/bot/eventos-con-portfolio-servidor", () => ({ paquetesDeLaCategoria: H.paquetes }));
vi.mock("./publico", () => ({ buscarEnlace: async (ws: string, t: string) => (ws === "ws-1" && t === "tok" ? { leadId: "lead-1" } : null) }));
vi.mock("./sitio", () => ({ sitioDelWorkspace: H.sitio }));

const S = await import("./opcion-economica-servidor");
const AHORA = new Date("2026-12-27T15:00:00.000Z");
const vista = { estado: "ACTIVO", numero: "2026-0082", ficha: { nombrePila: "Carla" }, items: [], totales: { total: 750_000 }, cobro: null, alternativas: [] } as never;

beforeEach(() => {
  B.vaciar();
  H.paquetes.mockReset().mockResolvedValue([{ nombre: NOMBRE_FIESTA_ELECCION, total: 350_000 }, { nombre: NOMBRE_PAQUETE_BASE, total: 750_000 }]);
  H.sitio.mockReset().mockResolvedValue({ whatsapp: "+54 9 341 555-0000" });
  B.agregar("serviceSalesLead", { id: "lead-1", workspaceId: "ws-1", name: "Carla", eventDate: new Date("2027-03-27T00:00:00.000Z") });
  B.agregar("fotofficeConsulta", { workspaceId: "ws-1", leadId: "lead-1", clientId: "cli-1", categoryId: "xv", eventStartsAt: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("opción económica del enlace", () => {
  it("usa los paquetes de la categoría de la consulta y la fecha del evento", async () => {
    expect(await S.opcionEconomicaDelEnlace("ws-1", "tok", vista, AHORA)).toMatchObject({ precio: 350_000, todasLasFotos: 421_000 });
    expect(H.paquetes.mock.calls[0]!.slice(0, 2)).toEqual(["ws-1", "xv"]);
  });

  it("otra organización o una falla: sin botón y sin romper la cotización", async () => {
    expect(await S.opcionEconomicaDelEnlace("ws-2", "tok", vista, AHORA)).toBeNull();
    H.paquetes.mockRejectedValue(new Error("base"));
    expect(await S.opcionEconomicaDelEnlace("ws-1", "tok", vista, AHORA)).toBeNull();
  });

  it("WhatsApp: el número que atiende el bot; si no hay, el de la organización", async () => {
    expect(await S.whatsappOpcionEconomica("ws-1", vista)).toContain("wa.me/5493415550000?text=");
    B.agregar("fotofficeWaConexion", { workspaceId: "ws-1", modo: "REAL", displayPhone: "+54 9 341 555-1111" });
    expect(await S.whatsappOpcionEconomica("ws-1", vista)).toContain("wa.me/5493415551111?text=");
  });
});
