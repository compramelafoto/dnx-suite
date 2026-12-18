import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

const H = vi.hoisted(() => ({
  notificar: vi.fn(async (..._a: unknown[]) => ({ movido: true })),
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/circuitos/eventos", () => ({ notificarEvento: H.notificar }));
vi.mock("@/lib/presupuestos/sitio", () => ({
  sitioDelWorkspace: async (ws: string) => ({ workspaceId: ws, slug: "dnxestudio", customDomain: null, nombre: "DNX", logoUrl: null, whatsapp: null, email: null }),
}));

const CO = await import("./cobros");
const EN = await import("./enlace");
const RE = await import("./recibos");
const { MENSAJES_PEDIDO: M } = await import("./acceso");

// 12:00 en Buenos Aires: hoy es 2026-10-07.
const AHORA = new Date("2026-10-07T15:00:00.000Z");
const CLAVE = "clave-de-prueba";
const deps = { ahora: () => AHORA, clave: CLAVE };
const depsEnlace = { clave: CLAVE, appOrigin: "https://app.test" };

const DUENO = { workspaceId: "ws-1", userId: 1, userLabel: "Dueño", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: { orders: "MANAGE" } } as never };
const LECTOR = { workspaceId: "ws-1", userId: 3, userLabel: "Leo", role: "STAFF", acceso: { role: "STAFF", levels: { orders: "VIEW" } } as never };
const OTRO = { workspaceId: "ws-2", userId: 9, userLabel: "Otro", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: { orders: "MANAGE" } } as never };

/** Un pedido con sus cuotas (importes en pesos, vencimientos "aaaa-mm-dd"). */
function pedido(id: string, cuotas: [string, number][], datos: Record<string, unknown> = {}) {
  const total = cuotas.reduce((s, [, i]) => s + i, 0);
  B.agregar("fotofficePedido", {
    id, workspaceId: "ws-1", number: `2026-000${B.datos.fotofficePedido.length + 1}`, clientId: "cli-1", status: "CONFIRMADO",
    items: [], totals: {}, totalArs: total.toFixed(2), incomeCategoryId: "rubro-bodas", consultaLeadId: "lead-1", ...datos,
  });
  cuotas.forEach(([dueDate, importe], i) =>
    B.agregar("fotofficePedidoCuota", {
      id: `${id}-c${i + 1}`, workspaceId: "ws-1", pedidoId: id, position: i + 1,
      dueDate: new Date(`${dueDate}T00:00:00.000Z`), amountArs: importe.toFixed(2),
    }),
  );
}

let n = 0;
const clave = () => `clave-form-${++n}`;
function cobrar(pedidoId: string, importe: number, extra: Record<string, unknown> = {}, ctx = DUENO) {
  return CO.registrarCobro(ctx, { pedidoId, importe, fecha: "2026-10-07", medio: "EFECTIVO", idempotencyKey: clave(), ...extra }, deps);
}
async function cobrado(pedidoId: string, importe: number, extra: Record<string, unknown> = {}) {
  const r = await cobrar(pedidoId, importe, extra);
  if (!r.ok) throw new Error(r.error);
  return r;
}

const imputacionesDe = (cobroId: string) =>
  B.datos.fotofficeCobroImputacion.filter((i) => i.cobroId === cobroId).map((i) => [i.cuotaId, i.amountArs]);
const movimientos = () => B.datos.cashMovement;

let errores: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  B.vaciar();
  H.notificar.mockClear();
  B.agregar("client", { id: "cli-1", workspaceId: "ws-1", kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null });
  B.agregar("cashCategory", { id: "rubro-bodas", workspaceId: "ws-1", name: "Bodas", kind: "INGRESO" });
  B.agregar("cashAccount", { id: "caja-diaria", workspaceId: "ws-1", name: "Caja diaria", kind: "EFECTIVO", isDefault: true, order: 0 });
  B.agregar("cashAccount", { id: "caja-fuerte", workspaceId: "ws-1", name: "Caja fuerte", kind: "EFECTIVO", isVault: true, order: 10 });
  B.agregar("cashAccount", { id: "mp", workspaceId: "ws-1", name: "Mercado Pago", kind: "DIGITAL", order: 20 });
  B.agregar("cashShift", { id: "turno-1", workspaceId: "ws-1", accountId: "caja-diaria", status: "ABIERTO" });
  B.agregar("workspaceFeatureModule", { workspaceId: "ws-1", moduleKey: "cash", enabled: true });
  pedido("ped-1", [["2026-10-07", 40000], ["2026-11-07", 40000], ["2026-12-07", 40000]]);
  errores = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(JSON.stringify(errores.mock.calls)).not.toMatch(/Laura|Pérez/);
  errores.mockRestore();
});

