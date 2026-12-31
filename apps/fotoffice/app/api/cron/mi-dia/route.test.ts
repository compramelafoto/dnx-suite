import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  auth: vi.fn(),
  espacios: [] as { workspaceId: string; encendido: boolean; encendidoDesde: Date | null }[],
  sincronizar: vi.fn(),
  enviar: vi.fn(),
  enlaces: vi.fn(),
  saludos: vi.fn(),
  cobranzas: vi.fn(),
  seguimientos: vi.fn(),
  vencidas: vi.fn(),
  tarjetas: vi.fn(),
  resumen: vi.fn(),
  conteo: vi.fn(),
  recordar: vi.fn(),
  compra: vi.fn(),
  pedidos: vi.fn(),
  daniel: vi.fn(),
  vigentes: vi.fn(),
  responsable: vi.fn(),
  url: "https://fotoffice.test",
}));
vi.mock("@/lib/app-url", () => ({ appUrl: () => H.url }));
vi.mock("@/lib/security/cron-auth", () => ({ isAuthorizedCronRequest: H.auth }));
vi.mock("@repo/db", () => ({ prisma: { fotofficeMiDiaAjustes: { findMany: async () => H.espacios } } }));
vi.mock("@/lib/mi-dia/sincronizar", () => ({ sincronizarTareas: H.sincronizar }));
vi.mock("@/lib/mi-dia/telegram", () => ({ enviarResumenes: H.enviar }));
vi.mock("@/lib/turnos/enviar-enlaces", () => ({ enviarEnlacesParaAgendar: H.enlaces }));
vi.mock("@/lib/agentes/saludos/preparar", () => ({ prepararSaludos: H.saludos }));
vi.mock("@/lib/agentes/cobranzas/preparar", () => ({ prepararCobranzas: H.cobranzas }));
vi.mock("@/lib/agentes/seguimiento/preparar", () => ({ prepararSeguimientos: H.seguimientos }));
vi.mock("@/lib/agentes/seguimiento/resumen", () => ({ mandarResumenSemanal: H.resumen }));
vi.mock("@/lib/agentes/espacio", () => ({ espacioDeLosAgentes: () => "ws-2" }));
vi.mock("@/lib/agentes/vencidas", () => ({ avisarVencidas: H.vencidas }));
vi.mock("@/lib/agentes/stock/compra-servidor", () => ({ prepararPropuestaCompra: H.compra }));
vi.mock("@/lib/agentes/stock/conteo-servidor", () => ({ crearConteoSemanal: H.conteo, recordarConteos: H.recordar }));
vi.mock("@/lib/agentes/stock/recepcion", () => ({ seguirPedidos: H.pedidos }));
vi.mock("@/lib/agentes/stock/resolver", () => ({ seguirComprasDeDaniel: H.daniel }));
vi.mock("@/lib/mi-dia/ajustes", () => ({ agentesVigentesEn: H.vigentes }));
vi.mock("@/lib/agentes/canal", () => ({ responsableVigente: H.responsable }));

vi.mock("@/lib/tarjetas/armar", () => ({ armarPendientes: H.tarjetas }));

const R = await import("./route");
const req = () => new Request("https://x.test/api/cron/mi-dia", { headers: { authorization: "Bearer s" } });
const ENCENDIDO = new Date("2026-12-20T00:00:00.000Z");

