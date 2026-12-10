import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));

const { recordarCoordinaciones } = await import("./recordatorio");
type Deps = NonNullable<Parameters<typeof recordarCoordinaciones>[1]>;
type Fila = Awaited<ReturnType<NonNullable<Deps["db"]>["candidatas"]>>[number];

const MIN = 60_000;
// Lunes 7/12/2026 a las 10 h de Buenos Aires.
const AHORA = new Date("2026-12-07T13:00:00.000Z");
const JUEVES_17 = new Date("2026-12-10T20:00:00.000Z");
// Sábado 5/12 a las 18:30 BA y el mismo sábado a las 20 h BA.
const SABADO_1830 = new Date("2026-12-05T21:30:00.000Z");
const SABADO_20 = new Date("2026-12-05T23:00:00.000Z");
const LUNES_8 = new Date("2026-12-07T11:00:00.000Z");
const PUNTO = {
  id: "p1", nombre: "Lavalle 525", direccion: "Lavalle 525", localidad: "Rosario",
  horaDesde: 8, horaHasta: 19, dias: [1, 2, 3, 4, 5, 6], telegramChatId: "-100123", activo: true,
};

function fila(extra: Partial<Fila & { recordadoEn: Date | null; createdAt: Date }> = {}) {
  return {
    id: "c1", workspaceId: "w1", puntoId: "p1", waChatId: "chat1", pedidoId: null, tipo: "ENTREGA", inicio: JUEVES_17,
    detalle: "3 VHS", nombreCliente: "María", estado: "PENDIENTE", telegramMessageId: "77", contestoNombre: null,
    recordadoEn: null as Date | null, createdAt: new Date(AHORA.getTime() - 61 * MIN), ...extra,
  };
}

function armar(filas: ReturnType<typeof fila>[], punto: typeof PUNTO | null = PUNTO, token: string | null = "tok") {
  const usables = ["p1"];
  const db: NonNullable<Deps["db"]> = {
    puntosUsables: async () => usables,
    candidatas: async (hasta, ahora, limite, puntoIds) =>
      filas.filter((f) => f.estado === "PENDIENTE" && !f.recordadoEn && f.createdAt <= hasta && f.inicio > ahora && f.telegramMessageId !== null && puntoIds.includes(f.puntoId)).slice(0, limite),
    reclamar: async (id, ahora) => {
      const f = filas.find((x) => x.id === id && x.estado === "PENDIENTE" && !x.recordadoEn);
      if (!f) return false;
      f.recordadoEn = ahora;
      return true;
    },
  };
  const mandar = vi.fn(async (_t: string, _c: string, _h: string, _k: unknown, _r?: string) => "900" as string | null);
  const deps: Deps = { db, api: { mandar }, punto: async () => punto, token: async () => token };
  return { filas, mandar, deps, usables };
}