describe("registrar un cobro", () => {
  it("el año del recibo sale del día del pago, no del día en que se registra", async () => {
    // Se registra el 2 de enero de 2027 un pago del 30 de diciembre de 2026.
    const enero = { ahora: () => new Date("2027-01-02T15:00:00.000Z"), clave: CLAVE };
    const r = await CO.registrarCobro(DUENO, { pedidoId: "ped-1", importe: 40000, fecha: "2026-12-30", medio: "EFECTIVO", idempotencyKey: clave() }, enero);
    if (!r.ok) throw new Error(r.error);
    expect(r.reciboNumero).toBe("2026-0001");
    expect(B.datos.fotofficeRecordNumber.find((x) => x.entityId === r.cobroId)).toMatchObject({ year: 2026 });
  });

  it("imputa, numera el recibo, crea su token, deposita en Caja y pasa el pedido a EN_CURSO", async () => {
    const r = await cobrado("ped-1", 40000);
    expect(r).toMatchObject({ reciboNumero: "2026-0001", creado: true, primero: true, pedidoId: "ped-1" });
    const c = B.datos.fotofficeCobro.find((x) => x.id === r.cobroId)!;
    expect(c).toMatchObject({ workspaceId: "ws-1", clientId: "cli-1", method: "EFECTIVO", amountArs: "40000.00", receiptNumber: "2026-0001", paidAt: AHORA });
    expect(c.receiptTokenHash).toBe(EN.hashDeToken(EN.tokenDelRecibo(r.cobroId, CLAVE)));
    expect(imputacionesDe(r.cobroId)).toEqual([["ped-1-c1", "40000.00"]]);
    // Número de la secuencia RECIBO, registrado en el cobro.
    expect(B.datos.fotofficeRecordNumber.find((x) => x.entityId === r.cobroId)).toMatchObject({ sequenceKey: "RECIBO", entityType: "COBRO" });
    // Caja: INGRESO del módulo "pedidos", con rubro, contacto, medio y el turno abierto de la caja diaria.
    expect(movimientos()).toHaveLength(1);
    expect(movimientos()[0]).toMatchObject({
      id: c.cashMovementId, kind: "INGRESO", amountArs: "40000.00", sourceModule: "pedidos", sourceRef: r.cobroId,
      accountId: "caja-diaria", shiftId: "turno-1", categoryId: "rubro-bodas", clientId: "cli-1", paymentMethod: "EFECTIVO",
      description: "Cobro pedido N° 2026-0001 · recibo 2026-0001", occurredAt: AHORA,
    });
    expect(B.datos.fotofficePedido[0]!.status).toBe("EN_CURSO");
  });

  it("los medios digitales van a la cuenta digital; un día anterior se guarda a las 12 de Argentina", async () => {
    const r = await cobrado("ped-1", 1000, { medio: "TRANSFERENCIA", fecha: "2026-10-01" });
    const m = movimientos()[0]!;
    expect(m).toMatchObject({ accountId: "mp", shiftId: null, paymentMethod: "TRANSFERENCIA" });
    expect((m.occurredAt as Date).toISOString()).toBe("2026-10-01T15:00:00.000Z");
    expect(B.datos.fotofficeCobro.find((x) => x.id === r.cobroId)!.paidAt).toEqual(new Date("2026-10-01T15:00:00.000Z"));
  });

  it("Caja idempotente: la misma clave devuelve el mismo cobro sin depositar otra vez", async () => {
    const datos = { pedidoId: "ped-1", importe: 40000, fecha: "2026-10-07", medio: "EFECTIVO", idempotencyKey: "doble-clic-1" };
    const a = await CO.registrarCobro(DUENO, datos, deps);
    const b = await CO.registrarCobro(DUENO, datos, deps);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b).toMatchObject({ cobroId: a.cobroId, reciboNumero: a.reciboNumero, creado: false });
    expect(a.importe).toBe(40000);
    // Reintento con la misma clave y otro importe escrito: devuelve el importe guardado, no el nuevo.
    const c = await CO.registrarCobro(DUENO, { ...datos, importe: 35000 }, deps);
    expect(c).toMatchObject({ cobroId: a.cobroId, creado: false, importe: 40000 });
    expect(B.datos.fotofficeCobro).toHaveLength(1);
    expect(movimientos()).toHaveLength(1);
    // La misma clave en otro pedido no sirve.
    pedido("ped-2", [["2026-10-07", 100]]);
    expect(await CO.registrarCobro(DUENO, { ...datos, pedidoId: "ped-2" }, deps)).toEqual({ ok: false, error: CO.MENSAJES_COBRO.claveDeOtro });
  });

  it("parcial: la cuota queda con saldo y el siguiente cobro sigue de la más vieja a la más nueva", async () => {
    const a = await cobrado("ped-1", 25000);
    expect(imputacionesDe(a.cobroId)).toEqual([["ped-1-c1", "25000.00"]]);
    const b = await cobrado("ped-1", 30000);
    expect(imputacionesDe(b.cobroId)).toEqual([["ped-1-c1", "15000.00"], ["ped-1-c2", "15000.00"]]);
    expect(b.reciboNumero).toBe("2026-0002");
    expect(b.primero).toBe(false);
  });

  it("varias cuotas a mano: valida contra el saldo de cada una y la suma", async () => {
    const r = await cobrado("ped-1", 50000, { imputaciones: [{ cuotaId: "ped-1-c3", amountArs: 40000 }, { cuotaId: "ped-1-c2", amountArs: 10000 }] });
    expect(imputacionesDe(r.cobroId)).toEqual([["ped-1-c3", "40000.00"], ["ped-1-c2", "10000.00"]]);
    expect(await cobrar("ped-1", 1, { imputaciones: [{ cuotaId: "ped-1-c3", amountArs: 1 }] })).toEqual({
      ok: false, error: "Lo imputado a la cuota 3 supera su saldo.",
    });
    expect(await cobrar("ped-1", 10, { imputaciones: [{ cuotaId: "ped-1-c1", amountArs: 5 }] })).toEqual({
      ok: false, error: "Lo imputado a las cuotas tiene que sumar el importe del cobro.",
    });
    pedido("ped-2", [["2026-10-07", 100]]);
    expect(await cobrar("ped-1", 100, { imputaciones: [{ cuotaId: "ped-2-c1", amountArs: 100 }] })).toEqual({
      ok: false, error: "Una de las cuotas no es de este pedido.",
    });
  });

  it("saldo excedido: se rechaza sin escribir nada (ni número, ni Caja)", async () => {
    await cobrado("ped-1", 100000);
    expect(await cobrar("ped-1", 20000.01)).toEqual({ ok: false, error: "El importe supera el saldo del pedido." });
    expect(B.datos.fotofficeCobro).toHaveLength(1);
    expect(movimientos()).toHaveLength(1);
    expect(B.datos.fotofficeRecordNumber.filter((x) => x.sequenceKey === "RECIBO")).toHaveLength(1);
    expect((await cobrado("ped-1", 20000)).reciboNumero).toBe("2026-0002");
  });

  it("tampoco cobra más que total − cobrado aunque el plan quedó descuadrado (el total bajó)", async () => {
    await cobrado("ped-1", 30000);
    B.datos.fotofficePedido[0]!.totalArs = "80000.00"; // las cuotas siguen sumando 120.000
    expect(await cobrar("ped-1", 50000.01)).toEqual({ ok: false, error: "El importe supera el saldo del pedido." });
    expect(B.datos.fotofficeCobro).toHaveLength(1);
    expect(movimientos()).toHaveLength(1);
    expect((await cobrado("ped-1", 50000)).creado).toBe(true);
  });

  it("valida los datos y el permiso", async () => {
    expect(await cobrar("ped-1", 0)).toEqual({ ok: false, error: CO.MENSAJES_COBRO.importe });
    expect(await cobrar("ped-1", 10.001)).toEqual({ ok: false, error: CO.MENSAJES_COBRO.importe });
    expect(await cobrar("ped-1", 10, { fecha: "2026-10-08" })).toEqual({ ok: false, error: CO.MENSAJES_COBRO.fechaFutura });
    expect(await cobrar("ped-1", 10, { fecha: "2026-02-30" })).toEqual({ ok: false, error: CO.MENSAJES_COBRO.fecha });
    expect(await cobrar("ped-1", 10, { medio: "CHEQUE" })).toEqual({ ok: false, error: CO.MENSAJES_COBRO.medio });
    expect(await cobrar("ped-1", 10, { idempotencyKey: "x" })).toEqual({ ok: false, error: CO.MENSAJES_COBRO.clave });
    expect(await cobrar("ped-1", 10, { adjuntoId: "no-existe" })).toEqual({ ok: false, error: CO.MENSAJES_COBRO.adjunto });
    expect(await cobrar("ped-1", 10, {}, LECTOR)).toEqual({ ok: false, error: M.sinPermiso });
    // Otro workspace (con su Caja encendida) no ve el pedido.
    B.agregar("workspaceFeatureModule", { workspaceId: "ws-2", moduleKey: "cash", enabled: true });
    expect(await cobrar("ped-1", 10, {}, OTRO)).toEqual({ ok: false, error: M.noExiste });
    expect(B.datos.fotofficeCobro).toHaveLength(0);
  });

  it("el comprobante: adjunto LISTO de la ficha del contacto del pedido; nunca de otro contacto, de un socio ni sin confirmar", async () => {
    B.agregar("fotofficeAttachment", { id: "adj-ok", workspaceId: "ws-1", clientId: "cli-1", status: "LISTO", fileName: "t.pdf" });
    B.agregar("fotofficeAttachment", { id: "adj-otro", workspaceId: "ws-1", clientId: "cli-2", status: "LISTO", fileName: "o.pdf" });
    B.agregar("fotofficeAttachment", { id: "adj-socio", workspaceId: "ws-1", memberId: "soc-1", status: "LISTO", fileName: "s.pdf" });
    B.agregar("fotofficeAttachment", { id: "adj-pend", workspaceId: "ws-1", clientId: "cli-1", status: "PENDIENTE", fileName: "p.pdf" });
    B.agregar("fotofficeAttachment", { id: "adj-borr", workspaceId: "ws-1", clientId: "cli-1", status: "LISTO", deletedAt: new Date(), fileName: "b.pdf" });
    B.agregar("fotofficeAttachment", { id: "adj-ajeno", workspaceId: "ws-2", clientId: "cli-1", status: "LISTO", fileName: "a.pdf" });
    for (const id of ["adj-otro", "adj-socio", "adj-pend", "adj-borr", "adj-ajeno"]) {
      expect(await cobrar("ped-1", 10, { adjuntoId: id }), id).toEqual({ ok: false, error: CO.MENSAJES_COBRO.adjunto });
    }
    expect(B.datos.fotofficeCobro).toHaveLength(0);
    expect(movimientos()).toHaveLength(0);
    const r = await cobrado("ped-1", 10, { adjuntoId: "adj-ok" });
    expect(B.datos.fotofficeCobro.find((x) => x.id === r.cobroId)!.attachmentId).toBe("adj-ok");
  });

  it("el pedido cancelado rechaza cobros", async () => {
    B.datos.fotofficePedido[0]!.status = "CANCELADO";
    expect(await cobrar("ped-1", 100)).toEqual({ ok: false, error: CO.MENSAJES_COBRO.cancelado });
    expect(B.datos.fotofficeCobro).toHaveLength(0);
  });

  it("todo cobro entra en Caja: sin Caja encendida o sin cuenta, no hay cobro", async () => {
    B.datos.workspaceFeatureModule[0]!.enabled = false;
    expect(await cobrar("ped-1", 100)).toEqual({ ok: false, error: CO.MENSAJES_COBRO.sinCaja });
    B.datos.workspaceFeatureModule[0]!.enabled = true;
    for (const a of B.datos.cashAccount) if (!a.isVault) a.isActive = false;
    expect(await cobrar("ped-1", 100)).toEqual({ ok: false, error: CO.MENSAJES_COBRO.sinCuenta });
    expect(B.datos.fotofficeCobro).toHaveLength(0);
    expect(movimientos()).toHaveLength(0);
  });

  it("SENA_COBRADA sólo con el primer cobro vigente, con la consulta del pedido", async () => {
    const a = await cobrado("ped-1", 1000);
    await cobrado("ped-1", 1000);
    expect(H.notificar).toHaveBeenCalledTimes(1);
    expect(H.notificar).toHaveBeenCalledWith("ws-1", { tipo: "CAPTACION", id: "lead-1" }, "SENA_COBRADA", a.cobroId);
    // Sin consulta: no hay a quién avisar, pero igual pasa a EN_CURSO.
    pedido("ped-2", [["2026-10-07", 100]], { consultaLeadId: null });
    expect((await cobrado("ped-2", 100)).primero).toBe(true);
    expect(H.notificar).toHaveBeenCalledTimes(1);
    expect(B.datos.fotofficePedido.find((p) => p.id === "ped-2")!.status).toBe("EN_CURSO");
  });

  it("SENA_COBRADA también avisa a cada proyecto del pedido, sólo con el primer cobro y sin tocar los de otros pedidos", async () => {
    for (const [id, pedidoId, ws] of [["p1", "ped-1", "ws-1"], ["p2", "ped-1", "ws-1"], ["p3", "ped-2", "ws-1"], ["p4", "ped-1", "ws-2"]] as const) {
      B.agregar("fotofficeProyecto", { id, workspaceId: ws, number: id, name: id, clientId: "cli-1", pedidoId, circuitId: "c", baseDate: new Date("2026-10-07") });
    }
    pedido("ped-2", [["2026-10-07", 100]], { consultaLeadId: null });
    const a = await cobrado("ped-1", 1000);
    await cobrado("ped-1", 1000);
    expect(H.notificar.mock.calls.map((c) => [c[1], c[2], c[3]])).toEqual([
      [{ tipo: "CAPTACION", id: "lead-1" }, "SENA_COBRADA", a.cobroId],
      [{ tipo: "PROYECTO", id: "p1" }, "SENA_COBRADA", a.cobroId],
      [{ tipo: "PROYECTO", id: "p2" }, "SENA_COBRADA", a.cobroId],
    ]);
    // Sin consulta, igual avisa al proyecto.
    const b = await cobrado("ped-2", 100);
    expect(H.notificar).toHaveBeenLastCalledWith("ws-1", { tipo: "PROYECTO", id: "p3" }, "SENA_COBRADA", b.cobroId);
  });

  it("una falla del motor al avisar a un proyecto no frena el cobro ni a los demás", async () => {
    for (const id of ["p1", "p2"]) {
      B.agregar("fotofficeProyecto", { id, workspaceId: "ws-1", number: id, name: id, clientId: "cli-1", pedidoId: "ped-1", circuitId: "c", baseDate: new Date("2026-10-07") });
    }
    H.notificar.mockResolvedValueOnce({ movido: false }).mockRejectedValueOnce(new Error("motor"));
    const r = await cobrar("ped-1", 1000);
    expect(r.ok).toBe(true);
    expect(H.notificar).toHaveBeenCalledTimes(3);
  });

  it("una falla del motor no frena el cobro", async () => {
    H.notificar.mockRejectedValueOnce(new Error("motor"));
    expect((await cobrar("ped-1", 100)).ok).toBe(true);
    expect(B.datos.fotofficeCobro).toHaveLength(1);
  });
});

