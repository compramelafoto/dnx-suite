import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));

const P = await import("./puntos");

const AHORA = new Date("2026-12-07T15:00:00.000Z");
const DUENO = { workspaceId: "w1", userId: 1, userLabel: "Daniel", role: "WORKSPACE_OWNER" };
const SIN_PERMISO = { workspaceId: "w1", userId: 2, userLabel: "Colaborador", role: "MEMBER", acceso: { role: "MEMBER", levels: {} } as never };
const VALIDO = { nombre: "Lavalle 525", direccion: "Lavalle 525", localidad: "Rafaela", horaDesde: 9, horaHasta: 18, dias: [1, 2, 3, 4, 5], medios: ["VHS", "DVD"] };

function dbFalsa(extra: { equipo?: number[]; circuitos?: string[]; existentes?: string[] } = {}) {
  const creados: unknown[] = [];
  const actualizados: { id: string; datos: unknown }[] = [];
  const codigos: { id: string; codigo: string; vence: Date }[] = [];
  const db = {
    puntos: {
      listarActivos: vi.fn(async () => []),
      listarTodos: vi.fn(async () => []),
      porId: vi.fn(async () => null),
      porChat: vi.fn(async () => null),
      crear: vi.fn(async (_ws: string, d: unknown) => void creados.push(d)),
      actualizar: vi.fn(async (_ws: string, id: string, datos: unknown) => {
        if (!(extra.existentes ?? []).includes(id)) return false;
        actualizados.push({ id, datos });
        return true;
      }),
      ponerCodigo: vi.fn(async (_ws: string, id: string, codigo: string, vence: Date) => {
        if (!(extra.existentes ?? []).includes(id)) return false;
        codigos.push({ id, codigo, vence });
        return true;
      }),
    },
    esDelEquipo: vi.fn(async (_ws: string, u: number) => (extra.equipo ?? []).includes(u)),
    circuitoActivo: vi.fn(async (_ws: string, c: string) => (extra.circuitos ?? []).includes(c)),
  };
  return { db, creados, actualizados, codigos };
}

describe("guardarPunto", () => {
  it("sin permiso de configurar devuelve el error de permiso y no guarda", async () => {
    const f = dbFalsa();
    expect(await P.guardarPunto(SIN_PERMISO, VALIDO, { db: f.db })).toEqual({ ok: false, error: P.MENSAJES_PUNTO.sinPermiso });
    expect(f.creados).toHaveLength(0);
  });

  it("crea un punto válido (sin id)", async () => {
    const f = dbFalsa();
    expect(await P.guardarPunto(DUENO, VALIDO, { db: f.db })).toEqual({ ok: true });
    expect(f.creados[0]).toMatchObject({ nombre: "Lavalle 525", medios: ["VHS", "DVD"], dias: [1, 2, 3, 4, 5], responsableUserId: null, circuitId: null });
  });

  it("rechaza medios fuera de VHS/DVD/CD o vacíos", async () => {
    const f = dbFalsa();
    expect(await P.guardarPunto(DUENO, { ...VALIDO, medios: ["VHS", "BETA"] }, { db: f.db })).toEqual({ ok: false, error: P.MENSAJES_PUNTO.medios });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, medios: [] }, { db: f.db })).toEqual({ ok: false, error: P.MENSAJES_PUNTO.medios });
    expect(f.creados).toHaveLength(0);
  });

  it("valida nombre, dirección, horario y días", async () => {
    const f = dbFalsa();
    expect(await P.guardarPunto(DUENO, { ...VALIDO, nombre: "  " }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.nombre });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, direccion: "" }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.direccion });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, horaDesde: 18, horaHasta: 9 }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.horario });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, horaHasta: 25 }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.horario });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, dias: [] }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.dias });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, dias: [7] }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.dias });
    expect(f.creados).toHaveLength(0);
  });

  it("el horario del sábado es opcional; si va, lleva las dos horas y la apertura antes del cierre", async () => {
    const f = dbFalsa();
    expect(await P.guardarPunto(DUENO, VALIDO, { db: f.db })).toEqual({ ok: true });
    expect(f.creados[0]).toMatchObject({ horaDesdeSabado: null, horaHastaSabado: null });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, horaDesdeSabado: 9, horaHastaSabado: 14 }, { db: f.db })).toEqual({ ok: true });
    expect(f.creados[1]).toMatchObject({ horaDesde: 9, horaHasta: 18, horaDesdeSabado: 9, horaHastaSabado: 14 });
    for (const malo of [{ horaDesdeSabado: 9 }, { horaHastaSabado: 14 }, { horaDesdeSabado: 14, horaHastaSabado: 9 }, { horaDesdeSabado: 9, horaHastaSabado: 25 }]) {
      expect(await P.guardarPunto(DUENO, { ...VALIDO, ...malo }, { db: f.db }), JSON.stringify(malo)).toEqual({ ok: false, error: P.MENSAJES_PUNTO.horarioSabado });
    }
    expect(f.creados).toHaveLength(2);
  });

  it("el responsable tiene que ser del equipo y el circuito, uno activo del workspace", async () => {
    const f = dbFalsa({ equipo: [5], circuitos: ["c1"] });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, responsableUserId: 9 }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.responsable });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, circuitId: "cX" }, { db: f.db })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.circuito });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, responsableUserId: 5, circuitId: "c1" }, { db: f.db })).toEqual({ ok: true });
    expect(f.creados[0]).toMatchObject({ responsableUserId: 5, circuitId: "c1" });
  });

  it("con id actualiza sólo si el punto es del workspace", async () => {
    const f = dbFalsa({ existentes: ["p1"] });
    expect(await P.guardarPunto(DUENO, { ...VALIDO, id: "p1" }, { db: f.db })).toEqual({ ok: true });
    expect(f.actualizados[0].id).toBe("p1");
    expect(await P.guardarPunto(DUENO, { ...VALIDO, id: "ajeno" }, { db: f.db })).toEqual({ ok: false, error: P.MENSAJES_PUNTO.noExiste });
  });
});

