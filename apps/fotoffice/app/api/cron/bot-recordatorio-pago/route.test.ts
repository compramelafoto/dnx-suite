import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  pagos: vi.fn(),
  anuncios: vi.fn(),
  campanas: vi.fn(),
  puntos: vi.fn(),
  liberar: vi.fn(),
}));
vi.mock("@/lib/bandeja/bot/recordatorio-pago-servidor", () => ({ recordarPagosPendientes: H.pagos }));
vi.mock("@/lib/bandeja/bot/recordatorio-anuncio-servidor", () => ({ recordarConsultasDeAnuncio: H.anuncios }));
vi.mock("@/lib/bandeja/campanas", () => ({ reintentarAnuncios: H.campanas }));
vi.mock("@/lib/puntos/recordatorio", () => ({ recordarCoordinaciones: H.puntos }));
vi.mock("@/lib/bandeja/ventas/liberar", () => ({ liberarVencidas: H.liberar }));
vi.mock("@/lib/payments/connect/log", () => ({ sanitizeError: (e: unknown) => String(e) }));

const { POST } = await import("./route");

const pedido = () => new Request("https://fotoffice.test/api/cron/bot-recordatorio-pago", { method: "POST", headers: { authorization: "Bearer s3creto" } });

beforeEach(() => {
  process.env.CRON_SECRET = "s3creto";
  H.pagos.mockReset().mockResolvedValue({ recordados: 0 });
  H.anuncios.mockReset().mockResolvedValue(0);
  H.campanas.mockReset().mockResolvedValue(0);
  H.puntos.mockReset().mockResolvedValue({ recordadas: 0, fallidas: 0 });
  H.liberar.mockReset().mockResolvedValue(2);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("cron del bot: liberación de consultas de eventos", () => {
  it("corre la liberación y la cuenta en la respuesta", async () => {
    const r = await POST(pedido());
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, liberadas: 2 });
    expect(H.liberar).toHaveBeenCalledTimes(1);
  });

  it("si falla una tarea anterior (recordatorios de pago), la liberación igual corre", async () => {
    H.pagos.mockRejectedValue(new Error("boom"));
    const r = await POST(pedido());
    expect(r.status).toBe(500);
    expect(H.liberar).toHaveBeenCalledTimes(1);
    expect(await r.json()).toMatchObject({ ok: false, liberadas: 2 });
  });
});