describe("anular un cobro", () => {
  it("contramovimiento en Caja, marca el cobro y libera las imputaciones; dos veces no hace nada", async () => {
    const a = await cobrado("ped-1", 40000);
    expect(await CO.anularCobro(DUENO, a.cobroId, "  ")).toEqual({ ok: false, error: CO.MENSAJES_COBRO.motivo });
    expect(await CO.anularCobro(DUENO, a.cobroId, "Se cargó dos veces", deps)).toEqual({ ok: true, yaAnulado: false, pedidoId: "ped-1" });
    const c = B.datos.fotofficeCobro[0]!;
    expect(c).toMatchObject({ voidedAt: AHORA, voidReason: "Se cargó dos veces" });
    expect(movimientos()).toHaveLength(2);
    const contra = movimientos()[1]!;
    expect(contra).toMatchObject({
      id: c.voidCashMovementId, kind: "EGRESO", amountArs: "40000.00", accountId: "caja-diaria", shiftId: "turno-1",
      reversesMovementId: c.cashMovementId, reverseReason: "Se cargó dos veces", sourceModule: "manual", sourceRef: null,
    });
    expect(await CO.anularCobro(DUENO, a.cobroId, "Otra vez", deps)).toEqual({ ok: true, yaAnulado: true, pedidoId: "ped-1" });
    expect(movimientos()).toHaveLength(2);
    // La cuota 1 volvió a tener saldo: el próximo cobro la imputa de nuevo, y vuelve a ser el primero vigente.
    const b = await cobrado("ped-1", 40000);
    expect(imputacionesDe(b.cobroId)).toEqual([["ped-1-c1", "40000.00"]]);
    expect(b.primero).toBe(true);
  });

  it("si ya se anuló el movimiento a mano desde Caja, usa esa anulación", async () => {
    const a = await cobrado("ped-1", 100);
    const mov = movimientos()[0]!;
    const manual = B.agregar("cashMovement", {
      workspaceId: "ws-1", accountId: "caja-diaria", kind: "EGRESO", amountArs: "100.00", occurredAt: AHORA, description: "x",
      reversesMovementId: mov.id, reverseReason: "a mano",
    });
    expect((await CO.anularCobro(DUENO, a.cobroId, "Duplicado", deps)).ok).toBe(true);
    expect(movimientos()).toHaveLength(2);
    expect(B.datos.fotofficeCobro[0]!.voidCashMovementId).toBe(manual.id);
  });

  it("sólo del workspace y con permiso", async () => {
    const a = await cobrado("ped-1", 100);
    expect(await CO.anularCobro(OTRO, a.cobroId, "x")).toEqual({ ok: false, error: CO.MENSAJES_COBRO.noExiste });
    expect(await CO.anularCobro(LECTOR, a.cobroId, "x")).toEqual({ ok: false, error: M.sinPermiso });
    expect(B.datos.fotofficeCobro[0]!.voidedAt).toBeNull();
  });
});

