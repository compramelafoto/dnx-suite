import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({
  prisma: B.prisma,
  Prisma: { JsonNull: null, sql: (strings: readonly string[], ...values: unknown[]) => ({ strings, values }) },
}));
vi.mock("@/lib/presupuestos/sitio", () => ({
  sitioDelWorkspace: async (ws: string) => ({ workspaceId: ws, slug: "dnxestudio", customDomain: null, nombre: "DNX Estudio", logoUrl: null, whatsapp: null, email: null }),
  workspaceDelSlug: async () => "ws-1",
}));
vi.mock("@/lib/galerias/almacen", () => ({
  urlDeLecturaMusica: vi.fn(),
  urlsDeLecturaPorLote: vi.fn(async () => new Map()),
  urlDeLecturaFoto: vi.fn(),
  urlDeDescargaFoto: vi.fn(),
  urlDeDescargaOriginal: vi.fn(),
}));

const S = await import("./servidor");
const { crearPedidoManual } = await import("@/lib/pedidos/pedidos");
const { tokenDeGaleriaCliente, hashDeToken } = await import("@/lib/galerias/enlace");
const { WORKSPACE_DNX_ESTUDIO, ofertaDelWorkspace } = await import("./oferta");

/**
 * «Quiero mi fotolibro» desde la galería: el pedido nace con los montos del servidor, una sola vez por cliente
 * de galería (la clave del alta), y la cuota que toca queda esperando la transferencia.
 */

// 12:00 en Buenos Aires del 7/12/2026.
const AHORA = new Date("2026-12-07T15:00:00.000Z");
const EMITIDO = new Date("2026-10-01T12:00:00.000Z");
const TOKEN = tokenDeGaleriaCliente("gc1", EMITIDO, "clave-de-prueba");
const OFERTAS = { "ws-1": ofertaDelWorkspace(WORKSPACE_DNX_ESTUDIO)! };

const NIVELES = { orders: "MANAGE", projects: "MANAGE" };
const DUENO = { workspaceId: "ws-1", userId: 1, userLabel: "Galería: fotolibro", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: NIVELES } as never };

const crear = vi.fn((ctx: Parameters<typeof crearPedidoManual>[0], datos: Parameters<typeof crearPedidoManual>[1]) => crearPedidoManual(ctx, datos, { ahora: () => AHORA }));
const cliente = vi.fn(async (_ws: string, c: { clientId: string | null }) => c.clientId ?? "cli-nuevo");
const avisarEstudio = vi.fn(async () => "ENVIADO");
const programar = vi.fn((tarea: () => Promise<unknown>) => void tarea());
const deps = {
  avisarEstudio,
  programar,
  ahora: () => AHORA,
  ofertas: OFERTAS,
  moduloEncendido: async () => true,
  ctxDelDuenio: async () => DUENO,
  cliente,
  crear,
  enlace: async () => "https://dnxfotografia.com.ar/pedido/tok",
};

const pedidos = () => B.datos.fotofficePedido;
const cuotas = () => B.datos.fotofficePedidoCuota as Record<string, unknown>[];
const esperas = () => B.datos.fotofficeEsperaPago as Record<string, unknown>[];

let errores: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  B.vaciar();
  B.agregar("client", { id: "cli-1", workspaceId: "ws-1", kind: "PERSONA", firstName: "Ana", lastName: "Gómez", businessName: null, email: "ana@x.com" });
  B.agregar("client", { id: "cli-nuevo", workspaceId: "ws-1", kind: "PERSONA", firstName: "Luz", lastName: null, businessName: null });
  B.agregar("fotofficeGaleria", { id: "g1", workspaceId: "ws-1", proyectoId: "pr1", number: "G-1", name: "XV de Ana", status: "PUBLICADA", ownerUserId: 7, orderMode: "NOMBRE" });
  B.agregar("fotofficeGaleriaCliente", {
    id: "gc1", workspaceId: "ws-1", galeriaId: "g1", clientId: "cli-1", name: "Ana Gómez", email: "ana@x.com", tokenHash: hashDeToken(TOKEN), tokenIssuedAt: EMITIDO,
  });
  B.agregar("fotofficeCobroAjustes", { workspaceId: "ws-1", autoConfirmarPedido: false, alias: "dnx.estudio", cbuCvu: null, titular: "DNX Estudio", cuit: null, banco: "Banco", montoUnico: true });
  errores = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(JSON.stringify(errores.mock.calls)).not.toMatch(/Ana|Gómez|ana@x/);
  errores.mockRestore();
});