beforeEach(() => {
  H.auth.mockReset().mockReturnValue(true);
  H.url = "https://fotoffice.test";
  H.espacios = [
    { workspaceId: "ws-1", encendido: true, encendidoDesde: ENCENDIDO },
    { workspaceId: "ws-2", encendido: true, encendidoDesde: ENCENDIDO },
  ];
  H.sincronizar.mockReset().mockResolvedValue({ creadas: 1, movidas: 0 });
  H.enviar.mockReset().mockResolvedValue({ enviados: 1, fallidos: 0 });
  H.tarjetas.mockReset().mockResolvedValue({ armados: 0, avisos: 0 });
  H.enlaces.mockReset().mockResolvedValue({ enviados: 0, fallidos: 0 });
  H.saludos.mockReset().mockResolvedValue({ preparados: 0, fallidos: 0 });
  H.cobranzas.mockReset().mockResolvedValue({ preparados: 0, fallidos: 0, avisos: 0 });
  H.seguimientos.mockReset().mockResolvedValue({ preparados: 0, fallidos: 0 });
  H.vencidas.mockReset().mockResolvedValue({ avisadas: 0 });
  H.resumen.mockReset().mockResolvedValue(false);
  H.conteo.mockReset().mockResolvedValue({ creado: false });
  H.recordar.mockReset().mockResolvedValue({ recordados: 0, pasados: 0 });
  H.compra.mockReset().mockResolvedValue({ creada: false, urgente: false });
  H.pedidos.mockReset().mockResolvedValue({ recordados: 0, avisados: 0, cerrados: 0 });
  H.daniel.mockReset().mockResolvedValue({ recordadas: 0, vencidas: 0 });
  H.vigentes.mockReset().mockResolvedValue(false);
  H.responsable.mockReset().mockResolvedValue(null);
});