describe("enlaces del pedido y del recibo", () => {
  it("el recibo se abre con su token; el token del recibo no abre el pedido ni el del pedido el recibo", async () => {
    const a = await cobrado("ped-1", 100);
    const tokenRecibo = EN.tokenDelRecibo(a.cobroId, CLAVE);
    expect(await EN.resolverTokenRecibo("ws-1", tokenRecibo)).toEqual({ workspaceId: "ws-1", cobroId: a.cobroId, pedidoId: "ped-1" });
    expect(await EN.resolverTokenRecibo("ws-2", tokenRecibo)).toBeNull();

    const e = await EN.enlaceDelPedido(DUENO, "ped-1", {}, depsEnlace);
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const tokenPedido = EN.tokenDelPedido("ped-1", CLAVE, 0);
    expect(e.url).toBe(`https://app.test/w/dnxestudio/pedido/${tokenPedido}`);
    expect(await EN.resolverTokenPedido("ws-1", tokenPedido)).toEqual({ workspaceId: "ws-1", pedidoId: "ped-1" });
    expect(await EN.resolverTokenPedido("ws-1", tokenRecibo)).toBeNull();
    expect(await EN.resolverTokenRecibo("ws-1", tokenPedido)).toBeNull();
    expect(await EN.resolverTokenPedido("ws-2", tokenPedido)).toBeNull();
    expect(await EN.resolverTokenPedido("ws-1", "corto")).toBeNull();
  });

  it("el enlace del pedido se rearma igual y al renovarlo el viejo deja de abrir", async () => {
    const a = await EN.enlaceDelPedido(DUENO, "ped-1", {}, depsEnlace);
    const b = await EN.enlaceDelPedido(DUENO, "ped-1", {}, depsEnlace);
    expect(a).toEqual(b);
    const c = await EN.enlaceDelPedido(DUENO, "ped-1", { rotar: true }, depsEnlace);
    expect(c.ok && a.ok && c.url !== a.url).toBe(true);
    expect(await EN.resolverTokenPedido("ws-1", EN.tokenDelPedido("ped-1", CLAVE, 0))).toBeNull();
    expect(await EN.resolverTokenPedido("ws-1", EN.tokenDelPedido("ped-1", CLAVE, 1))).not.toBeNull();
    expect(await EN.enlaceDelPedido(LECTOR, "ped-1", {}, depsEnlace)).toEqual({ ok: false, error: M.sinPermiso });
    expect(await EN.enlaceDelPedido(DUENO, "ped-1", {}, { ...depsEnlace, clave: null })).toEqual({ ok: false, error: EN.MENSAJES_ENLACE.sinClave });
  });

  it("enlace del recibo y lista de recibos", async () => {
    const a = await cobrado("ped-1", 100);
    const r = await EN.enlaceDelRecibo(DUENO, a.cobroId, depsEnlace);
    expect(r).toEqual({ ok: true, url: `https://app.test/w/dnxestudio/recibo/${EN.tokenDelRecibo(a.cobroId, CLAVE)}` });
    expect(await EN.enlaceDelRecibo(OTRO, a.cobroId, depsEnlace)).toEqual({ ok: false, error: "No encontramos ese cobro." });
    // Sólo lee: alcanza con Ver. El del pedido (crea o renueva) sigue pidiendo Gestionar.
    expect((await EN.enlaceDelRecibo(LECTOR, a.cobroId, depsEnlace)).ok).toBe(true);
    expect(await EN.enlaceDelPedido(LECTOR, "ped-1", {}, depsEnlace)).toEqual({ ok: false, error: M.sinPermiso });
  });
});

