import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  personas: [] as { userId: number; chatId: string | null }[],
  yaEnviados: [] as { userId: number }[],
  reservas: [] as { id: string; userId: number }[],
  fichas: new Map<number, unknown>(),
  mandar: vi.fn(),
  cargar: vi.fn(),
  upsert: vi.fn(async (_a: unknown) => ({})),
  canal: { botUsername: "dnx_agentes_bot" } as { botUsername: string } | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeTelegramPersona: { findMany: async () => H.personas, upsert: H.upsert },
    fotofficeMiDiaResumen: {
      findMany: async () => [...H.yaEnviados, ...H.reservas.map((r) => ({ userId: r.userId }))],
      create: async (a: { data: { userId: number } }) => {
        if (H.reservas.some((r) => r.userId === a.data.userId)) throw Object.assign(new Error("único"), { code: "P2002" });
        const r = { id: `r${H.reservas.length + 1}`, userId: a.data.userId };
        H.reservas.push(r);
        return { id: r.id };
      },
      deleteMany: async (a: { where: { id: string } }) => {
        H.reservas = H.reservas.filter((r) => r.id !== a.where.id);
        return { count: 1 };
      },
    },
  },
}));
vi.mock("@/lib/app-url", () => ({ appUrl: () => "https://fotoffice.test" }));
vi.mock("@/lib/agentes/canal", () => ({ leerCanalAgentes: async () => H.canal, mandarMensaje: H.mandar, tokenAgentes: () => "TOKEN" }));
vi.mock("@/lib/equipo/repositorio", () => ({
  fichaActivaDe: async (_ws: string, userId: number) => H.fichas.get(userId) ?? null,
  fichaHorario: (f: { franjas: unknown; sabadosAlternados: boolean; sabadoReferencia: string | null }) => f,
}));
vi.mock("@/lib/mi-dia/datos", () => ({ cargarMiDia: H.cargar }));

const { enviarResumenes, generarEnlaceTelegram } = await import("./telegram");

const WS = "ws-1";
// Martes 22/12/2026 a las 14:05 de Argentina.
const AHORA = new Date("2026-12-22T17:05:00.000Z");
const MARTES = 1;

function ficha(inicioMin: number, finMin: number) {
  return { ficha: { franjas: [{ diaSemana: MARTES, inicioMin, finMin }], sabadosAlternados: false, sabadoReferencia: null, cambios: [] }, name: null, email: "x@x.test" };
}
const item = (id: string) => ({ tipo: "TAREA", id, titulo: id, detalle: null, vence: "2026-12-22", enlace: null, obligatoria: false, puedeNoAplica: true });
function dia(nombre: string, atrasadas: number, hoy: number, aprobar = 0) {
  return {
    encendido: true,
    nombre,
    paraAprobar: Array.from({ length: aprobar }, (_, i) => ({ id: `p${i}` })),
    grupos: { atrasadas: Array.from({ length: atrasadas }, (_, i) => item(`a${i}`)), hoy: Array.from({ length: hoy }, (_, i) => item(`h${i}`)), semana: [] },
  };
}

beforeEach(() => {
  H.personas = [];
  H.yaEnviados = [];
  H.reservas = [];
  H.fichas = new Map();
  H.canal = { botUsername: "dnx_agentes_bot" };
  H.mandar.mockReset().mockResolvedValue({ ok: true, resultado: { messageId: "1" } });
  H.cargar.mockReset();
  H.upsert.mockClear();
});