describe("confirmar el fotolibro", () => {
  it("un solo pago: pedido de $536.000 (ítem a $670.000 con 20% de descuento), una cuota esperando la transferencia", async () => {
    const r = await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps);
    if (!r.ok) throw new Error(r.error);
    expect(r.nuevo).toBe(true);
    expect(pedidos()).toHaveLength(1);
    const p = pedidos()[0]!;
    expect(p).toMatchObject({ clientId: "cli-1", altaKey: "fotolibro-oferta-gc1", status: "CONFIRMADO", eventLabel: "Fotolibro de la fiesta · XV de Ana" });
    expect(Number(p.totalArs)).toBe(536_000);
    expect((p.items as { precioUnitario: number; nombre: string }[])[0]).toMatchObject({ precioUnitario: 670_000, nombre: expect.stringContaining("caja de madera") });
    expect(p.totals).toMatchObject({ descuento: { tipo: "PORCENTAJE", valor: 20 } });
    expect(cuotas().map((c) => Number(c.amountArs))).toEqual([536_000]);
    // Monto único: se le suma $1 para reconocer la transferencia.
    expect(r.estado).toMatchObject({ forma: "UN_PAGO", total: 536_000, cancelado: false, proxima: { posicion: 1, saldo: 536_000, aTransferir: 536_001 } });
    expect(r.transferencia).toMatchObject({ alias: "dnx.estudio", titular: "DNX Estudio" });
    expect(r.enlacePedido).toBe("https://dnxfotografia.com.ar/pedido/tok");
    expect(esperas()).toHaveLength(1);
  });

  it("3 pagos: pedido de $670.000 en 3 cuotas mensuales por transferencia; la primera queda esperando", async () => {
    const r = await S.confirmarFotolibro("ws-1", TOKEN, "CUOTAS", deps);
    if (!r.ok) throw new Error(r.error);
    expect(Number(pedidos()[0]!.totalArs)).toBe(670_000);
    expect(r.estado.forma).toBe("CUOTAS");
    expect(r.estado.cuotas.map((c) => [c.posicion, c.vence, c.importe])).toEqual([
      [1, "2026-12-07", 223_333.33],
      [2, "2027-01-07", 223_333.33],
      [3, "2027-02-07", 223_333.34],
    ]);
    expect(cuotas().every((c) => c.suggestedMethod === "TRANSFERENCIA")).toBe(true);
    expect(r.estado.proxima).toMatchObject({ posicion: 1, saldo: 223_333.33, aTransferir: 223_334.33 });
    expect(esperas()).toHaveLength(1);
  });

  it("es idempotente: un doble clic, volver a entrar o elegir la otra forma devuelven el mismo pedido", async () => {
    const a = await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps);
    const [b, c] = await Promise.all([S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps), S.confirmarFotolibro("ws-1", TOKEN, "CUOTAS", deps)]);
    if (!a.ok || !b.ok || !c.ok) throw new Error("falló");
    expect(pedidos()).toHaveLength(1);
    expect(cuotas()).toHaveLength(1);
    expect(esperas()).toHaveLength(1);
    expect(b.nuevo).toBe(false);
    expect(c.nuevo).toBe(false);
    expect(c.estado).toEqual(a.estado);
    expect(c.estado.forma).toBe("UN_PAGO");
    // La página, al volver a entrar, lee el mismo pedido.
    const v = await S.vistaDelPedidoOferta("ws-1", "gc1", deps);
    expect(v?.estado).toEqual(a.estado);
  });

  it("el ítem del pedido sale con el tipo de fiesta de las coberturas del cliente", async () => {
    B.agregar("fotofficePedido", {
      id: "ped-cobertura", workspaceId: "ws-1", number: "7", clientId: "cli-1", status: "ENTREGADO", totalArs: "900000.00", totals: {},
      items: [{ nombre: "Cobertura casamiento completo", opcional: false }], createdAt: new Date("2026-03-01"),
    });
    expect(await S.fiestaDelCliente("ws-1", "cli-1")).toBe("CASAMIENTO");
    expect(await S.fiestaDelCliente("ws-1", null)).toBe("FIESTA");
    await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps);
    const nuevo = pedidos().find((p) => p.altaKey === "fotolibro-oferta-gc1")!;
    expect((nuevo.items as { nombre: string }[])[0]!.nombre).toMatch(/^Fotolibro del casamiento — /);
  });

  it("sin contacto en la galería: se busca o crea uno y el pedido va a su nombre", async () => {
    B.datos.fotofficeGaleriaCliente[0]!.clientId = null;
    const r = await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps);
    expect(r.ok).toBe(true);
    expect(cliente).toHaveBeenCalledTimes(1);
    expect(pedidos()[0]).toMatchObject({ clientId: "cli-nuevo" });
  });

  it("del navegador sólo se toma la forma: otra cosa no crea nada", async () => {
    for (const forma of [undefined, "GRATIS", { total: 1 }]) {
      expect(await S.confirmarFotolibro("ws-1", TOKEN, forma, deps)).toEqual({ ok: false, error: S.MENSAJES_OFERTA.forma });
    }
    expect(pedidos()).toHaveLength(0);
  });
});