describe("recibo", () => {
  it("numerado, con el importe en letras, el medio, las cuotas imputadas y la leyenda; anulado se marca", async () => {
    const a = await cobrado("ped-1", 50000.5);
    const r = await RE.leerRecibo("ws-1", a.cobroId);
    expect(r).toMatchObject({
      numero: "2026-0001", fecha: "2026-10-07", cliente: "Laura Pérez", pedidoNumero: "2026-0001", concepto: "Pedido N° 2026-0001",
      importe: 50000.5, importeEnLetras: "cincuenta mil pesos con 50/100", medioEtiqueta: "Efectivo", anulado: false,
      leyenda: "Documento no válido como factura",
      cuotas: [{ position: 1, dueDate: "2026-10-07", amountArs: 40000 }, { position: 2, dueDate: "2026-11-07", amountArs: 10000.5 }],
    });
    expect(r).not.toHaveProperty("voidReason");
    await CO.anularCobro(DUENO, a.cobroId, "Error", deps);
    expect((await RE.leerRecibo("ws-1", a.cobroId))!.anulado).toBe(true);
    expect(await RE.leerRecibo("ws-2", a.cobroId)).toBeNull();
  });
});

describe("transferencias esperadas (etapa B)", () => {
  it("un cobro que deja la cuota paga cierra su espera (CONCILIADA, con el cobro); una parcial sigue abierta", async () => {
    B.agregar("fotofficeEsperaPago", { id: "e1", workspaceId: "ws-1", pedidoId: "ped-1", cuotaId: "ped-1-c1", importeEsperadoArs: "40000.00" });
    B.agregar("fotofficeEsperaPago", { id: "e2", workspaceId: "ws-1", pedidoId: "ped-1", cuotaId: "ped-1-c2", importeEsperadoArs: "40000.00" });
    const r = await cobrado("ped-1", 50000, { medio: "TRANSFERENCIA" });
    expect(B.datos.fotofficeEsperaPago.find((e) => e.id === "e1")).toMatchObject({ estado: "CONCILIADA", cobroId: r.cobroId, conciliadaEn: AHORA });
    expect(B.datos.fotofficeEsperaPago.find((e) => e.id === "e2")).toMatchObject({ estado: "ESPERANDO", cobroId: null });
  });

  it("si la tabla de esperas no está en la base, el cobro igual queda hecho", async () => {
    const original = B.tablas.fotofficeEsperaPago.findMany;
    B.tablas.fotofficeEsperaPago.findMany = async () => {
      throw Object.assign(new Error("no existe"), { code: "P2021" });
    };
    try {
      expect((await cobrar("ped-1", 40000)).ok).toBe(true);
    } finally {
      B.tablas.fotofficeEsperaPago.findMany = original;
    }
  });
});