describe("enviarResumenes", () => {
  it("le manda a quien empezó su horario el resumen con sus tareas, y una sola vez", async () => {
    H.personas = [{ userId: 7, chatId: "777" }];
    H.fichas.set(7, ficha(14 * 60, 19 * 60));
    H.cargar.mockResolvedValue(dia("Cami", 2, 4));
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 1, fallidos: 0 });
    expect(H.mandar).toHaveBeenCalledWith("TOKEN", "777", "Buen día Cami: hoy tenés 6 tareas, 2 atrasadas.\nhttps://fotoffice.test/mi-dia", null, {});
    expect(H.reservas).toHaveLength(1);

    // Una segunda corrida ya ve la fila del día.
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 0, fallidos: 0 });
    expect(H.mandar).toHaveBeenCalledOnce();
  });

  it("cuenta lo que tiene para aprobar, aunque no tenga tareas", async () => {
    H.personas = [{ userId: 7, chatId: "777" }];
    H.fichas.set(7, ficha(14 * 60, 19 * 60));
    H.cargar.mockResolvedValue(dia("Sabi", 0, 0, 1));
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 1, fallidos: 0 });
    expect(H.mandar).toHaveBeenCalledWith("TOKEN", "777", "Buen día Sabi: hoy tenés 1 para aprobar.\nhttps://fotoffice.test/mi-dia", null, {});
  });

  it("la compra aprobada que Daniel sólo mira no le cuenta como «para aprobar»", async () => {
    H.personas = [{ userId: 7, chatId: "777" }];
    H.fichas.set(7, ficha(14 * 60, 19 * 60));
    const d = dia("Daniel", 0, 1, 1);
    H.cargar.mockResolvedValue({ ...d, paraAprobar: [...d.paraAprobar, { id: "pc1", compra: { estado: "APROBADA", soloMirar: true } }] });
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 1, fallidos: 0 });
    expect(H.mandar).toHaveBeenCalledWith("TOKEN", "777", expect.stringContaining("1 para aprobar"), null, {});
  });

  it("dos corridas juntas: la que no vio la reserva choca con la clave única y no manda", async () => {
    H.personas = [{ userId: 7, chatId: "777" }];
    H.fichas.set(7, ficha(14 * 60, 19 * 60));
    H.cargar.mockResolvedValue(dia("Cami", 0, 1));
    H.reservas = [{ id: "r0", userId: 7 }];
    H.yaEnviados = [];
    const { prisma } = await import("@repo/db");
    const findMany = vi.spyOn(prisma.fotofficeMiDiaResumen, "findMany").mockResolvedValueOnce([] as never);
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 0, fallidos: 0 });
    expect(H.mandar).not.toHaveBeenCalled();
    findMany.mockRestore();
  });

  it("sin nada al empezar el horario no manda, y tampoco más tarde ese día aunque aparezca una tarea", async () => {
    H.personas = [{ userId: 5, chatId: "555" }];
    H.fichas.set(5, ficha(8 * 60, 19 * 60));
    H.cargar.mockResolvedValue(dia("Sabi", 0, 0));
    // 08:00 de Argentina.
    expect(await enviarResumenes(WS, new Date("2026-12-22T11:00:00.000Z"))).toEqual({ enviados: 0, fallidos: 0 });
    expect(H.reservas.map((r) => r.userId)).toEqual([5]);
    // 15:00: le apareció una tarea para hoy.
    H.cargar.mockResolvedValue(dia("Sabi", 0, 1));
    expect(await enviarResumenes(WS, new Date("2026-12-22T18:00:00.000Z"))).toEqual({ enviados: 0, fallidos: 0 });
    expect(H.mandar).not.toHaveBeenCalled();
  });

  it("no le manda a quien todavía no empezó, ya lo recibió hoy o no tiene nada (a ésta le marca el día)", async () => {
    H.personas = [
      { userId: 1, chatId: "1" },
      { userId: 2, chatId: "2" },
      { userId: 3, chatId: "3" },
      { userId: 4, chatId: "4" },
    ];
    H.fichas.set(1, ficha(15 * 60, 19 * 60));
    H.fichas.set(2, ficha(9 * 60, 19 * 60));
    H.fichas.set(3, ficha(9 * 60, 19 * 60));
    // La 4 no tiene ficha activa.
    H.yaEnviados = [{ userId: 2 }];
    H.cargar.mockResolvedValue(dia("Eve", 0, 0));
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 0, fallidos: 0 });
    expect(H.cargar).toHaveBeenCalledOnce();
    expect(H.mandar).not.toHaveBeenCalled();
    expect(H.reservas.map((r) => r.userId)).toEqual([3]);
  });

  it("si Telegram no lo acepta, borra la reserva para reintentar; una falla no frena a las demás", async () => {
    H.personas = [
      { userId: 1, chatId: "1" },
      { userId: 2, chatId: "2" },
      { userId: 3, chatId: "3" },
    ];
    for (const u of [1, 2, 3]) H.fichas.set(u, ficha(9 * 60, 19 * 60));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    H.cargar.mockImplementation(async ({ userId }: { userId: number }) => {
      if (userId === 2) throw new Error("se cayó la base");
      return dia(`P${userId}`, 0, 1);
    });
    H.mandar.mockImplementation(async (_t: string, chatId: string) => (chatId === "1" ? { ok: false, codigo: "RED" } : { ok: true, resultado: { messageId: "1" } }));
    expect(await enviarResumenes(WS, AHORA)).toEqual({ enviados: 1, fallidos: 2 });
    expect(H.reservas.map((r) => r.userId)).toEqual([3]);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});

describe("generarEnlaceTelegram", () => {
  it("deja un código de 30 minutos para esa persona y devuelve el enlace al bot", async () => {
    const enlace = await generarEnlaceTelegram(WS, 7, AHORA);
    expect(enlace).toMatch(/^https:\/\/t\.me\/dnx_agentes_bot\?start=[A-Z2-9]{10}$/);
    const codigo = enlace!.split("=")[1];
    expect(H.upsert).toHaveBeenCalledWith({
      where: { workspaceId_userId: { workspaceId: WS, userId: 7 } },
      create: { workspaceId: WS, userId: 7, linkCode: codigo, linkCodeExpiresAt: new Date("2026-12-22T17:35:00.000Z") },
      update: { linkCode: codigo, linkCodeExpiresAt: new Date("2026-12-22T17:35:00.000Z") },
    });
  });

  it("sin bot de agentes conectado no hay enlace", async () => {
    H.canal = null;
    expect(await generarEnlaceTelegram(WS, 7, AHORA)).toBeNull();
    expect(H.upsert).not.toHaveBeenCalled();
  });
});
