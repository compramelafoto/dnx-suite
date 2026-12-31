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

const P = await import("./pedidos");
const A = await import("./agregar-item");
const E = await import("./editar-item");

/**
 * Editar renglones de un pedido ya tomado. El caso de Daniel (18/12/2026): un señor deja 2 VHS a
 * digitalizar y un pendrive de 64 GB, paga la mitad de todo y después decide llevarse el de 128 GB.
 */

const AHORA = new Date("2026-12-18T15:00:00.000Z"); // 12:00 en Buenos Aires
const NIVELES = { orders: "MANAGE", projects: "MANAGE" };
const EQUIPO = { workspaceId: "ws-1", userId: 7, userLabel: "Sabi", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: NIVELES } as never };

const VHS = {
  id: "vhs", productId: null, nombre: "Digitalización VHS", descripcion: null, cantidad: 2, precioUnitario: 10000, descuento: null,
  modoPrecio: "LISTA", calculo: null, seccion: null, opcional: false,
};
const PEN64 = { ...VHS, id: "pen", productId: "pen-64", nombre: "Pendrive 64 GB", cantidad: 1, precioUnitario: 20000 };

const fila = (id: string) => B.datos.fotofficePedido.find((p) => p.id === id)!;
const cuotas = (id: string) =>
  B.datos.fotofficePedidoCuota.filter((c) => c.pedidoId === id).sort((a, b) => (a.position as number) - (b.position as number));
const stock = (id: string) => B.datos.product.find((x) => x.id === id)!.stockQty;
const saldo = (id: string) => {
  const cobrado = B.datos.fotofficeCobroImputacion.reduce((s, i) => s + Number(i.amountArs), 0);
  return Number(fila(id).totalArs) - cobrado;
};

/** Total $40.000 en dos cuotas de $20.000; la primera (la seña del 50 %) cobrada. */
async function pedidoConSena(): Promise<string> {
  const r = await P.crearPedidoManual(
    EQUIPO,
    { clientId: "cli-1", items: [VHS, PEN64], opcion: { tipo: "CUOTAS", cuotas: 2 }, paraRetirar: ["pen"] },
    { ahora: () => AHORA },
  );
  if (!r.ok) throw new Error(r.error);
  // La seña del Cobrador aparta el pendrive (como `apartarStock` con sus líneas).
  B.agregar("stockMovement", { id: "mov-1", workspaceId: "ws-1", productId: "pen-64", variantId: null, qty: -1, reason: "PEDIDO", sourceModule: "pedidos", sourceRef: r.pedidoId, note: "item:pen" });
  B.datos.product.find((x) => x.id === "pen-64")!.stockQty = 4;
  const [c1] = cuotas(r.pedidoId);
  B.agregar("fotofficeCobro", { id: "cob-1", workspaceId: "ws-1", pedidoId: r.pedidoId, amountArs: "20000.00", voidedAt: null });
  B.agregar("fotofficeCobroImputacion", { workspaceId: "ws-1", cobroId: "cob-1", cuotaId: c1!.id, amountArs: "20000.00" });
  return r.pedidoId;
}

let errores: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  B.vaciar();
  B.agregar("client", { id: "cli-1", workspaceId: "ws-1", kind: "PERSONA", firstName: "Señor", lastName: "Prueba", businessName: null });
  B.agregar("product", { id: "pen-64", workspaceId: "ws-1", name: "Pendrive 64 GB", kind: "PRODUCTO", tracksStock: true, stockQty: 5 });
  B.agregar("product", { id: "pen-128", workspaceId: "ws-1", name: "Pendrive 128 GB", kind: "PRODUCTO", tracksStock: true, stockQty: 3 });
  B.agregar("workspaceFeatureModule", { workspaceId: "ws-1", moduleKey: "projects", enabled: true });
  errores = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errores.mockRestore());

describe("cambiar por otro producto (el pendrive de 64 por uno de 128)", () => {
  it("cambia el renglón, recalcula el total y deja la seña cobrada: el saldo es el total nuevo menos lo cobrado", async () => {
    const id = await pedidoConSena();
    expect(stock("pen-64")).toBe(4);
    expect(saldo(id)).toBe(20000);

    const r = await A.agregarItemAlPedido(
      EQUIPO,
      { pedidoId: id, productId: "pen-128", nombre: "Pendrive 128 GB", cantidad: 1, precioUnitario: 32000, clave: "clave-cambio-0001", reemplaza: "pen" },
      AHORA,
    );
    expect(r).toMatchObject({ ok: true, repetido: false, saldoAgregadoArs: 12000 });

    const p = fila(id);
    expect((p.items as { id: string; nombre: string }[]).map((i) => i.nombre)).toEqual(["Digitalización VHS", "Pendrive 128 GB"]);
    expect(String(p.totalArs)).toBe("52000.00");
    expect((p.totals as { total: number }).total).toBe(52000);
    // La seña ($20.000) sigue en la primera cuota; la diferencia va a una cuota nueva de hoy.
    expect(cuotas(id).map((c) => String(c.amountArs))).toEqual(["20000.00", "20000.00", "12000.00"]);
    expect(saldo(id)).toBe(32000);
    // Vuelve el de 64 y se aparta el de 128.
    expect(stock("pen-64")).toBe(5);
    expect(stock("pen-128")).toBe(2);
    // El trabajo del pendrive viejo queda suelto (historial) y el nuevo ocupa el lugar 1.
    const conIndice = B.datos.fotofficeProyecto.filter((t) => t.pedidoItemIndex !== null).map((t) => t.pedidoItemIndex);
    expect(conIndice.filter((i) => i === 1)).toHaveLength(1);
  });

  it("si el nuevo es más barato, achica la cuota sin cobrar", async () => {
    const id = await pedidoConSena();
    const r = await A.agregarItemAlPedido(
      EQUIPO,
      { pedidoId: id, productId: "pen-128", nombre: "Pendrive 32 GB", cantidad: 1, precioUnitario: 15000, clave: "clave-cambio-0002", reemplaza: "pen" },
      AHORA,
    );
    expect(r).toMatchObject({ ok: true, saldoAgregadoArs: -5000 });
    expect(String(fila(id).totalArs)).toBe("35000.00");
    expect(cuotas(id).map((c) => String(c.amountArs))).toEqual(["20000.00", "15000.00"]);
    expect(saldo(id)).toBe(15000);
  });
});