describe("efectos del pago en otros módulos", () => {
  it("la cuota paga de un cargo de Digitalización lo aplica después del cobro", async () => {
    B.agregar("digitalizacionEntrega", { id: "ent-1", workspaceId: "ws-1", pedidoId: "ped-1", videosVencenAt: null, videosBorradosAt: null, envioDireccion: null });
    B.agregar("digitalizacionGrabacion", { id: "gra-1", workspaceId: "ws-1", proyectoId: null, titulo: "Boda", tipo: "VHS", cassetteNumero: 1, descargasExtra: 0 });
    B.agregar("digitalizacionCargo", {
      id: "car-1", workspaceId: "ws-1", entregaId: "ent-1", pedidoId: "ped-1", cuotaId: "ped-1-c1", tipo: "DESCARGA_EXTRA", grabacionId: "gra-1",
      montoArs: "40000.00", estado: "PENDIENTE", createdAt: AHORA,
    });
    await cobrado("ped-1", 20000);
    expect(B.datos.digitalizacionCargo[0]!.estado).toBe("PENDIENTE");
    await cobrado("ped-1", 20000);
    expect(B.datos.digitalizacionCargo[0]!.estado).toBe("APLICADO");
    expect(B.datos.digitalizacionGrabacion[0]!.descargasExtra).toBe(1);
  });
});

