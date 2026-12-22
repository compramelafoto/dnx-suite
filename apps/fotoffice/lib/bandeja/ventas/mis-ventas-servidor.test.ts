import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));

const { leerMisVentas, veTodoElEquipo } = await import("./mis-ventas-servidor");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const AHORA = new Date("2026-12-21T15:00:00.000Z");
const d = (iso: string) => new Date(iso);

const ctxDe = (userId: number, role: string, levels: Record<string, "VIEW" | "MANAGE" | "NONE"> = { "whatsapp-inbox": "MANAGE" }) => ({
  workspaceId: "w1", userId, userLabel: "x", role, acceso: { role, levels } as never,
});
const ANA = ctxDe(2, "STAFF");
const DUENO = ctxDe(1, "WORKSPACE_OWNER");
const personas = async () => [
  { userId: 2, nombre: "Ana", puedeOperar: true },
  { userId: 3, nombre: "Leo", puedeOperar: true },
  { userId: 5, nombre: "Sólo mira", puedeOperar: false },
];

async function sistema(autorUserId: number | null, texto: string, createdAt: Date, workspaceId = "w1") {
  await P.fotofficeWaMensaje.create({ data: { workspaceId, chatId: "c1", direccion: "SISTEMA", autor: "SISTEMA", tipo: "TEXTO", texto, autorUserId, createdAt } });
}
async function pedido(id: string, vendedorUserId: number | null, totalArs: string, cobros: { paidAt: Date; amountArs?: string; voidedAt?: Date }[], status = "CONFIRMADO") {
  B.agregar("fotofficePedido", { id, workspaceId: "w1", number: id, clientId: "cl", totals: {}, totalArs, vendedorUserId, status });
  for (const [i, c] of cobros.entries()) {
    B.agregar("fotofficeCobro", { id: `${id}-${i}`, workspaceId: "w1", pedidoId: id, receiptNumber: `${id}-${i}`, receiptTokenHash: `h-${id}-${i}`, amountArs: c.amountArs ?? "100.00", paidAt: c.paidAt, method: "EFECTIVO", voidedAt: c.voidedAt ?? null });
  }
}

beforeEach(async () => {
  B.vaciar();
  B.agregar("user", { id: 1, name: "Daniel", email: "d@x.com" });
  B.agregar("user", { id: 2, name: "Ana", email: "a@x.com" });
  B.agregar("user", { id: 3, name: "Leo", email: "l@x.com" });
  await sistema(2, "Ana tomó la consulta", d("2026-12-02T12:00:00Z"));
  await sistema(3, "Leo tomó la consulta", d("2026-12-03T12:00:00Z"));
  await sistema(3, "Volvió a Disponibles: Leo no le escribió en 24 h", d("2026-12-04T12:00:00Z"));
  await sistema(3, "Leo soltó la consulta", d("2026-12-04T13:00:00Z"));
  await sistema(2, "Ana tomó el chat", d("2026-12-05T12:00:00Z"));
  await sistema(2, "Ana tomó la consulta", d("2026-11-30T12:00:00Z")); // otro mes
  await sistema(2, "Ana tomó la consulta", d("2026-12-06T12:00:00Z"), "w2"); // otra institución
  await pedido("p1", 2, "750000.00", [{ paidAt: d("2026-12-10T12:00:00Z") }, { paidAt: d("2026-12-15T12:00:00Z") }]);
  await pedido("p2", 2, "500000.00", [{ paidAt: d("2026-11-10T12:00:00Z") }, { paidAt: d("2026-12-12T12:00:00Z") }]); // señado en noviembre
  await pedido("p3", 3, "850000.00", [{ paidAt: d("2026-12-11T12:00:00Z") }], "CANCELADO");
  await pedido("p4", 1, "400000.00", [{ paidAt: d("2026-12-01T03:30:00Z") }]); // Daniel, sin cuenta: igual cuenta
  await pedido("p5", 3, "300000.00", [{ paidAt: d("2026-11-20T12:00:00Z"), voidedAt: d("2026-11-21T12:00:00Z") }, { paidAt: d("2026-12-13T12:00:00Z") }]); // la seña de noviembre se anuló
  await pedido("p6", null, "999999.00", [{ paidAt: d("2026-12-13T12:00:00Z") }]); // sin vendedor/a
});

describe("veTodoElEquipo", () => {
  it("dueño y administradores sí; el equipo no", () => {
    expect(veTodoElEquipo("WORKSPACE_OWNER")).toBe(true);
    expect(veTodoElEquipo("WORKSPACE_ADMIN")).toBe(true);
    expect(veTodoElEquipo("STAFF")).toBe(false);
    expect(veTodoElEquipo(null)).toBe(false);
  });
});

describe("leerMisVentas", () => {
  it("sin Ver en la Bandeja: null", async () => {
    expect(await leerMisVentas(ctxDe(2, "STAFF", {}), "2026-12", { ahora: AHORA })).toBeNull();
  });

  it("una persona del equipo ve sólo su fila", async () => {
    const r = (await leerMisVentas(ANA, "2026-12", { ahora: AHORA, personas }))!;
    expect(r).toMatchObject({ mes: "2026-12", todos: false, pct: 10 });
    expect(r.filas).toEqual([{ userId: 2, nombre: "Ana", tomadas: 1, liberadas: 0, senadas: 1, vendidoMinor: 75_000_000, comisionMinor: 7_500_000 }]);
  });

  it("quien no tuvo nada en el mes ve su fila en cero", async () => {
    const r = (await leerMisVentas(ANA, "2026-10", { ahora: AHORA, personas }))!;
    expect(r.filas).toEqual([{ userId: 2, nombre: "Ana", tomadas: 0, liberadas: 0, senadas: 0, vendidoMinor: 0, comisionMinor: 0 }]);
  });

  it("el dueño ve a todo el equipo, incluido él mismo sin cuenta", async () => {
    const r = (await leerMisVentas(DUENO, "2026-12", { ahora: AHORA, personas }))!;
    expect(r.todos).toBe(true);
    expect(r.filas).toEqual([
      { userId: 2, nombre: "Ana", tomadas: 1, liberadas: 0, senadas: 1, vendidoMinor: 75_000_000, comisionMinor: 7_500_000 },
      { userId: 1, nombre: "Daniel", tomadas: 0, liberadas: 0, senadas: 1, vendidoMinor: 40_000_000, comisionMinor: 4_000_000 },
      { userId: 3, nombre: "Leo", tomadas: 1, liberadas: 1, senadas: 1, vendidoMinor: 30_000_000, comisionMinor: 3_000_000 },
    ]);
  });
});