describe("recordarCoordinaciones", () => {
  it("reenvía al grupo una PENDIENTE de 61 minutos, dentro del horario, citando la tarjeta y con los botones", async () => {
    const { filas, mandar, deps } = armar([fila()]);
    expect(await recordarCoordinaciones(AHORA, deps)).toEqual({ recordadas: 1, fallidas: 0 });
    expect(mandar).toHaveBeenCalledTimes(1);
    const [token, chat, html, teclado, responderA] = mandar.mock.calls[0];
    expect(token).toBe("tok");
    expect(chat).toBe("-100123");
    expect(html.startsWith("⏰ Sigue esperando respuesta")).toBe(true);
    expect(html).toContain("María");
    expect(JSON.stringify(teclado)).toContain("pr:si:c1");
    expect(responderA).toBe("77");
    expect(filas[0].recordadoEn).toEqual(AHORA);
  });

  it("no reenvía la que ya fue recordada", async () => {
    const { mandar, deps } = armar([fila({ recordadoEn: new Date(AHORA.getTime() - 5 * MIN) })]);
    expect(await recordarCoordinaciones(AHORA, deps)).toEqual({ recordadas: 0, fallidas: 0 });
    expect(mandar).not.toHaveBeenCalled();
  });

  it("no recuerda antes de los 60 minutos", async () => {
    const { mandar, deps } = armar([fila({ createdAt: new Date(AHORA.getTime() - 59 * MIN) })]);
    expect((await recordarCoordinaciones(AHORA, deps)).recordadas).toBe(0);
    expect(mandar).not.toHaveBeenCalled();
  });

  it("la creada el sábado 18:30 espera al lunes 8 h", async () => {
    const { filas, mandar, deps } = armar([fila({ createdAt: SABADO_1830 })]);
    expect((await recordarCoordinaciones(SABADO_20, deps)).recordadas).toBe(0);
    expect(mandar).not.toHaveBeenCalled();
    expect((await recordarCoordinaciones(LUNES_8, deps)).recordadas).toBe(1);
    expect(filas[0].recordadoEn).toEqual(LUNES_8);
  });

  it("no recuerda si el horario pedido ya pasó, si el punto está inactivo o no tiene grupo ni token", async () => {
    const pasada = armar([fila({ inicio: new Date(AHORA.getTime() - MIN) })]);
    expect((await recordarCoordinaciones(AHORA, pasada.deps)).recordadas).toBe(0);
    const inactivo = armar([fila()], { ...PUNTO, activo: false });
    expect((await recordarCoordinaciones(AHORA, inactivo.deps)).recordadas).toBe(0);
    const sinGrupo = armar([fila()], { ...PUNTO, telegramChatId: null as unknown as string });
    expect((await recordarCoordinaciones(AHORA, sinGrupo.deps)).recordadas).toBe(0);
    const sinToken = armar([fila()], PUNTO, null);
    expect((await recordarCoordinaciones(AHORA, sinToken.deps)).recordadas).toBe(0);
    for (const x of [pasada, inactivo, sinGrupo, sinToken]) expect(x.mandar).not.toHaveBeenCalled();
  });

  it("si otra pasada ya la reclamó, no manda", async () => {
    const { deps, mandar } = armar([fila()]);
    deps.db!.reclamar = async () => false;
    expect((await recordarCoordinaciones(AHORA, deps)).recordadas).toBe(0);
    expect(mandar).not.toHaveBeenCalled();
  });

  it("50 filas descartables (punto inactivo, turno pasado) no impiden recordar una válida", async () => {
    const viejas = Array.from({ length: 55 }, (_, i) =>
      i % 2 ? fila({ id: `v${i}`, puntoId: "inactivo", createdAt: new Date(AHORA.getTime() - (200 - i) * MIN) }) : fila({ id: `v${i}`, inicio: new Date(AHORA.getTime() - MIN), createdAt: new Date(AHORA.getTime() - (200 - i) * MIN) }),
    );
    const valida = fila({ id: "valida" });
    const x = armar([...viejas, valida]);
    expect((await recordarCoordinaciones(AHORA, x.deps)).recordadas).toBe(1);
    expect(x.mandar).toHaveBeenCalledTimes(1);
    expect(x.mandar.mock.calls[0][3]).toBeTruthy();
    // Nada se descarta: ninguna fila ajena queda marcada.
    expect(x.filas.filter((f) => f.id !== "valida").every((f) => !f.recordadoEn)).toBe(true);
  });

  it("si el punto devuelve null (falla pasajera) la fila no se pierde y se recuerda en la pasada siguiente", async () => {
    const x = armar([fila()]);
    const bueno = x.deps.punto!;
    x.deps.punto = async () => null;
    expect((await recordarCoordinaciones(AHORA, x.deps)).recordadas).toBe(0);
    expect(x.filas[0].recordadoEn).toBeNull();
    x.deps.punto = bueno;
    expect((await recordarCoordinaciones(new Date(AHORA.getTime() + 15 * MIN), x.deps)).recordadas).toBe(1);
  });

  it("sin puntos utilizables no busca ni manda nada", async () => {
    const x = armar([fila()]);
    x.usables.length = 0;
    expect(await recordarCoordinaciones(AHORA, x.deps)).toEqual({ recordadas: 0, fallidas: 0 });
    expect(x.mandar).not.toHaveBeenCalled();
  });

  it("si Telegram no recibe el mensaje (mandar devuelve null) no se cuenta como recordada", async () => {
    const x = armar([fila()]);
    x.mandar.mockResolvedValueOnce(null);
    expect(await recordarCoordinaciones(AHORA, x.deps)).toEqual({ recordadas: 0, fallidas: 1 });
  });

  it("nunca lanza, aunque falle la base o Telegram", async () => {
    const { deps } = armar([fila()]);
    deps.db!.candidatas = async () => {
      throw new Error("x");
    };
    expect(await recordarCoordinaciones(AHORA, deps)).toEqual({ recordadas: 0, fallidas: 0 });
    const otra = armar([fila(), fila({ id: "c2" })]);
    otra.mandar.mockRejectedValueOnce(new Error("red"));
    expect((await recordarCoordinaciones(AHORA, otra.deps)).recordadas).toBe(1);
  });
});
