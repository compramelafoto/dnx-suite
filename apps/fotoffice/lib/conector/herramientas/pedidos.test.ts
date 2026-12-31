import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Las herramientas de pedidos contra los servicios de verdad y la base en memoria: sólo se simula lo que sale a la calle. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({
  correo: vi.fn(async (_m: { to: string; subject: string; text: string }): Promise<unknown> => ({ status: "SENT", providerId: "re_1" })),
  recibo: vi.fn(async (..._a: unknown[]) => "ENVIADO"),
  aviso: vi.fn(async (..._a: unknown[]) => undefined),
  citas: vi.fn(async (..._a: unknown[]) => undefined),
  entregas: vi.fn(async (..._a: unknown[]) => undefined),
  proveedor: vi.fn(async (..._a: unknown[]) => undefined),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (f: () => unknown) => f() }));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/circuitos/eventos", () => ({ notificarEvento: async () => ({ movido: false }) }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: H.correo }));
vi.mock("@/lib/communications/load-workspace-signature", () => ({
  loadWorkspaceEmailContext: async () => ({
    organizationName: "Estudio DNX",
    signature: { html: "<b>FIRMA</b>", text: "FIRMA" },
    contact: { email: "hola@estudio.test", phone: null, whatsapp: null, website: null, instagram: null, city: null },
  }),
}));
vi.mock("@/lib/presupuestos/sitio", () => ({
  sitioDelWorkspace: async (ws: string) => ({ workspaceId: ws, slug: "estudio", customDomain: null, nombre: "Estudio", logoUrl: null, whatsapp: null, email: null }),
}));
vi.mock("@/lib/pedidos/recibos", async (o) => ({ ...(await o<object>()), enviarReciboAutomatico: H.recibo }));
vi.mock("@/lib/pedidos/aviso-pedido-servidor", () => ({ avisarPedidoRecibido: H.aviso }));
vi.mock("@/lib/agenda/google/empuje", () => ({ empujarEntregasDelPedido: H.entregas }));
vi.mock("@/lib/agenda/crear", async (o) => ({ ...(await o<object>()), empujarCitasDelPedido: H.citas }));
vi.mock("@/lib/proyectos/proveedor", () => ({ enviarTrabajosDelPedidoAlProveedor: H.proveedor }));

const { registrador } = await import("./comun");
const { registrarPedidos } = await import("./pedidos");

// 15:00 en Buenos Aires: hoy es 2026-12-28.
const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof registrarPedidos>[1]["persona"];
const persona = (p: Partial<Persona> = {}, orders: "MANAGE" | "VIEW" | "NONE" = "MANAGE"): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels: { orders } } as Persona["acceso"], cuentasPropias: [4], vigia: false, catalogo: true, informes: true, ...p };
};
const LECTOR = persona({ userId: 7, role: "STAFF" }, "VIEW");
const OTRO = persona({ userId: 9, workspaceId: "w2" });

async function conectar(quien: Persona): Promise<{ cliente: Client }> {
  const ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  const server = new McpServer({ name: "prueba", version: "1" });
  // Con una de más, el listado existe aunque la persona no tenga ninguna de las nuestras.
  server.registerTool("otra", {}, async () => ({ content: [] }));
  registrarPedidos(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return { cliente };
}
async function usar(nombre: string, args: Record<string, unknown>, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  const { cliente } = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  return { texto: r.content.map((c) => c.text).join("\n"), mal: r.isError === true };
}
const codigoDe = (t: string) => /codigo: "([^"]+)"/.exec(t)![1];
async function resumir(nombre: string, args: Record<string, unknown>, quien = persona()) {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(false);
  expect(r.texto).toContain("todavía no se cambió nada");
  return { resumen: r.texto, si: { ...args, confirmar: true, codigo: codigoDe(r.texto) } };
}
async function confirmado(nombre: string, args: Record<string, unknown>) {
  const { resumen, si } = await resumir(nombre, args);
  const final = await usar(nombre, si);
  expect(final.mal, `${nombre}: ${final.texto}`).toBe(false);
  return { resumen, si, final: final.texto };
}
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);
const pedido = () => B.datos.fotofficePedido.find((p) => p.id === "ped")!;
const cuotas = () =>
  B.datos.fotofficePedidoCuota.filter((c) => c.pedidoId === "ped").sort((a, b) => Number(a.position) - Number(b.position))
    .map((c) => [(c.dueDate as Date).toISOString().slice(0, 10), Number(c.amountArs), c.suggestedMethod ?? null]);