describe("aviso al estudio", () => {
  it("se avisa una sola vez, al crear el pedido; no al repetir ni al elegir la otra forma", async () => {
    await S.confirmarFotolibro("ws-1", TOKEN, "CUOTAS", deps);
    expect(avisarEstudio).toHaveBeenCalledTimes(1);
    expect(avisarEstudio).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      pedidoId: pedidos()[0]!.id,
      numero: pedidos()[0]!.number,
      galeria: { numero: "G-1", nombre: "XV de Ana", ownerUserId: 7 },
      cliente: { nombre: "Ana Gómez", email: "ana@x.com", telefono: null },
      forma: "CUOTAS",
      cuotas: 3,
      total: 670_000,
      primeraTransferencia: 223_334.33,
    });
    await S.confirmarFotolibro("ws-1", TOKEN, "CUOTAS", deps);
    await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps);
    expect(avisarEstudio).toHaveBeenCalledTimes(1);
    expect(programar).toHaveBeenCalledTimes(1);
  });

  it("si el aviso falla, la confirmación sigue", async () => {
    const r = await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", {
      ...deps,
      programar: () => {
        throw new Error("sin after");
      },
    });
    expect(r).toMatchObject({ ok: true, nuevo: true });
    const s = await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", { ...deps, avisarEstudio: async () => Promise.reject(new Error("smtp")) });
    expect(s).toMatchObject({ ok: true, nuevo: false });
  });
});

describe("cuándo no se crea nada", () => {
  it.each([
    ["token desconocido", "A".repeat(43)],
    ["token sin forma", "xyz"],
    ["no es texto", 123],
  ])("token inválido (%s)", async (_n, token) => {
    expect(await S.confirmarFotolibro("ws-1", token, "UN_PAGO", deps)).toEqual({ ok: false, error: S.MENSAJES_OFERTA.noDisponible });
    expect(await S.resolverClienteDeOferta("ws-1", token)).toBeNull();
    expect(pedidos()).toHaveLength(0);
  });

  it("enlace anulado o galería sin publicar", async () => {
    B.datos.fotofficeGaleriaCliente[0]!.revokedAt = new Date();
    expect((await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps)).ok).toBe(false);
    B.datos.fotofficeGaleriaCliente[0]!.revokedAt = null;
    B.datos.fotofficeGaleria[0]!.status = "BORRADOR";
    expect((await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps)).ok).toBe(false);
    expect(pedidos()).toHaveLength(0);
  });

  it("oferta apagada o de otra organización", async () => {
    const apagada = { "ws-1": { ...OFERTAS["ws-1"], encendida: false } };
    expect(await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", { ...deps, ofertas: apagada })).toEqual({ ok: false, error: S.MENSAJES_OFERTA.noDisponible });
    expect(await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", { ...deps, ofertas: {} })).toEqual({ ok: false, error: S.MENSAJES_OFERTA.noDisponible });
    expect(crear).not.toHaveBeenCalled();
    expect(pedidos()).toHaveLength(0);
  });

  it("promoción vencida: no se crea; el que ya lo pidió sigue viendo su pedido", async () => {
    const enero = { ...deps, ahora: () => new Date("2027-01-01T15:00:00.000Z") };
    expect(await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", enero)).toEqual({ ok: false, error: S.MENSAJES_OFERTA.vencida });
    expect(pedidos()).toHaveLength(0);
    await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", deps);
    expect(await S.confirmarFotolibro("ws-1", TOKEN, "CUOTAS", enero)).toMatchObject({ ok: true, nuevo: false });
    expect(pedidos()).toHaveLength(1);
  });

  it("sin el módulo Pedidos o sin dueño: no se crea", async () => {
    expect((await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", { ...deps, moduloEncendido: async () => false })).ok).toBe(false);
    expect((await S.confirmarFotolibro("ws-1", TOKEN, "UN_PAGO", { ...deps, ctxDelDuenio: async () => null })).ok).toBe(false);
    expect(pedidos()).toHaveLength(0);
  });
});