describe("cambiarItemDelPedido", () => {
  it("sube la cantidad de VHS: el total sube y la diferencia queda a cobrar", async () => {
    const id = await pedidoConSena();
    const r = await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "vhs", cantidad: 3, precioUnitario: 10000 }, AHORA);
    expect(r).toEqual({ ok: true, totalArs: 50000, diferenciaArs: 10000, citasSueltas: 0 });
    expect((fila(id).items as { cantidad: number }[])[0]!.cantidad).toBe(3);
    expect((fila(id).totals as { renglones: Record<string, { neto: number }> }).renglones.vhs!.neto).toBe(30000);
    expect(saldo(id)).toBe(30000);
  });

  it("la cantidad de un producto con stock apartado aparta o devuelve la diferencia", async () => {
    const id = await pedidoConSena();
    await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "pen", cantidad: 3, precioUnitario: 20000 }, AHORA);
    expect(stock("pen-64")).toBe(2);
    await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "pen", cantidad: 2, precioUnitario: 20000 }, AHORA);
    expect(stock("pen-64")).toBe(3);
  });

  it("baja el precio: achica lo que falta cobrar, nunca lo cobrado", async () => {
    const id = await pedidoConSena();
    const r = await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "vhs", cantidad: 2, precioUnitario: 5000 }, AHORA);
    expect(r).toMatchObject({ ok: true, totalArs: 30000, diferenciaArs: -10000 });
    expect(cuotas(id).map((c) => String(c.amountArs))).toEqual(["20000.00", "10000.00"]);
    expect(saldo(id)).toBe(10000);
  });

  it("no deja que el total quede por debajo de lo cobrado", async () => {
    const id = await pedidoConSena();
    // Total = lo cobrado: se puede (saldo cero).
    expect((await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "vhs", cantidad: 1, precioUnitario: 0 }, AHORA)).ok).toBe(true);
    expect(saldo(id)).toBe(0);
    const r = await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "pen", cantidad: 1, precioUnitario: 5000 }, AHORA);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Ya se cobraron/);
    expect(String(fila(id).totalArs)).toBe("20000.00");
  });

  it("rechaza cantidades raras y los pedidos cancelados", async () => {
    const id = await pedidoConSena();
    expect((await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "vhs", cantidad: 0, precioUnitario: 1 }, AHORA)).ok).toBe(false);
    expect((await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "vhs", cantidad: 1.5, precioUnitario: 1 }, AHORA)).ok).toBe(false);
    fila(id).status = "CANCELADO";
    expect((await E.cambiarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "vhs", cantidad: 3, precioUnitario: 10000 }, AHORA)).ok).toBe(false);
  });
});

describe("quitarItemDelPedido", () => {
  it("quita el pendrive: devuelve su stock, baja el total y corre los trabajos de abajo", async () => {
    const id = await pedidoConSena();
    // Un tercer renglón, para ver que su trabajo sube un lugar.
    await A.agregarItemAlPedido(EQUIPO, { pedidoId: id, productId: null, nombre: "Caja de regalo", cantidad: 1, precioUnitario: 3000, clave: "clave-caja-00001" }, AHORA);
    const deLaCaja = B.datos.fotofficeProyecto.find((t) => t.pedidoItemIndex === 2)!;

    const r = await E.quitarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "pen" }, AHORA);
    expect(r).toMatchObject({ ok: true, totalArs: 23000, diferenciaArs: -20000 });
    expect((fila(id).items as { id: string }[]).map((i) => i.id)).toEqual(["vhs", "ag-clave-caja-00001"]);
    expect(stock("pen-64")).toBe(5);
    expect(deLaCaja.pedidoItemIndex).toBe(1);
    expect(saldo(id)).toBe(3000);
  });

  it("no quita el único renglón (para eso se cancela el pedido)", async () => {
    const r0 = await P.crearPedidoManual(EQUIPO, { clientId: "cli-1", items: [VHS], opcion: { tipo: "CONTADO" } }, { ahora: () => AHORA });
    if (!r0.ok) throw new Error(r0.error);
    const r = await E.quitarItemDelPedido(EQUIPO, { pedidoId: r0.pedidoId, itemId: "vhs" }, AHORA);
    expect(r.ok).toBe(false);
  });

  it("no quita un renglón con videos grabados", async () => {
    const id = await pedidoConSena();
    // En esta base el trabajo que abre el pedido es el del renglón «Para retirar» (el 1).
    const trabajo = B.datos.fotofficeProyecto.find((t) => t.pedidoItemIndex === 1)!;
    expect(trabajo).toBeTruthy();
    B.agregar("digitalizacionGrabacion", { id: "g1", workspaceId: "ws-1", proyectoId: trabajo.id, tipo: "VHS", estado: "COMPLETA" });
    const r = await E.quitarItemDelPedido(EQUIPO, { pedidoId: id, itemId: "pen" }, AHORA);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/videos/);
  });
});