/** Los espacios de los importes son duros: se comparan como comunes. */
const plano = (t: string) => t.replace(/\u00a0/g, " ");

beforeEach(() => {
  B.vaciar();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  for (const f of Object.values(H)) f.mockClear();
  B.agregar("client", { id: "cli", workspaceId: "w1", kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null, email: "laura@persona.test", phone: "+5493415551234" });
  B.agregar("cashAccount", { id: "caja", workspaceId: "w1", name: "Caja diaria", kind: "EFECTIVO", isDefault: true, order: 0 });
  B.agregar("cashAccount", { id: "mp", workspaceId: "w1", name: "Cuenta Mercado Pago", kind: "DIGITAL", order: 1 });
  B.agregar("cashShift", { id: "turno", workspaceId: "w1", accountId: "caja", status: "ABIERTO" });
  B.agregar("workspaceFeatureModule", { workspaceId: "w1", moduleKey: "cash", enabled: true });
  B.agregar("fotofficePedido", { id: "ped", workspaceId: "w1", number: "2026-0001", clientId: "cli", status: "CONFIRMADO", items: [], totals: {}, totalArs: "120000.50", consultaLeadId: null });
  [["c1", "2026-12-10", "40000.50"], ["c2", "2027-01-10", "40000.00"], ["c3", "2027-02-10", "40000.00"]].forEach(([id, vence, importe], i) =>
    B.agregar("fotofficePedidoCuota", { id, workspaceId: "w1", pedidoId: "ped", position: i + 1, dueDate: new Date(`${vence}T00:00:00Z`), amountArs: importe, suggestedMethod: i === 1 ? "TRANSFERENCIA" : null }));
});

describe("lo que el resumen no puede callar", () => {
  const reparto = (activa = true) => {
    B.datos.fotofficePedido[0]!.puntoRecepcionId = "lavalle";
    B.agregar("user", { id: 7, name: "Eve", email: "eve@x.com" });
    B.agregar("fotofficeRepartoPunto", { workspaceId: "w1", puntoId: "lavalle", userId: 7, porcentaje: "50", activa });
    B.agregar("fotofficeCuenta", { workspaceId: "w1", userId: 7, abiertaDesde: AHORA, activa: true });
  };
  const COBRO = { pedido_id: "ped", medio: "EFECTIVO", importe: 1000 };
  it("el efectivo de un punto con reparto queda como pago a quien lo atiende, y se dice antes", async () => {
    reparto();
    const { resumen } = await resumir("registrar_cobro", COBRO);
    expect(resumen).toMatch(/Eve/);
    expect(resumen).toMatch(/Sueldos/);
    expect((await resumir("registrar_cobro", { ...COBRO, medio: "TRANSFERENCIA" })).resumen).not.toContain("Eve");
  });
  it("sin reparto activo no se menciona, y si se activa antes del sí el código no sirve", async () => {
    reparto(false);
    const { resumen, si } = await resumir("registrar_cobro", COBRO);
    expect(resumen).not.toContain("Eve");
    B.datos.fotofficeRepartoPunto[0]!.activa = true;
    expect((await usar("registrar_cobro", si)).mal).toBe(true);
    expect(B.datos.fotofficeCobro).toHaveLength(0);
  });
  it("el enlace personal del recibo no aparece en el resumen, pero sí en el correo", async () => {
    await confirmado("registrar_cobro", COBRO);
    const { resumen } = await confirmado("enviar_mensaje_pedido", { pedido_id: "ped", canal: "EMAIL", mensaje: "recibo" });
    expect(resumen).not.toContain("/recibo/");
    expect(H.correo.mock.calls.at(-1)![0].text).toContain("/recibo/");
  });
});

