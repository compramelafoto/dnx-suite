import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: {} }));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => null }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: async () => null }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: async () => null }));

const { estaEncendido, inicioVaAMiDia } = await import("./encendido");
const { miDiaEncendido } = await import("./acceso");
const { cargarMiDia } = await import("./datos");

const WS = "ws-1";
const AHORA = new Date("2026-12-22T12:00:00-03:00");
const DESDE = new Date("2026-12-20T00:00:00.000Z");

const ESTADOS = [
  { nombre: "encendido con fecha", encendido: true, encendidoDesde: DESDE, esperado: true },
  { nombre: "encendido sin fecha", encendido: true, encendidoDesde: null, esperado: false },
  { nombre: "apagado con fecha", encendido: false, encendidoDesde: DESDE, esperado: false },
  { nombre: "apagado sin fecha", encendido: false, encendidoDesde: null, esperado: false },
] as const;

beforeEach(() => B.vaciar());

describe("estaEncendido: la única regla", () => {
  it("pide el interruptor prendido y la fecha de encendido", () => {
    for (const e of ESTADOS) expect(estaEncendido(e), e.nombre).toBe(e.esperado);
    expect(estaEncendido(null)).toBe(false);
    expect(estaEncendido(undefined)).toBe(false);
  });

  it("el menú y el inicio (miDiaEncendido) y la pantalla (cargarMiDia) dicen lo mismo en cada estado", async () => {
    for (const e of ESTADOS) {
      B.vaciar();
      B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: e.encendido, encendidoDesde: e.encendidoDesde, respaldoUserId: null });
      expect(await miDiaEncendido(WS), e.nombre).toBe(e.esperado);
      expect((await cargarMiDia({ workspaceId: WS, userId: 9, esAdmin: false }, AHORA)).encendido, e.nombre).toBe(e.esperado);
    }
  });

  it("encendido sin fecha: el inicio no manda a «Mi día» y «Mi día» vuelve al inicio una sola vez (sin ida y vuelta)", async () => {
    B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: null, respaldoUserId: null });
    // /dashboard: STAFF sin aviso, igual que dashboard/page.tsx.
    const enInicio = inicioVaAMiDia({ encendido: await miDiaEncendido(WS), rol: "STAFF", hayAviso: false });
    expect(enInicio).toBe(false);
    // /mi-dia: con `encendido: false` redirige a /dashboard, que ya no vuelve a mandar acá.
    expect((await cargarMiDia({ workspaceId: WS, userId: 9, esAdmin: false }, AHORA)).encendido).toBe(false);
  });
});

describe("inicioVaAMiDia", () => {
  it("sólo STAFF, con «Mi día» encendido y sin aviso que mostrar", () => {
    expect(inicioVaAMiDia({ encendido: true, rol: "STAFF", hayAviso: false })).toBe(true);
    expect(inicioVaAMiDia({ encendido: false, rol: "STAFF", hayAviso: false })).toBe(false);
    expect(inicioVaAMiDia({ encendido: true, rol: "STAFF", hayAviso: true })).toBe(false);
    expect(inicioVaAMiDia({ encendido: true, rol: "WORKSPACE_OWNER", hayAviso: false })).toBe(false);
    expect(inicioVaAMiDia({ encendido: true, rol: "WORKSPACE_ADMIN", hayAviso: false })).toBe(false);
    expect(inicioVaAMiDia({ encendido: true, rol: null, hayAviso: false })).toBe(false);
  });
});