describe("comisión de plataforma de digitalización (F1)", () => {
  it("un cobro manual de un pedido de digitalización devenga el 5 %; anularlo la revierte", async () => {
    B.agregar("workspaceModuleFee", { workspaceId: "ws-1", moduleKey: "digitalizacion", feeBps: 500 });
    B.agregar("digitalizacionEntrega", { id: "ent-1", workspaceId: "ws-1", pedidoId: "ped-1" });
    // Antes del corte (23/10, 00:00 de Argentina) no devenga.
    await cobrado("ped-1", 1000);
    expect(B.datos.workspaceFeeLedgerEntry).toHaveLength(0);
    const despues = { ahora: () => new Date("2026-10-25T15:00:00.000Z"), clave: CLAVE };
    const a = await CO.registrarCobro(DUENO, { pedidoId: "ped-1", importe: 20000, fecha: "2026-10-24", medio: "EFECTIVO", idempotencyKey: clave() }, despues);
    if (!a.ok) throw new Error(a.error);
    expect(B.datos.workspaceFeeLedgerEntry.map((x) => [x.kind, x.amountArs, x.note])).toEqual([
      ["DEVENGADO", "1000.00", `Comisión 5 % · pedido 2026-0001 · recibo ${a.reciboNumero} · 1.000 pesos`],
    ]);
    expect(await CO.anularCobro(DUENO, a.cobroId, "Se cargó dos veces", despues)).toMatchObject({ ok: true, yaAnulado: false });
    expect(B.datos.workspaceFeeLedgerEntry.map((x) => [x.kind, x.amountArs])).toEqual([["DEVENGADO", "1000.00"], ["REVERSADO", "-1000.00"]]);
    // Anular de nuevo no revierte dos veces.
    await CO.anularCobro(DUENO, a.cobroId, "Otra vez", despues);
    expect(B.datos.workspaceFeeLedgerEntry).toHaveLength(2);
  });

  it("un pedido que no es de digitalización, o con 0 bps, no devenga", async () => {
    await cobrado("ped-1", 20000);
    B.agregar("workspaceModuleFee", { workspaceId: "ws-1", moduleKey: "digitalizacion", feeBps: 0 });
    B.agregar("digitalizacionEntrega", { id: "ent-1", workspaceId: "ws-1", pedidoId: "ped-1" });
    await cobrado("ped-1", 20000);
    expect(B.datos.workspaceFeeLedgerEntry).toHaveLength(0);
  });
});