describe("permisos", () => {
  it("sin «Gestionar» en Pedidos no aparece ninguna, aunque pueda verlos", async () => {
    const { cliente } = await conectar(persona());
    expect((await cliente.listTools()).tools.map((t) => t.name).filter((n) => n !== "otra").sort()).toEqual(["cambiar_cuotas", "cambiar_estado_pedido", "crear_pedido", "enviar_mensaje_pedido", "registrar_cobro"]);
    for (const quien of [LECTOR, persona({ role: "STAFF" }, "NONE")]) {
      const r = await usar("registrar_cobro", { pedido_id: "ped", medio: "EFECTIVO" }, quien);
      expect(r.mal).toBe(true);
      expect(r.texto).toMatch(/not found/i);
    }
  });
  it("los pedidos de otro estudio no existen", async () => {
    for (const [nombre, args] of [
      ["registrar_cobro", { medio: "EFECTIVO" }], ["cambiar_cuotas", { cuotas: [{ fecha: "2027-01-01", importe: 120000.5 }] }],
      ["cambiar_estado_pedido", { estado: "EN_CURSO" }], ["enviar_mensaje_pedido", { canal: "EMAIL", mensaje: "recibo" }],
    ] as const) for (const pedido_id of ["ped", "2026-0001"]) {
      const r = await usar(nombre, { ...args, pedido_id }, OTRO);
      expect(r).toMatchObject({ mal: true, texto: expect.stringContaining("No encontré ese pedido") });
    }
  });
});