describe("codigoDeGrupo", () => {
  const conexion = async () => ({ botUsername: "dnx_bot" }) as never;

  it("arma el enlace ?startgroup= con el bot de la conexión y un código que vence en MINUTOS_CODIGO", async () => {
    const f = dbFalsa({ existentes: ["p1"] });
    const r = await P.codigoDeGrupo(DUENO, "p1", { db: f.db, conexion, ahora: () => AHORA });
    expect(r.ok).toBe(true);
    const { codigo, vence } = { codigo: f.codigos[0].codigo, vence: f.codigos[0].vence };
    expect(r).toEqual({ ok: true, enlace: `https://t.me/dnx_bot?startgroup=${codigo}` });
    expect(vence.getTime()).toBe(AHORA.getTime() + 30 * 60_000);
  });

  it("sin conexión con el bot devuelve «Primero conectá el bot.»", async () => {
    const f = dbFalsa({ existentes: ["p1"] });
    expect(await P.codigoDeGrupo(DUENO, "p1", { db: f.db, conexion: async () => null })).toEqual({ ok: false, error: "Primero conectá el bot." });
  });

  it("sin permiso o con un punto ajeno no genera nada", async () => {
    const f = dbFalsa();
    expect(await P.codigoDeGrupo(SIN_PERMISO, "p1", { db: f.db, conexion })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.sinPermiso });
    expect(await P.codigoDeGrupo(DUENO, "ajeno", { db: f.db, conexion })).toMatchObject({ ok: false, error: P.MENSAJES_PUNTO.noExiste });
  });
});

describe("puntosDelWorkspace", () => {
  it("devuelve todos los puntos y, si la base falla, una lista vacía", async () => {
    const f = dbFalsa();
    const punto = { id: "p1", activo: false } as never;
    f.db.puntos.listarTodos.mockResolvedValueOnce([punto]);
    expect(await P.puntosDelWorkspace("w1", { db: f.db })).toEqual([punto]);
    f.db.puntos.listarTodos.mockRejectedValueOnce({ code: "P2021" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await P.puntosDelWorkspace("w1", { db: f.db })).toEqual([]);
  });
});