describe("cuotas de cargos extra en el reparto automático", () => {
  it("regresión: con la cuota 3 impaga y un cargo de hoy, el cobro automático va a la cuota 3", async () => {
    const { agregarCargoAlPedido } = await import("./cargos");
    await cobrado("ped-1", 80000);
    const c = await agregarCargoAlPedido({ workspaceId: "ws-1", pedidoId: "ped-1", concepto: "Extensión", montoArs: 15000, origen: "prueba", ahora: AHORA });
    if (!c.ok) throw new Error(c.error);
    const r = await cobrado("ped-1", 40000);
    expect(imputacionesDe(r.cobroId)).toEqual([["ped-1-c3", "40000.00"]]);
    const r2 = await cobrado("ped-1", 15000);
    expect(imputacionesDe(r2.cobroId)).toEqual([[c.cuotaId, "15000.00"]]);
  });
});

describe("efectivo cobrado en un punto de recepción (pago automático a quien lo atiende)", () => {
  const EVE = 1123;
  function punto(datos: { reparto?: boolean; cuenta?: boolean } = {}) {
    pedido("ped-lav", [["2026-10-07", 59000]], { puntoRecepcionId: "punto-lavalle" });
    if (datos.reparto !== false) B.agregar("fotofficeRepartoPunto", { id: "rep-1", workspaceId: "ws-1", puntoId: "punto-lavalle", userId: EVE, porcentaje: "50", activa: true });
    if (datos.cuenta !== false) B.agregar("fotofficeCuenta", { id: "cta-eve", workspaceId: "ws-1", userId: EVE, abiertaDesde: new Date("2026-10-01T03:00:00Z"), activa: true });
  }
  const pagosDeEve = () => B.datos.fotofficeCuentaMovimiento.filter((m) => m.userId === EVE && m.tipo === "PAGO");

  it("anota un pago por todo lo cobrado (también el pendrive) y su egreso «Sueldos» en la misma caja", async () => {
    punto();
    const r = await cobrado("ped-lav", 59000);
    const [pago] = pagosDeEve();
    expect(pagosDeEve()).toHaveLength(1);
    expect(pago).toMatchObject({ aPagarMinor: -5900000, deudaMinor: 0, origenRef: `efectivo:${r.cobroId}`, createdByUserId: 1 });
    const egreso = movimientos().find((m) => m.id === pago!.cashMovementId)!;
    expect(egreso).toMatchObject({ kind: "EGRESO", amountArs: "59000.00", accountId: "caja-diaria", sourceModule: "equipo-cuenta", sourceRef: pago!.id });
    expect(B.datos.cashCategory.find((c) => c.id === egreso.categoryId)).toMatchObject({ name: "Sueldos", kind: "EGRESO" });
    // La caja queda en cero: entró y salió lo mismo.
    const ingreso = movimientos().find((m) => m.kind === "INGRESO")!;
    expect(ingreso.accountId).toBe(egreso.accountId);
  });

  it("por Mercado Pago o transferencia no anota nada: ese dinero entra al estudio", async () => {
    punto();
    await cobrado("ped-lav", 20000, { medio: "TRANSFERENCIA" });
    await cobrado("ped-lav", 10000, { medio: "MERCADO_PAGO" });
    expect(pagosDeEve()).toHaveLength(0);
  });

  it("sin reparto activo, sin cuenta o en un pedido que no es del punto, no anota nada", async () => {
    punto({ cuenta: false });
    await cobrado("ped-lav", 1000);
    await cobrado("ped-1", 1000);
    expect(pagosDeEve()).toHaveLength(0);
    expect(movimientos().filter((m) => m.kind === "EGRESO")).toHaveLength(0);
  });

  it("anular el cobro anula el pago: contramovimiento del egreso y corrección en la cuenta, una sola vez", async () => {
    punto();
    const r = await cobrado("ped-lav", 24000);
    const [pago] = pagosDeEve();
    expect((await CO.anularCobro(DUENO, r.cobroId, "Se cargó mal", deps)).ok).toBe(true);
    const reverso = movimientos().find((m) => m.reversesMovementId === pago!.cashMovementId);
    expect(reverso).toMatchObject({ kind: "INGRESO", amountArs: "24000.00", accountId: "caja-diaria" });
    const correcciones = B.datos.fotofficeCuentaMovimiento.filter((m) => m.anulaId === pago!.id);
    expect(correcciones).toHaveLength(1);
    expect(correcciones[0]).toMatchObject({ tipo: "CORRECCION", aPagarMinor: 2400000, deudaMinor: 0 });
    await CO.anularCobro(DUENO, r.cobroId, "Otra vez", deps);
    expect(B.datos.fotofficeCuentaMovimiento.filter((m) => m.anulaId === pago!.id)).toHaveLength(1);
  });
});