describe("registrar un cobro", () => {
  const COBRO = { pedido_id: "2026-0001", cuota: 1, medio: "TRANSFERENCIA" };
  it("muestra montos, saldo antes y después y a quién le llega, y lo anota una sola vez", async () => {
    const { resumen, si, final } = await confirmado("registrar_cobro", COBRO);
    const t = plano(resumen);
    for (const parte of ["$ 40.000,50", "Transferencia", "28/12/2026", "Cuota 1", "Antes faltaba $ 120.000,50", "va a faltar $ 80.000,00", "Cuenta Mercado Pago", "laura@persona.test"]) expect(t).toContain(parte);
    expect(B.datos.fotofficeCobro).toMatchObject([{ workspaceId: "w1", pedidoId: "ped", amountArs: "40000.50", method: "TRANSFERENCIA", paidAt: AHORA }]);
    expect(B.datos.fotofficeCobroImputacion).toMatchObject([{ cuotaId: "c1", amountArs: "40000.50" }]);
    expect(B.datos.cashMovement).toMatchObject([{ accountId: "mp", kind: "INGRESO" }]);
    expect(pedido().status).toBe("EN_CURSO");
    expect(final).toContain(String(B.datos.fotofficeCobro[0]!.receiptNumber));
    expect(H.recibo).toHaveBeenCalledWith("w1", B.datos.fotofficeCobro[0]!.id);
    expect((await usar("registrar_cobro", si)).mal).toBe(true);
    expect(B.datos.fotofficeCobro).toHaveLength(1);
    expect(H.recibo).toHaveBeenCalledTimes(1);
    expect(registro()).toEqual(["registrar_cobro"]);
  });
  it("dos «sí» a la vez con el mismo código anotan un solo cobro", async () => {
    const { si } = await resumir("registrar_cobro", COBRO);
    await Promise.all([usar("registrar_cobro", si), usar("registrar_cobro", si)]);
    expect(B.datos.fotofficeCobro).toHaveLength(1);
    expect(B.datos.cashMovement).toHaveLength(1);
  });
  it("sin cuota lo reparte desde la más vieja; sin importe es todo el saldo", async () => {
    const r = await resumir("registrar_cobro", { pedido_id: "ped", medio: "EFECTIVO", importe: 50000 });
    expect(plano(r.resumen)).toMatch(/Cuota 1[^\n]*40\.000,50[\s\S]*Cuota 2[^\n]*9\.999,50/);
    await confirmado("registrar_cobro", { pedido_id: "ped", medio: "EFECTIVO" });
    expect(B.datos.fotofficeCobro[0]).toMatchObject({ amountArs: "120000.50" });
    expect((await usar("registrar_cobro", { pedido_id: "ped", medio: "EFECTIVO" })).texto).toContain("no debe nada");
  });
  it("rechaza lo que no cierra", async () => {
    for (const mal of [{ importe: 40000.51 }, { cuota: 9 }, { fecha: "2026-12-29" }, { fecha: "2026-02-31" }]) expect((await usar("registrar_cobro", { ...COBRO, ...mal })).mal, JSON.stringify(mal)).toBe(true);
    expect((await usar("registrar_cobro", { pedido_id: "ped", medio: "EFECTIVO", importe: 200000 })).texto).toContain("supera el saldo");
    pedido().status = "CANCELADO";
    expect((await usar("registrar_cobro", COBRO)).texto).toContain("cancelado");
    expect(B.datos.fotofficeCobro).toHaveLength(0);
  });
  it("si entra otro cobro entre el resumen y el «sí», no se anota", async () => {
    const { si } = await resumir("registrar_cobro", COBRO);
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 2, medio: "EFECTIVO" });
    expect((await usar("registrar_cobro", si)).texto).toContain("algo cambió");
    expect(B.datos.fotofficeCobro).toHaveLength(1);
  });
  it("con Caja apagada lo dice antes de pedir el «sí»", async () => {
    B.datos.workspaceFeatureModule[0]!.enabled = false;
    expect((await usar("registrar_cobro", COBRO)).texto).toContain("Caja");
  });
});

describe("cambiar las cuotas", () => {
  const PLAN = { pedido_id: "ped", cuotas: [{ cuota: 1, fecha: "2026-12-10", importe: 40000.5 }, { cuota: 2, fecha: "2027-01-20", importe: 80000 }] };
  it("reemplaza el plan, conserva el medio y muestra cómo estaba", async () => {
    const { resumen, si } = await confirmado("cambiar_cuotas", PLAN);
    const t = plano(resumen);
    expect(t).toContain("10/02/2027");
    expect(t).toContain("20/01/2027");
    expect(t).toContain("$ 80.000,00");
    expect(cuotas()).toEqual([["2026-12-10", 40000.5, null], ["2027-01-20", 80000, "TRANSFERENCIA"]]);
    expect((await usar("cambiar_cuotas", si)).mal).toBe(true);
  });
  it("no acepta un plan que no suma, una cuota repetida ni quitar una con cobros", async () => {
    expect((await usar("cambiar_cuotas", { ...PLAN, cuotas: PLAN.cuotas.slice(0, 1) })).mal).toBe(true);
    expect((await usar("cambiar_cuotas", { ...PLAN, cuotas: [PLAN.cuotas[0], { ...PLAN.cuotas[1], cuota: 1 }] })).mal).toBe(true);
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 1, medio: "EFECTIVO" });
    expect((await usar("cambiar_cuotas", { pedido_id: "ped", cuotas: [{ cuota: 2, fecha: "2027-01-20", importe: 120000.5 }] })).texto).toContain("con cobros");
    expect((await usar("cambiar_cuotas", { pedido_id: "ped", cuotas: [{ cuota: 1, fecha: "2027-01-20", importe: 1000 }, { fecha: "2027-02-20", importe: 119000.5 }] })).texto).toContain("por debajo de lo cobrado");
    expect(cuotas()).toHaveLength(3);
  });
  it("si se cobra algo entre el resumen y el «sí», no cambia", async () => {
    const { si } = await resumir("cambiar_cuotas", PLAN);
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 1, medio: "EFECTIVO" });
    expect((await usar("cambiar_cuotas", si)).texto).toContain("algo cambió");
    expect(cuotas()).toHaveLength(3);
  });
});