describe("cron de «Mi día»", () => {
  it("sin autorización: 401 y no toca nada", async () => {
    H.auth.mockReturnValue(false);
    expect((await R.GET(req())).status).toBe(401);
    expect((await R.POST(req())).status).toBe(401);
    expect(H.sincronizar).not.toHaveBeenCalled();
    expect(H.enviar).not.toHaveBeenCalled();
  });

  it("acepta el secreto del cron de Vercel y el propio de FOTOFFICE", async () => {
    await R.GET(req());
    expect(H.auth.mock.calls[0]![0]).toMatchObject({ authorizationHeader: "Bearer s" });
    expect(H.auth.mock.calls[0]![0].allowedSecrets).toHaveLength(2);
  });

  it("en cada espacio encendido sincroniza primero y después manda; devuelve sólo contadores", async () => {
    const orden: string[] = [];
    H.sincronizar.mockImplementation(async (ws: string) => (orden.push(`sync ${ws}`), { creadas: 1, movidas: 2 }));
    H.enviar.mockImplementation(async (ws: string) => (orden.push(`enviar ${ws}`), { enviados: 1, fallidos: 0 }));
    const r = await (await R.GET(req())).json();
    expect(orden).toEqual(["sync ws-1", "enviar ws-1", "sync ws-2", "enviar ws-2"]);
    expect(r).toEqual({ ok: true, espacios: 2, creadas: 2, movidas: 4, enviados: 2, fallidos: 0, enlaces: 0, saludos: 0, cobranzas: 0, conteos: 0, compras: 0, seguimientos: 0, vencidas: 0, tarjetas: 0, resumenes: 0, errores: 0 });
  });

  it("prepara los saludos de cada espacio encendido antes de los resúmenes y los suma; si falla, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const orden: string[] = [];
    H.saludos.mockImplementation(async (ws: string) => {
      orden.push(`saludos ${ws}`);
      if (ws === "ws-2") throw new Error("sin Claude");
      return { preparados: 2, fallidos: 1 };
    });
    H.enviar.mockImplementation(async (ws: string) => (orden.push(`enviar ${ws}`), { enviados: 1, fallidos: 0 }));
    const r = await (await R.GET(req())).json();
    expect(H.saludos).toHaveBeenCalledWith("ws-1", expect.any(Date), { limite: expect.any(Number) });
    expect(orden).toEqual(["saludos ws-1", "enviar ws-1", "saludos ws-2", "enviar ws-2"]);
    expect(r).toMatchObject({ saludos: 2, fallidos: 1, enviados: 2, errores: 1 });
    log.mockRestore();
  });

  it("prepara los reclamos de cuotas de cada espacio después de los saludos y los suma; si falla, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const orden: string[] = [];
    H.saludos.mockImplementation(async (ws: string) => (orden.push(`saludos ${ws}`), { preparados: 0, fallidos: 0 }));
    H.cobranzas.mockImplementation(async (ws: string) => {
      orden.push(`cobranzas ${ws}`);
      if (ws === "ws-1") throw new Error("sin Claude");
      return { preparados: 3, fallidos: 1, avisos: 0 };
    });
    H.vencidas.mockImplementation(async (ws: string) => (orden.push(`vencidas ${ws}`), { avisadas: 0 }));
    const r = await (await R.GET(req())).json();
    expect(H.cobranzas).toHaveBeenCalledWith("ws-2", expect.any(Date), { limite: expect.any(Number) });
    expect(orden).toEqual(["saludos ws-1", "cobranzas ws-1", "vencidas ws-1", "saludos ws-2", "cobranzas ws-2", "vencidas ws-2"]);
    expect(r).toMatchObject({ cobranzas: 3, fallidos: 1, enviados: 2, errores: 1 });
    log.mockRestore();
  });

  it("después de las cobranzas arma el conteo de stock y lo recuerda, sólo con los agentes vigentes y responsable de Stock; si falla, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const orden: string[] = [];
    H.cobranzas.mockImplementation(async (ws: string) => (orden.push(`cobranzas ${ws}`), { preparados: 0, fallidos: 0, avisos: 0 }));
    H.seguimientos.mockImplementation(async (ws: string) => (orden.push(`seguimientos ${ws}`), { preparados: 0, fallidos: 0 }));
    H.vigentes.mockImplementation(async (ws: string) => ws === "ws-2" || ws === "ws-1");
    // En ws-1 no hay responsable de Stock: no se arma nada.
    H.responsable.mockImplementation(async (ws: string, agente: string) => (ws === "ws-2" && agente === "STOCK" ? 20 : null));
    H.conteo.mockImplementation(async (ws: string) => (orden.push(`conteo ${ws}`), { creado: true, conteoId: "c1" }));
    H.recordar.mockImplementation(async (ws: string) => (orden.push(`recordar ${ws}`), { recordados: 0, pasados: 0 }));
    H.compra.mockImplementation(async (ws: string) => (orden.push(`compra ${ws}`), { creada: true, urgente: false }));
    H.pedidos.mockImplementation(async (ws: string) => (orden.push(`pedidos ${ws}`), { recordados: 0, avisados: 0, cerrados: 0 }));
    H.daniel.mockImplementation(async (ws: string) => (orden.push(`daniel ${ws}`), { recordadas: 0, vencidas: 0 }));
    let r = await (await R.GET(req())).json();
    expect(orden).toEqual(["cobranzas ws-1", "seguimientos ws-1", "cobranzas ws-2", "conteo ws-2", "recordar ws-2", "compra ws-2", "daniel ws-2", "pedidos ws-2", "seguimientos ws-2"]);
    expect(H.pedidos).toHaveBeenCalledWith("ws-2", expect.any(Date));
    expect(H.daniel).toHaveBeenCalledWith("ws-2", expect.any(Date));
    expect(H.conteo).toHaveBeenCalledWith("ws-2", expect.any(Date));
    expect(H.compra).toHaveBeenCalledWith("ws-2", expect.any(Date), { limite: expect.any(Number) });
    expect(r).toMatchObject({ conteos: 1, compras: 1, errores: 0 });

    // Si el conteo falla, igual se recuerda, se arma la compra y sigue con lo demás.
    orden.length = 0;
    H.conteo.mockRejectedValue(new Error("x"));
    r = await (await R.GET(req())).json();
    expect(orden).toEqual(["cobranzas ws-1", "seguimientos ws-1", "cobranzas ws-2", "recordar ws-2", "compra ws-2", "daniel ws-2", "pedidos ws-2", "seguimientos ws-2"]);
    expect(r).toMatchObject({ conteos: 0, errores: 1, enviados: 2 });

    // Si la compra falla, sigue con lo demás.
    orden.length = 0;
    H.conteo.mockResolvedValue({ creado: false });
    H.compra.mockRejectedValue(new Error("x"));
    r = await (await R.GET(req())).json();
    expect(orden).toEqual(["cobranzas ws-1", "seguimientos ws-1", "cobranzas ws-2", "recordar ws-2", "daniel ws-2", "pedidos ws-2", "seguimientos ws-2"]);
    expect(r).toMatchObject({ compras: 0, errores: 1, enviados: 2 });

    // Si el seguimiento de las compras de Daniel falla, sigue con lo demás.
    orden.length = 0;
    H.daniel.mockRejectedValueOnce(new Error("x"));
    r = await (await R.GET(req())).json();
    expect(orden).toEqual(["cobranzas ws-1", "seguimientos ws-1", "cobranzas ws-2", "recordar ws-2", "pedidos ws-2", "seguimientos ws-2"]);
    expect(r).toMatchObject({ errores: 2, enviados: 2 });

    // Si el seguimiento de lo pedido falla, sigue con lo demás.
    orden.length = 0;
    H.compra.mockResolvedValue({ creada: false });
    H.pedidos.mockRejectedValue(new Error("x"));
    r = await (await R.GET(req())).json();
    expect(orden).toEqual(["cobranzas ws-1", "seguimientos ws-1", "cobranzas ws-2", "recordar ws-2", "daniel ws-2", "seguimientos ws-2"]);
    expect(r).toMatchObject({ errores: 1, enviados: 2 });

    // Con los agentes apagados no se pregunta por la responsable ni se arma nada.
    H.vigentes.mockResolvedValue(false);
    H.responsable.mockClear();
    H.conteo.mockClear();
    H.compra.mockClear();
    H.pedidos.mockClear();
    H.daniel.mockClear();
    await R.GET(req());
    expect(H.daniel).not.toHaveBeenCalled();
    expect(H.responsable).not.toHaveBeenCalled();
    expect(H.conteo).not.toHaveBeenCalled();
    expect(H.compra).not.toHaveBeenCalled();
    expect(H.pedidos).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("prepara los seguimientos de cada espacio después de las cobranzas y los suma; si falla, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const orden: string[] = [];
    H.cobranzas.mockImplementation(async (ws: string) => (orden.push(`cobranzas ${ws}`), { preparados: 0, fallidos: 0, avisos: 0 }));
    H.seguimientos.mockImplementation(async (ws: string) => {
      orden.push(`seguimientos ${ws}`);
      if (ws === "ws-1") throw new Error("sin Claude");
      return { preparados: 4, fallidos: 1 };
    });
    H.vencidas.mockImplementation(async (ws: string) => (orden.push(`vencidas ${ws}`), { avisadas: 0 }));
    const r = await (await R.GET(req())).json();
    expect(H.seguimientos).toHaveBeenCalledWith("ws-2", expect.any(Date), { limite: expect.any(Number) });
    expect(orden).toEqual(["cobranzas ws-1", "seguimientos ws-1", "vencidas ws-1", "cobranzas ws-2", "seguimientos ws-2", "vencidas ws-2"]);
    expect(r).toMatchObject({ seguimientos: 4, fallidos: 1, enviados: 2, errores: 1 });
    log.mockRestore();
  });

  it("manda el resumen semanal sólo en el espacio de los agentes, después de los seguimientos; si falla, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const orden: string[] = [];
    H.seguimientos.mockImplementation(async (ws: string) => (orden.push(`seguimientos ${ws}`), { preparados: 0, fallidos: 0 }));
    H.resumen.mockImplementation(async (ws: string) => (orden.push(`resumen ${ws}`), true));
    expect(await (await R.GET(req())).json()).toMatchObject({ resumenes: 1, errores: 0 });
    expect(orden).toEqual(["seguimientos ws-1", "seguimientos ws-2", "resumen ws-2"]);
    expect(H.resumen).toHaveBeenCalledWith("ws-2", expect.any(Date));
    H.resumen.mockRejectedValue(new Error("x"));
    expect(await (await R.GET(req())).json()).toMatchObject({ resumenes: 0, errores: 1, enviados: 2 });
    log.mockRestore();
  });

  it("los tres agentes comparten el plazo de la corrida: 300 s desde que empezó", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00.000Z") });
    H.sincronizar.mockImplementation(async () => {
      vi.advanceTimersByTime(100_000);
      return { creadas: 0, movidas: 0 };
    });
    await R.GET(req());
    const limite = new Date("2026-12-22T12:05:00.000Z").getTime();
    for (const agente of [H.saludos, H.cobranzas, H.seguimientos]) {
      expect(agente.mock.calls.map((c) => c[2])).toEqual([{ limite }, { limite }]);
    }
    vi.useRealTimers();
  });

  it("avisa lo vencido de cada espacio después de los saludos y lo cuenta; si falla, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const orden: string[] = [];
    H.saludos.mockImplementation(async (ws: string) => (orden.push(`saludos ${ws}`), { preparados: 0, fallidos: 0 }));
    H.vencidas.mockImplementation(async (ws: string) => {
      orden.push(`vencidas ${ws}`);
      if (ws === "ws-2") throw new Error("sin Telegram");
      return { avisadas: 2 };
    });
    const r = await (await R.GET(req())).json();
    expect(H.vencidas).toHaveBeenCalledWith("ws-1", expect.any(Date));
    expect(orden).toEqual(["saludos ws-1", "vencidas ws-1", "saludos ws-2", "vencidas ws-2"]);
    expect(r).toMatchObject({ vencidas: 2, enviados: 2, errores: 1 });
    log.mockRestore();
  });

  it("arma las tarjetas de cada espacio; si falla, sigue con lo demás", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    H.tarjetas.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ armados: 2, avisos: 0 });
    expect(await (await R.GET(req())).json()).toMatchObject({ tarjetas: 2, errores: 1, enviados: 2 });
    log.mockRestore();
  });

  it("manda los correos para agendar de cada espacio y los cuenta; si fallan, sigue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    H.enlaces.mockImplementation(async (ws: string) => {
      if (ws === "ws-2") throw new Error("sin correo");
      return { enviados: 2, fallidos: 1 };
    });
    const r = await (await R.GET(req())).json();
    expect(H.enlaces).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ enlaces: 2, fallidos: 1, enviados: 2, errores: 1 });
    log.mockRestore();
  });

  it("un espacio que falla no frena a los demás", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    H.sincronizar.mockImplementation(async (ws: string) => {
      if (ws === "ws-1") throw new Error("se cayó");
      return { creadas: 0, movidas: 0 };
    });
    H.enviar.mockImplementation(async (ws: string) => {
      if (ws === "ws-1") throw new Error("se cayó");
      return { enviados: 3, fallidos: 1 };
    });
    const r = await (await R.GET(req())).json();
    expect(r).toMatchObject({ ok: true, espacios: 2, enviados: 3, fallidos: 1, errores: 2 });
    expect(H.enviar).toHaveBeenCalledWith("ws-2", expect.any(Date));
    log.mockRestore();
  });

  it("sin la dirección de FOTOFFICE lo avisa una vez por corrida y lo devuelve", async () => {
    H.url = "";
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await (await R.GET(req())).json();
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]![0])).toContain("NEXT_PUBLIC_APP_URL");
    expect(r).toMatchObject({ ok: true, espacios: 2, aviso: expect.stringContaining("NEXT_PUBLIC_APP_URL") });
    // Las tareas se sincronizan igual.
    expect(H.sincronizar).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it("maxDuration 300 y está en vercel.json cada 15 minutos", () => {
    expect(R.maxDuration).toBe(300);
    const cfg = JSON.parse(readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(cfg.crons.find((c) => c.path === "/api/cron/mi-dia")?.schedule).toBe("*/15 * * * *");
  });
});