describe("cambiar el estado", () => {
  it("avanza y, para cancelar, exige motivo y avisa lo que implica", async () => {
    const { si } = await confirmado("cambiar_estado_pedido", { pedido_id: "ped", estado: "EN_CURSO" });
    expect(pedido().status).toBe("EN_CURSO");
    expect((await usar("cambiar_estado_pedido", si)).mal).toBe(true);
    expect((await usar("cambiar_estado_pedido", { pedido_id: "ped", estado: "CANCELADO" })).texto).toContain("motivo");
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 1, medio: "EFECTIVO" });
    const { resumen } = await confirmado("cambiar_estado_pedido", { pedido_id: "ped", estado: "CANCELADO", motivo: "Se suspendió la fiesta" });
    for (const parte of ["Se suspendió la fiesta", "$ 40.000,50", "no se devuelve", "no se puede volver"]) expect(plano(resumen)).toContain(parte);
    expect(pedido()).toMatchObject({ status: "CANCELADO", cancelReason: "Se suspendió la fiesta" });
    expect((await usar("cambiar_estado_pedido", { pedido_id: "ped", estado: "EN_CURSO" })).mal).toBe(true);
  });
  it("si cambió mientras tanto, no hace nada", async () => {
    const { si } = await resumir("cambiar_estado_pedido", { pedido_id: "ped", estado: "EN_CURSO" });
    pedido().status = "CANCELADO";
    expect((await usar("cambiar_estado_pedido", si)).mal).toBe(true);
    expect(pedido().status).toBe("CANCELADO");
  });
});

describe("mandar un mensaje del pedido", () => {
  const RECORDATORIO = { pedido_id: "ped", canal: "EMAIL", mensaje: "recordatorio" };
  it("recordatorio: usa la cuota vencida, muestra el texto y a quién, y sale una vez", async () => {
    const { resumen, si } = await confirmado("enviar_mensaje_pedido", RECORDATORIO);
    const t = plano(resumen);
    for (const parte of ["laura@persona.test", "Cuota vencida", "10/12/2026", "$ 40.000,50", "Hola, Laura"]) expect(t).toContain(parte);
    expect(t).not.toMatch(/\[(si:|cuota_|pedido_|firma)/);
    expect(H.correo).toHaveBeenCalledTimes(1);
    const c = H.correo.mock.calls[0]![0];
    expect(c.to).toBe("laura@persona.test");
    expect(plano(c.text)).toContain("10/12/2026");
    expect(c.text).toContain("https://fo.test/w/estudio/pedido/");
    expect((await usar("enviar_mensaje_pedido", si)).mal).toBe(true);
    expect(H.correo).toHaveBeenCalledTimes(1);
    expect(registro()).toEqual(["enviar_mensaje_pedido"]);
  });
  it("el resumen no escribe nada: ni enlace ni mensaje", async () => {
    await resumir("enviar_mensaje_pedido", RECORDATORIO);
    expect(pedido().accessTokenHash ?? null).toBeNull();
    expect(B.datos.fotofficeMessage).toHaveLength(0);
  });
  it("recordatorio de una cuota por vencer: el texto habla de que vence", async () => {
    const { resumen } = await resumir("enviar_mensaje_pedido", { ...RECORDATORIO, cuota: 2 });
    expect(resumen).toContain("el 10/01/2027 vence");
  });
  it("recibo: el del único cobro vigente; con más de uno pide el número, y uno anulado no sale", async () => {
    expect((await usar("enviar_mensaje_pedido", { ...RECORDATORIO, mensaje: "recibo" })).mal).toBe(true);
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 1, medio: "EFECTIVO" });
    const numero = String(B.datos.fotofficeCobro[0]!.receiptNumber);
    const { resumen } = await confirmado("enviar_mensaje_pedido", { ...RECORDATORIO, mensaje: "recibo" });
    expect(resumen).toContain(numero);
    expect(H.correo.mock.calls[0]![0].text).toContain("https://fo.test/w/estudio/recibo/");
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 2, medio: "EFECTIVO" });
    expect((await usar("enviar_mensaje_pedido", { ...RECORDATORIO, mensaje: "recibo" })).texto).toContain(numero);
    B.datos.fotofficeCobro[0]!.voidedAt = AHORA;
    expect((await usar("enviar_mensaje_pedido", { ...RECORDATORIO, mensaje: "recibo", recibo: numero })).mal).toBe(true);
  });
  it("por WhatsApp deja claro que todavía no le llegó", async () => {
    const { final } = await confirmado("enviar_mensaje_pedido", { ...RECORDATORIO, canal: "WHATSAPP" });
    expect(final).toContain("TODAVÍA NO LE LLEGÓ");
    expect(final).toContain("https://wa.me/5493415551234");
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("con una plantilla del estudio, y si no existe dice cuáles hay", async () => {
    B.agregar("fotofficeMessageTemplate", { id: "pl", workspaceId: "w1", systemKey: null, channel: "EMAIL", entityType: "PEDIDO", name: "Fotos listas", subject: "Tus fotos", body: "Hola [nombre], ya están las fotos del pedido [pedido_numero].", isActive: true, enabled: true, order: 0 });
    const mal = await usar("enviar_mensaje_pedido", { ...RECORDATORIO, mensaje: "inexistente" });
    expect(mal).toMatchObject({ mal: true, texto: expect.stringContaining("Fotos listas") });
    const { resumen } = await confirmado("enviar_mensaje_pedido", { ...RECORDATORIO, mensaje: "fotos listas" });
    expect(resumen).toContain("Hola Laura, ya están las fotos del pedido 2026-0001.");
    expect(B.datos.fotofficeMessage[0]).toMatchObject({ entityType: "PEDIDO", entityId: "ped", templateId: "pl" });
  });
  it("si el saldo cambió entre el resumen y el «sí», no manda", async () => {
    const { si } = await resumir("enviar_mensaje_pedido", RECORDATORIO);
    await confirmado("registrar_cobro", { pedido_id: "ped", cuota: 1, medio: "EFECTIVO" });
    expect((await usar("enviar_mensaje_pedido", si)).mal).toBe(true);
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("si el correo no sale, no dice «Listo»; sin correo cargado lo avisa antes", async () => {
    const { si } = await resumir("enviar_mensaje_pedido", RECORDATORIO);
    H.correo.mockResolvedValueOnce({ status: "FAILED", errorCode: "X", errorMessage: "no" });
    const r = await usar("enviar_mensaje_pedido", si);
    expect(r.mal).toBe(true);
    expect(r.texto).not.toContain("Listo");
    B.datos.client[0]!.email = null;
    expect((await usar("enviar_mensaje_pedido", RECORDATORIO)).texto).toContain("correo");
  });
});

describe("crear el pedido de un presupuesto", () => {
  beforeEach(() => {
    // La numeración de la base en memoria arranca de cero: que no choque con el pedido que ya está.
    pedido().number = "2025-0009";
    B.agregar("serviceSalesLead", { id: "lead", workspaceId: "w1", name: "Laura Pérez", email: "laura@persona.test", eventType: "BODA" });
    B.agregar("fotofficeConsultaCategoria", { id: "cat", workspaceId: "w1", name: "Boda", group: "BODA" });
    B.agregar("fotofficeConsulta", { workspaceId: "w1", leadId: "lead", clientId: "cli", categoryId: "cat", eventStartsAt: new Date("2027-05-08T00:00:00Z") });
    B.agregar("fotofficePresupuestoVersion", {
      id: "v", workspaceId: "w1", presupuestoId: "pre", number: 1, items: [],
      totals: { subtotal: 300000, descuentoItems: 0, descuentoGlobal: 0, iva: 0, total: 300000, opcionales: { cantidad: 0, total: 0 }, secciones: [], renglones: {}, descuento: null },
      paymentOptions: null, chosenPaymentOptionId: null, sentAt: AHORA, acceptedAt: AHORA,
    });
    B.agregar("fotofficePresupuesto", { id: "pre", workspaceId: "w1", consultaLeadId: "lead", clientId: "cli", status: "ACEPTADO", currentVersionId: "v", acceptedVersionId: "v", ownerUserId: 4, pedidoPorConfirmar: true });
  });
  const nuevos = () => B.datos.fotofficePedido.filter((p) => p.presupuestoId === "pre");
  const PLAN = [{ fecha: "2026-12-28", importe: 100000, medio: "EFECTIVO" }, { fecha: "2027-04-01", importe: 200000 }];
  it("con el plan elegido: lo muestra, lo crea y avisa como la pantalla", async () => {
    const { resumen, si, final } = await confirmado("crear_pedido", { presupuesto_id: "pre", cuotas: PLAN });
    for (const parte of ["Laura Pérez", "$ 300.000,00", "$ 100.000,00", "01/04/2027", "08/05/2027", "laura@persona.test"]) expect(plano(resumen)).toContain(parte);
    expect(nuevos()).toMatchObject([{ workspaceId: "w1", clientId: "cli", createdByUserId: 4 }]);
    const id = nuevos()[0]!.id as string;
    expect(final).toContain(`pedido_id ${id}`);
    expect(B.datos.fotofficePedidoCuota.filter((c) => c.pedidoId === id).map((c) => [Number(c.amountArs), c.suggestedMethod])).toEqual([[100000, "EFECTIVO"], [200000, null]]);
    for (const f of [H.aviso, H.citas, H.entregas]) expect(f).toHaveBeenCalledWith("w1", id);
    expect(H.proveedor).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "w1" }), id);
    const otra = await usar("crear_pedido", si);
    expect(otra).toMatchObject({ mal: true, texto: expect.stringContaining(id) });
    expect(nuevos()).toHaveLength(1);
    expect(H.aviso).toHaveBeenCalledTimes(1);
  });
  it("sin cuotas usa el plan propuesto", async () => {
    await confirmado("crear_pedido", { presupuesto_id: "pre" });
    expect(B.datos.fotofficePedidoCuota.filter((c) => c.pedidoId === nuevos()[0]!.id).reduce((s, c) => s + Number(c.amountArs), 0)).toBe(300000);
  });
  it("no se crea si el plan no suma, si no está aceptado o si es de otro estudio", async () => {
    expect((await usar("crear_pedido", { presupuesto_id: "pre", cuotas: PLAN.slice(1) })).mal).toBe(true);
    expect((await usar("crear_pedido", { presupuesto_id: "pre" }, OTRO)).mal).toBe(true);
    B.datos.fotofficePresupuesto[0]!.status = "ENVIADO";
    expect((await usar("crear_pedido", { presupuesto_id: "pre" })).texto).toContain("aceptada");
    expect(nuevos()).toHaveLength(0);
  });
  it("si cambia el total aceptado entre el resumen y el «sí», no se crea", async () => {
    const { si } = await resumir("crear_pedido", { presupuesto_id: "pre" });
    (B.datos.fotofficePresupuestoVersion[0]!.totals as { total: number }).total = 350000;
    expect((await usar("crear_pedido", si)).texto).toContain("algo cambió");
    expect(nuevos()).toHaveLength(0);
  });
});
