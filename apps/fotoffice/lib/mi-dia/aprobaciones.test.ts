import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La base en memoria tipa sus tablas como unknown: lo que estas pruebas usan de ellas.
type Modelo = { updateMany(a: unknown): Promise<unknown>; findFirst(a: unknown): Promise<unknown> };

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
// Las pruebas pueden cambiar métodos de `fotofficeCobranza` (para simular una tabla o una fila rota).
const CO = vi.hoisted(() => ({ cambios: {} as Record<string, (a: unknown) => Promise<unknown>> }));
vi.mock("@repo/db", () => ({
  prisma: new Proxy(B.prisma, {
    get: (base, k) => {
      const real = Reflect.get(base, k) as Record<string, (a: unknown) => Promise<unknown>>;
      if (k !== "fotofficeCobranza") return real;
      return new Proxy(real, { get: (t, m) => CO.cambios[m as string] ?? Reflect.get(t, m) });
    },
  }),
  Prisma: {},
}));

// Quién puede tomar consultas (avisos de Seguimiento): nadie, los permisos tienen sus propias pruebas.
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async () => false }));

const { aprobacionesDe, aprobacionesVencidas, contarAprobaciones } = await import("./aprobaciones");
const { estaVencida, venceLaAprobacion } = await import("./aprobaciones-puro");
const { cargarMiDia } = await import("./datos");
const { waIdDe } = await import("../bandeja/telefono");

const WS = "ws-1";
const ar = (s: string) => new Date(`${s}-03:00`);
const AHORA = ar("2026-12-22T12:00:00");
const HORA = 3_600_000;
const hace = (horas: number) => new Date(AHORA.getTime() - horas * HORA);
const DANIEL = 2;
const CAMI = 20;
const SABI = 40;

function sembrar(ajustes: Record<string, unknown> = {}) {
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00.000Z"), respaldoUserId: DANIEL, agentesEncendido: true, ...ajustes });
  for (const [userId, name] of [[DANIEL, "Daniel Cuart"], [CAMI, "Camila Pérez"], [SABI, "Sabina Gómez"]] as const) {
    B.agregar("workspaceMembership", { id: `m${userId}`, workspaceId: WS, userId });
    B.agregar("user", { id: userId, name, email: `u${userId}@ejemplo.com` });
  }
}
const responsable = (agente: string, userId: number, plazoHoras: number | null = null) =>
  B.agregar("fotofficeAgenteResponsable", { id: `r-${agente}`, workspaceId: WS, agente, userId, plazoHoras });
const nota = (id: string, horas = 1, extra: Record<string, unknown> = {}) =>
  B.agregar("fotofficeAgentePropuesta", {
    id, agente: "PERIODISTA", estado: "PENDIENTE", workspaceId: WS, creadaEn: hace(horas),
    datos: { motivo: "CRON", nota: { titulo: `Nota ${id}` }, categoria: "Novedades" }, ...extra,
  });
const saludo = (id: string, venceEn: Date) => {
  B.agregar("client", { id: `cl-${id}`, workspaceId: WS, firstName: "Martina", lastName: "Ruiz", businessName: null });
  B.agregar("fotofficeSaludo", { id, workspaceId: WS, proyectoId: "p", clientId: `cl-${id}`, anio: 2026, tipo: "XV", texto: "¡Feliz aniversario!", fechaEvento: venceEn, venceEn, creadoEn: hace(2) });
};
/** Un pedido de Ana Pérez con una cuota de $150.000 del 10/12 sin pagar y su reclamo pendiente. */
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
function cobranza(id: string, d: Record<string, unknown> = {}, telefono: string | null = "341 555-1234") {
  if (!B.datos.client.some((c) => c.id === "cl-ana")) {
    B.agregar("client", { id: "cl-ana", workspaceId: WS, firstName: "Ana", lastName: "Pérez", businessName: null, phone: telefono });
    B.agregar("fotofficePedido", { id: "pe1", workspaceId: WS, number: "2026-0100", clientId: "cl-ana", status: "CONFIRMADO", items: [], totals: {}, totalArs: "0", createdAt: hace(500) });
    B.agregar("fotofficePedidoCuota", { id: "q1", workspaceId: WS, pedidoId: "pe1", position: 1, dueDate: dia("2026-12-10"), amountArs: "150000.00", suggestedMethod: null });
    B.agregar("fotofficeCobroAjustes", { workspaceId: WS, alias: "dnx.estudio", cbuCvu: "0000003100010000000001", titular: "Daniel Cuart" });
  }
  B.agregar("fotofficeCobranza", {
    id, workspaceId: WS, pedidoId: "pe1", cuotaIds: ["q1"], montoArs: "150000.00", vencimientoBase: dia("2026-12-10"), paso: 1, texto: "Hola Ana, te escribimos por la cuota.",
    estado: "PENDIENTE", venceEn: new Date(AHORA.getTime() + 30 * HORA), creadaEn: hace(2), ...d,
  });
}
const de = (userId: number) => aprobacionesDe({ workspaceId: WS, userId, respaldoUserId: DANIEL }, AHORA);
const ids = async (userId: number) => (await de(userId)).map((i) => i.id);

beforeEach(() => {
  B.vaciar();
  CO.cambios = {};
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
});
afterEach(() => vi.unstubAllEnvs());

describe("plazo y vencimiento", () => {
  it("suma las horas y vence al cumplirse", () => {
    const vence = venceLaAprobacion(hace(30), 24);
    expect(vence).toEqual(hace(6));
    expect(estaVencida(vence, AHORA)).toBe(true);
    expect(estaVencida(AHORA, AHORA)).toBe(true);
    expect(estaVencida(new Date(AHORA.getTime() + 1), AHORA)).toBe(false);
  });
});

describe("aprobacionesDe", () => {
  it("la nota pendiente la ve la responsable del Periodista y no otra", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("n1");
    nota("publicada", 1, { estado: "PUBLICADA" });
    expect(await de(SABI)).toEqual([
      {
        agente: "PERIODISTA", tipo: "NOTA", id: "n1", titulo: "Nota n1", detalle: "Novedades", contenido: null, enlace: null, creadaEn: hace(1).toISOString(),
        venceEn: new Date(hace(1).getTime() + 24 * HORA).toISOString(), vencida: false, responsableNombre: "Sabina",
      },
    ]);
    expect(await ids(CAMI)).toEqual([]);
    expect(await ids(DANIEL)).toEqual([]);
  });

  it("el saludo lo ve la responsable de Saludos, con el vencimiento de su columna", async () => {
    sembrar();
    responsable("SALUDOS", CAMI);
    saludo("s1", ar("2026-12-22T23:59:59"));
    const [item] = await de(CAMI);
    expect(item).toMatchObject({
      agente: "SALUDOS", tipo: "SALUDO", id: "s1", titulo: "Saludo de XV para Martina Ruiz", detalle: "¡Feliz aniversario!",
      venceEn: ar("2026-12-22T23:59:59").toISOString(), vencida: false, responsableNombre: "Camila",
    });
    expect(await ids(SABI)).toEqual([]);
  });

  it("vencida la ve también el respaldo, primero las vencidas y después por vencimiento", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("vencida", 30);
    nota("al-dia", 2);
    expect((await de(SABI)).map((i) => [i.id, i.vencida])).toEqual([["vencida", true], ["al-dia", false]]);
    expect((await de(DANIEL)).map((i) => [i.id, i.vencida, i.responsableNombre])).toEqual([["vencida", true, "Sabina"]]);
  });

  it("el plazo elegido en Equipo manda sobre el de fábrica", async () => {
    sembrar();
    responsable("PERIODISTA", SABI, 48);
    nota("n1", 30);
    expect((await de(SABI))[0].vencida).toBe(false);
  });

  it("el Vendedor sin responsable lo ve el respaldo: el modelo propuesto y el hilo que espera", async () => {
    sembrar();
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club Rosario" });
    B.agregar("dnxVendedorModelo", { id: "mo1", grupo: "FOTOCLUB", asunto: "Una propuesta", cuerpo: "x", indicaciones: "", landing: "x", creadoEn: hace(1) });
    B.agregar("dnxVendedorModelo", { id: "mo2", grupo: "ESCUELA_FOTO", estado: "APROBADO", asunto: "Viejo", cuerpo: "x", indicaciones: "", landing: "x" });
    B.agregar("dnxVendedorHilo", { id: "h1", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", creadoEn: hace(500), actualizadoEn: hace(3) });
    const items = await de(DANIEL);
    expect(items.map((i) => [i.id, i.tipo, i.titulo, i.creadaEn, i.responsableNombre])).toEqual([
      ["h1", "RESPUESTA", "Respuesta de Foto Club Rosario", hace(3).toISOString(), null],
      ["mo1", "MODELO", "Una propuesta", hace(1).toISOString(), null],
    ]);
    expect(await ids(CAMI)).toEqual([]);
  });

  it("la tarjeta de un modelo muestra lo mismo que Telegram: a dónde lleva, cómo se adapta y que los correos salen solos", async () => {
    sembrar();
    B.agregar("dnxVendedorModelo", {
      id: "mo1", grupo: "FOTOCLUB", asunto: "Una propuesta", cuerpo: "Hola {{NOMBRE}}", indicaciones: "Nombrar su ciudad.", landing: "/land/fotoclubes", creadoEn: hace(1),
    });
    const [item] = await de(DANIEL);
    expect(item.contenido).toBe(
      [
        "Asunto: Una propuesta",
        "Hola {{NOMBRE}}",
        "Lleva a: /land/fotoclubes",
        "Cómo lo adapto a cada persona: Nombrar su ciudad.",
        "Si lo aprobás, los correos de este grupo salen solos, adaptados a cada persona.",
      ].join("\n\n"),
    );
  });

  it("sin indicaciones, la tarjeta del modelo no muestra esa línea", async () => {
    sembrar();
    B.agregar("dnxVendedorModelo", { id: "mo1", grupo: "FOTOCLUB", asunto: "P", cuerpo: "x", indicaciones: "  ", landing: "/land/x", creadoEn: hace(1) });
    const [item] = await de(DANIEL);
    expect(item.contenido).toBe("Asunto: P\n\nx\n\nLleva a: /land/x\n\nSi lo aprobás, los correos de este grupo salen solos, adaptados a cada persona.");
  });

  it("al cambiar la responsable del Periodista, la nota pasa de un «Mi día» al otro", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("n1");
    expect(await ids(SABI)).toEqual(["n1"]);
    expect(await ids(CAMI)).toEqual([]);
    await (B.prisma.fotofficeAgenteResponsable as Modelo).updateMany({ where: { workspaceId: WS, agente: "PERIODISTA" }, data: { userId: CAMI } });
    expect(await ids(SABI)).toEqual([]);
    expect(await ids(CAMI)).toEqual(["n1"]);
  });

  it("una responsable que ya no es del equipo cuenta como sin responsable", async () => {
    sembrar();
    responsable("PERIODISTA", 99);
    nota("n1");
    expect((await de(DANIEL)).map((i) => [i.id, i.responsableNombre])).toEqual([["n1", null]]);
  });

  it("fuera del espacio de los agentes sólo entran los saludos", async () => {
    sembrar();
    responsable("SALUDOS", CAMI);
    saludo("s1", ar("2026-12-22T23:59:59"));
    nota("n1");
    vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", "otro");
    expect(await ids(DANIEL)).toEqual([]);
    expect(await ids(CAMI)).toEqual(["s1"]);
  });

  it("con el interruptor apagado, lista vacía", async () => {
    sembrar({ agentesEncendido: false });
    responsable("PERIODISTA", SABI);
    nota("n1", 30);
    expect(await ids(SABI)).toEqual([]);
    expect(await ids(DANIEL)).toEqual([]);
  });

  it("con agentes prendido pero «Mi día» apagado, lista vacía (nadie la vería)", async () => {
    sembrar({ encendido: false });
    responsable("PERIODISTA", SABI);
    nota("n1", 30);
    expect(await ids(SABI)).toEqual([]);
    expect(await ids(DANIEL)).toEqual([]);
  });

  it("contarAprobaciones cuenta con la misma regla", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("n1");
    expect(await contarAprobaciones({ workspaceId: WS, userId: SABI, respaldoUserId: DANIEL }, AHORA)).toBe(1);
    expect(await contarAprobaciones({ workspaceId: WS, userId: CAMI, respaldoUserId: DANIEL }, AHORA)).toBe(0);
  });
});

describe("aprobacionesDe: lo que de verdad va a salir", () => {
  it("nota: la bajada y el enlace al borrador del blog", async () => {
    sembrar();
    nota("n1", 1, { blogPostId: 45, datos: { motivo: "CRON", nota: { titulo: "Nota", bajada: "El resumen de la nota." } } });
    expect((await de(DANIEL))[0]).toMatchObject({ contenido: "El resumen de la nota.", enlace: "/website/blog/45" });
  });

  it("saludo: el texto del saludo", async () => {
    sembrar();
    responsable("SALUDOS", CAMI);
    saludo("s1", ar("2026-12-22T23:59:59"));
    expect((await de(CAMI))[0]).toMatchObject({ contenido: "¡Feliz aniversario!", enlace: null });
  });

  it("modelo: asunto y cuerpo; respuesta: el texto propuesto, con sus saltos de línea", async () => {
    sembrar();
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club" });
    B.agregar("dnxVendedorModelo", { id: "mo1", grupo: "FOTOCLUB", asunto: "Una propuesta", cuerpo: "Hola.\n\nTe cuento.", indicaciones: "", landing: "x", creadoEn: hace(1) });
    B.agregar("dnxVendedorHilo", {
      id: "h1", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", actualizadoEn: hace(3),
      borrador: { asunto: "No es esto", cuerpo: "Tampoco" }, propuesta: { texto: "Gracias por escribir.\nSaludos.", entranteId: "e1" },
    });
    const porId = new Map((await de(DANIEL)).map((i) => [i.id, i]));
    expect(porId.get("mo1")!.contenido).toMatch(/^Asunto: Una propuesta\n\nHola\.\n\nTe cuento\.\n\nLleva a: x/);
    expect(porId.get("mo1")).toMatchObject({ enlace: null });
    expect(porId.get("h1")).toMatchObject({ contenido: "Gracias por escribir.\nSaludos.", enlace: null });
  });

  it("respuesta sin texto propuesto: no hay contenido (no hay nada para enviar)", async () => {
    sembrar();
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club" });
    B.agregar("dnxVendedorHilo", { id: "h1", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", actualizadoEn: hace(3) });
    expect((await de(DANIEL))[0]!.contenido).toBeNull();
  });
});

describe("aprobacionesDe: Cobranzas", () => {
  it("un reclamo pendiente lo ve la responsable de Cobranzas: título, deuda, atraso, la plantilla y el vencimiento de la fila", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob1");
    cobranza("cob-enviada", { estado: "ENVIADA", paso: 2 });
    const items = await de(CAMI);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      agente: "COBRANZAS", tipo: "COBRANZA", id: "cob1", paso: 1, titulo: "Reclamo de cuota a Ana Pérez (paso 1)", detalle: "Debe $150.000 · 12 días de atraso",
      enlace: null, venceEn: new Date(AHORA.getTime() + 30 * HORA).toISOString(), vencida: false, responsableNombre: "Camila",
    });
    // Sin chat de WhatsApp la ventana está cerrada: sale la plantilla de Meta.
    expect(items[0]!.contenido).toMatch(/^Plantilla de Meta «recordatorio_cuota» con estos datos:\nNombre: Ana\n/);
    expect(items[0]!.contenido).toContain("Saldo: $150.000");
    expect(await ids(SABI)).toEqual([]);
  });

  it("con la ventana abierta, el texto a enviar con el bloque de transferencia", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob1");
    B.agregar("fotofficeWaChat", { id: "ch1", workspaceId: WS, canal: "WHATSAPP", waId: waIdDe("341 555-1234")!, clientId: "cl-ana", ultimoEntranteEn: hace(1), ultimoMensajeEn: hace(1) });
    const [item] = await de(CAMI);
    expect(item!.contenido).toMatch(/^Hola Ana, te escribimos por la cuota\.\n\nMonto a transferir: \$150\.000\nAlias: dnx\.estudio/);
  });

  it("paso 3: llamar, con el teléfono y lo que ya se le mandó", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    const ahora = ar("2027-01-03T12:00:00");
    cobranza("cob1", { paso: 1, estado: "ENVIADA", resueltaEn: ar("2026-12-20T10:00:00"), vencimientoBase: dia("2026-12-10") });
    cobranza("cob2", { paso: 2, estado: "ENVIADA", resueltaEn: ar("2026-12-27T18:30:00") });
    cobranza("cob-otra-base", { paso: 1, estado: "ENVIADA", resueltaEn: ar("2026-11-05T10:00:00"), vencimientoBase: dia("2026-11-01") });
    cobranza("cob3", { paso: 3, texto: "", venceEn: new Date(ahora.getTime() + 48 * HORA), creadaEn: ahora });
    const [item] = await aprobacionesDe({ workspaceId: WS, userId: CAMI, respaldoUserId: DANIEL }, ahora);
    expect(item).toMatchObject({ id: "cob3", paso: 3, titulo: "Llamar a Ana Pérez por la cuota vencida", detalle: "Debe $150.000 · 24 días de atraso" });
    expect(item!.contenido).toBe("Teléfono: 341 555-1234\nYa se le mandó: recordatorio el 20/12, segundo aviso el 27/12");
  });

  it("paso 3 sin teléfono ni envíos anteriores", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob3", { paso: 3, texto: "" }, null);
    const [item] = await de(CAMI);
    expect(item!.contenido).toBe("Sin teléfono cargado\nTodavía no se le mandó ningún aviso");
  });

  it("sin teléfono el reclamo es para copiar: trae el texto con el bloque para transferir", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob1", {}, null);
    const [item] = await de(CAMI);
    expect(item!.contenido!.startsWith("Hola Ana, te escribimos por la cuota.")).toBe(true);
    expect(item!.contenido).toContain("Monto a transferir: $150.000");
    expect(item!.copiar).toBe(item!.contenido);
  });

  it("con teléfono no es para copiar", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob1");
    expect((await de(CAMI))[0]!.copiar).toBeUndefined();
  });

  it("1 día de atraso va en singular", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob1", { vencimientoBase: dia("2026-12-21") });
    expect((await de(CAMI))[0]!.detalle).toBe("Debe $150.000 · 1 día de atraso");
  });
});

describe("aprobacionesDe: Cobranzas no tapa a los demás", () => {
  it("si la tabla de cobranzas falla (migración sin aplicar), los saludos siguen apareciendo", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    sembrar();
    responsable("SALUDOS", CAMI);
    responsable("COBRANZAS", CAMI);
    saludo("s1", ar("2026-12-22T23:59:59"));
    CO.cambios.findMany = async () => {
      throw new Error("no existe la tabla");
    };
    expect(await ids(CAMI)).toEqual(["s1"]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("un reclamo cuyo contexto falla no tapa a los otros", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    sembrar();
    responsable("COBRANZAS", CAMI);
    cobranza("cob-mala");
    cobranza("cob-buena", { paso: 2, vencimientoBase: dia("2026-12-11") });
    const real = B.prisma.fotofficeCobranza as unknown as { findUnique(a: unknown): Promise<unknown> };
    CO.cambios.findUnique = async (a: unknown) => {
      if ((a as { where: { id: string } }).where.id === "cob-mala") throw new Error("fila rota");
      return real.findUnique(a);
    };
    expect(await ids(CAMI)).toEqual(["cob-buena"]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("cargarMiDia: avisos de Cobranzas", () => {
  it("sin alias ni CBU, la responsable de Cobranzas ve el aviso; las demás, no", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    const r = await cargarMiDia({ workspaceId: WS, userId: CAMI, esAdmin: false }, AHORA);
    expect(r.avisosCobranzas).toEqual(["Cargá los datos para transferir en Configuración → Presupuestos"]);
    expect((await cargarMiDia({ workspaceId: WS, userId: SABI, esAdmin: false }, AHORA)).avisosCobranzas).toEqual([]);
  });

  it("con «Mi día» apagado, sin avisos", async () => {
    sembrar({ encendido: false });
    responsable("COBRANZAS", CAMI);
    expect((await cargarMiDia({ workspaceId: WS, userId: CAMI, esAdmin: false }, AHORA)).avisosCobranzas).toEqual([]);
  });
});

describe("cargarMiDia: para aprobar", () => {
  it("lo trae con el respaldo configurado", async () => {
    sembrar();
    nota("n1");
    const r = await cargarMiDia({ workspaceId: WS, userId: DANIEL, esAdmin: false }, AHORA);
    expect(r.paraAprobar.map((i) => i.id)).toEqual(["n1"]);
  });

  it("con «Mi día» apagado va vacío", async () => {
    sembrar({ encendido: false });
    nota("n1");
    expect((await cargarMiDia({ workspaceId: WS, userId: DANIEL, esAdmin: false }, AHORA)).paraAprobar).toEqual([]);
  });
});

const DUENA = 995;
const OTRA_DUENA = 997;
/** La consulta de Laura Gómez (XV, 14/03) con su presupuesto visto 3 veces y la propuesta «seg1» de la dueña 995. */
function seguimientoDeLaura(d: Record<string, unknown> = {}, conChatAbierto = true) {
  sembrar();
  for (const [userId, name] of [[DUENA, "Sabi"], [OTRA_DUENA, "Cami"]] as const) {
    B.agregar("workspaceMembership", { id: `m${userId}`, workspaceId: WS, userId, role: "WORKSPACE_MEMBER" });
    B.agregar("user", { id: userId, name, email: `u${userId}@ejemplo.com` });
  }
  const creada = ar("2026-12-10T10:00:00");
  B.agregar("client", { id: "c1", workspaceId: WS, firstName: "Laura", lastName: "Gómez", businessName: null, phone: "341 555-1001", email: null });
  B.agregar("serviceSalesLead", { id: "l1", workspaceId: WS, name: "Lead 1", status: "QUOTED", createdAt: creada });
  B.agregar("fotofficeConsulta", { id: "fc1", workspaceId: WS, leadId: "l1", clientId: "c1", categoryId: "cat1", createdAt: creada, vendedoraUserId: DUENA, eventStartsAt: ar("2027-03-14T21:00:00") });
  B.agregar("fotofficeConsultaCategoria", { id: "cat1", workspaceId: WS, name: "XV", group: "Eventos" });
  B.agregar("fotofficePresupuesto", { id: "p1", workspaceId: WS, consultaLeadId: "l1", clientId: "c1", status: "VISTO", currentVersionId: "v1", acceptedVersionId: null, validUntil: dia("2027-01-20"), createdAt: creada });
  B.agregar("fotofficePresupuestoVersion", { id: "v1", workspaceId: WS, presupuestoId: "p1", number: 1, items: [], totals: {}, sentAt: ar("2026-12-15T10:00:00") });
  for (const n of [1, 2, 3]) B.agregar("fotofficePresupuestoVista", { id: `vi${n}`, workspaceId: WS, versionId: "v1", viewedAt: ar(`2026-12-1${5 + n}T15:00:00`) });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
  if (conChatAbierto) B.agregar("fotofficeWaChat", { id: "ch1", workspaceId: WS, canal: "WHATSAPP", waId: waIdDe("341 555-1001"), clientId: "c1", estado: "BOT", ultimoEntranteEn: hace(2), ultimoMensajeEn: hace(2) });
  B.agregar("fotofficeSeguimiento", {
    id: "seg1", workspaceId: WS, consultaLeadId: "l1", presupuestoId: "p1", versionId: "v1", duenaUserId: DUENA, paso: 1, texto: "Hola Laura, ¿cómo estás?",
    dia: dia("2026-12-22"), venceEn: new Date(AHORA.getTime() + 30 * HORA), creadaEn: hace(2), ...d,
  });
  // El agente se enciende con su responsable (Ruling 21).
  responsable("SEGUIMIENTO", SABI);
}

describe("aprobacionesDe: seguimiento de consultas", () => {
  beforeEach(() => {
    vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.fotoffice.test");
  });

  it("la ve su dueña (no otra), y al cambiar la dueña pasa a la nueva", async () => {
    seguimientoDeLaura();
    const [item] = await de(DUENA);
    expect(item).toMatchObject({
      agente: "SEGUIMIENTO", tipo: "SEGUIMIENTO", id: "seg1", paso: 1, titulo: "Seguimiento a Laura Gómez (paso 1)",
      detalle: "XV · evento el 14/03 · vio el presupuesto 3 veces", botonPrincipal: "✅ Aprobar y enviar", via: "TEXTO", presupuestoVencido: false,
      enlace: null, vencida: false, responsableNombre: "Sabi", creadaEn: hace(2).toISOString(),
    });
    expect(item!.contenido).toContain("Hola Laura, ¿cómo estás?\n\nhttps://app.fotoffice.test/w/dnx/presupuesto/");
    expect(item!.motivos).toBeUndefined();
    expect(await ids(OTRA_DUENA)).toEqual([]);
    expect(await ids(DANIEL)).toEqual([]);

    await (B.prisma.fotofficeSeguimiento as Modelo).updateMany({ where: { id: "seg1" }, data: { duenaUserId: OTRA_DUENA } });
    expect(await ids(DUENA)).toEqual([]);
    expect(await ids(OTRA_DUENA)).toEqual(["seg1"]);
  });

  it("lo de otra dueña no se arma: sólo se lee la lista, no el contexto de cada seguimiento", async () => {
    seguimientoDeLaura();
    const original = B.tablas.fotofficeSeguimiento.findUnique;
    const armados = vi.fn(original);
    B.tablas.fotofficeSeguimiento.findUnique = armados;
    try {
      expect(await ids(OTRA_DUENA)).toEqual([]);
      expect(await ids(DANIEL)).toEqual([]);
      expect(armados).not.toHaveBeenCalled();
      expect(await ids(DUENA)).toEqual(["seg1"]);
      expect(armados).toHaveBeenCalled();
    } finally {
      B.tablas.fotofficeSeguimiento.findUnique = original;
    }
  });

  it("los arma de a tandas de 5 como mucho", async () => {
    seguimientoDeLaura();
    for (let n = 2; n <= 12; n++) {
      B.agregar("fotofficeSeguimiento", {
        id: `seg${n}`, workspaceId: WS, consultaLeadId: "l1", presupuestoId: "p1", versionId: "v1", duenaUserId: DUENA, paso: 1, texto: "Hola",
        dia: dia(`2026-12-${String(n).padStart(2, "0")}`), venceEn: new Date(AHORA.getTime() + 30 * HORA), creadaEn: hace(2),
      });
    }
    const original = B.tablas.fotofficeSeguimiento.findUnique;
    let enCurso = 0;
    let maximo = 0;
    B.tablas.fotofficeSeguimiento.findUnique = (async (a: unknown) => {
      maximo = Math.max(maximo, ++enCurso);
      await new Promise((r) => setTimeout(r, 1));
      enCurso--;
      return original(a as never);
    }) as typeof original;
    try {
      expect(await ids(DUENA)).toHaveLength(12);
      expect(maximo).toBeLessThanOrEqual(5);
    } finally {
      B.tablas.fotofficeSeguimiento.findUnique = original;
    }
  });

  it("vencida sin resolver, la ve también el respaldo", async () => {
    seguimientoDeLaura({ venceEn: hace(1) });
    expect((await de(DANIEL)).map((i) => [i.id, i.vencida, i.responsableNombre])).toEqual([["seg1", true, "Sabi"]]);
  });

  it("con la ventana cerrada muestra la plantilla de Meta", async () => {
    seguimientoDeLaura({}, false);
    const [item] = await de(DUENA);
    expect(item!.via).toBe("PLANTILLA");
    expect(item!.contenido).toMatch(/^Plantilla de Meta/);
  });

  it("el paso 3 pregunta si se da por perdida y trae los motivos activos del espacio", async () => {
    seguimientoDeLaura({ paso: 3, texto: "" });
    B.agregar("fotofficeLossReason", { id: "mr2", workspaceId: WS, name: "Fecha ocupada", order: 2 });
    B.agregar("fotofficeLossReason", { id: "mr1", workspaceId: WS, name: "Precio", order: 1 });
    B.agregar("fotofficeLossReason", { id: "mr3", workspaceId: WS, name: "Viejo", order: 3, isActive: false });
    B.agregar("fotofficeLossReason", { id: "mr4", workspaceId: "otro", name: "Ajeno", order: 0 });
    const [item] = await de(DUENA);
    expect(item).toMatchObject({
      titulo: "¿Damos por perdida la consulta de Laura Gómez?", contenido: null, botonPrincipal: "🗓 Seguir 7 días más",
      motivos: [{ id: "mr1", nombre: "Precio" }, { id: "mr2", nombre: "Fecha ocupada" }],
    });
  });

  it("cargarMiDia suma sus avisos de consultas, para cada persona", async () => {
    seguimientoDeLaura();
    B.agregar("client", { id: "c2", workspaceId: WS, firstName: "Juan", lastName: "Paz", businessName: null });
    B.agregar("serviceSalesLead", { id: "l2", workspaceId: WS, name: "Lead 2", status: "NEW", createdAt: ar("2026-12-18T10:00:00") });
    B.agregar("fotofficeConsulta", { id: "fc2", workspaceId: WS, leadId: "l2", clientId: "c2", categoryId: "cat1", createdAt: ar("2026-12-18T10:00:00"), vendedoraUserId: DUENA });
    const suya = await cargarMiDia({ workspaceId: WS, userId: DUENA, esAdmin: false }, AHORA);
    expect(suya.avisosSeguimiento).toEqual(["Mandale presupuesto a Juan Paz (consulta del 18/12)"]);
    expect((await cargarMiDia({ workspaceId: WS, userId: OTRA_DUENA, esAdmin: false }, AHORA)).avisosSeguimiento).toEqual([]);
  });
});

describe("aprobacionesDe: propuesta de compra (Stock)", () => {
  function compra(estado: string, extra: Record<string, unknown> = {}) {
    B.agregar("product", { id: "sobres", workspaceId: WS, name: "Sobres 19x24", costArs: "150.00", tracksStock: true, isActive: true });
    B.agregar("product", { id: "ribbon", workspaceId: WS, name: "Ribbon", costArs: null, tracksStock: true, isActive: true });
    B.agregar("fotofficePropuestaCompra", {
      id: "pc1", workspaceId: WS, semana: dia("2026-12-21"), estado, urgente: false, resumen: "Faltan sobres.", notaDaniel: null, sinConteo: true,
      venceEn: new Date(AHORA.getTime() + 30 * HORA), creadaEn: hace(2), ...extra,
    });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "r1", propuestaId: "pc1", productId: "sobres", cantidad: 200, porque: "Se terminó." });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "r2", propuestaId: "pc1", productId: "ribbon", cantidad: 1, porque: "Lo agregó Sabi", origen: "SABI" });
    B.agregar("product", { id: "kodak", workspaceId: WS, name: "Kodak", costArs: null, tracksStock: true, isActive: true });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "r3", propuestaId: "pc1", productId: "kodak", cantidad: 9, porque: "x", estado: "PEDIDO" });
  }
  const deAdmin = (userId: number, esAdmin: boolean) => aprobacionesDe({ workspaceId: WS, userId, respaldoUserId: DANIEL, esAdmin }, AHORA);

  it("en manos de Sabi la ve la responsable de Stock con sus renglones, el total y las marcas; Daniel todavía no", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra("PENDIENTE_SABI");
    const [item] = await deAdmin(SABI, false);
    expect(item).toMatchObject({ agente: "STOCK", tipo: "COMPRA", id: "pc1", titulo: "Propuesta de compra de la semana", detalle: "2 renglones", responsableNombre: "Sabina", vencida: false });
    expect(item!.compra).toMatchObject({ estado: "PENDIENTE_SABI", sinConteo: true, urgente: false, resumen: "Faltan sobres.", total: { pesos: 30000, sinCosto: 1 } });
    expect(item!.compra!.renglones.map((r) => [r.id, r.nombre, r.cantidad, r.estado, r.origen])).toEqual([
      ["r2", "Ribbon", 1, "PROPUESTO", "SABI"],
      ["r1", "Sobres 19x24", 200, "PROPUESTO", "AGENTE"],
    ]);
    expect(await deAdmin(DANIEL, true)).toEqual([]);
    expect(await deAdmin(CAMI, false)).toEqual([]);
  });

  it("vencida en manos de Sabi la ve también Daniel, pero no un respaldo que no administra", async () => {
    sembrar({ respaldoUserId: CAMI });
    responsable("STOCK", SABI);
    compra("PENDIENTE_SABI", { venceEn: hace(1) });
    expect((await aprobacionesDe({ workspaceId: WS, userId: DANIEL, respaldoUserId: CAMI, esAdmin: true }, AHORA)).map((i) => i.id)).toEqual(["pc1"]);
    expect(await aprobacionesDe({ workspaceId: WS, userId: CAMI, respaldoUserId: CAMI, esAdmin: false }, AHORA)).toEqual([]);
  });

  it("en manos de Daniel la ve sólo el dueño o un administrador, nunca Sabi", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra("PENDIENTE_DANIEL", { notaDaniel: "menos sobres" });
    const [item] = await deAdmin(DANIEL, true);
    expect(item).toMatchObject({ tipo: "COMPRA", titulo: "Compra para aprobar", responsableNombre: null });
    expect(item!.compra).toMatchObject({ estado: "PENDIENTE_DANIEL", notaDaniel: "menos sobres" });
    expect(await deAdmin(SABI, false)).toEqual([]);
    // Ni el respaldo que no administra.
    expect(await deAdmin(DANIEL, false)).toEqual([]);
  });

  it("lo descartado y lo VENCIDO no aparecen", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra("DESCARTADA");
    expect(await deAdmin(SABI, false)).toEqual([]);
    expect(await deAdmin(DANIEL, true)).toEqual([]);
    B.datos.fotofficePropuestaCompra[0]!.estado = "VENCIDA";
    expect(await deAdmin(SABI, false)).toEqual([]);
    expect(await deAdmin(DANIEL, true)).toEqual([]);
  });

  it("cada renglón trae cómo se compra (del insumo, si el renglón no lo tiene)", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra("PENDIENTE_SABI");
    B.agregar("fotofficeInsumo", { workspaceId: WS, productId: "sobres", unidadCompra: "paquete", unidadesPorCompra: 100 });
    const [item] = await deAdmin(SABI, false);
    const sobres = item!.compra!.renglones.find((r) => r.id === "r1")!;
    expect(sobres).toMatchObject({ unidadCompra: "paquete", unidadesPorCompra: 100 });
    expect(item!.compra!.renglones.find((r) => r.id === "r2")).toMatchObject({ unidadCompra: null, unidadesPorCompra: null });
  });

  it("aprobada, Sabi la sigue viendo para marcar lo pedido (sin vencer); Daniel la ve sin botones", async () => {
    sembrar({ respaldoUserId: CAMI });
    responsable("STOCK", SABI);
    // Aunque el plazo de la revisión ya pasó: la aprobada no vence.
    compra("APROBADA", { venceEn: hace(5), notaDaniel: "vieja" });
    const [item] = await deAdmin(SABI, false);
    expect(item).toMatchObject({ tipo: "COMPRA", titulo: "Compra aprobada: hacer el pedido", detalle: "2 para pedir", vencida: false, responsableNombre: "Sabina" });
    expect(item!.compra).toMatchObject({ estado: "APROBADA", soloMirar: false, total: { pesos: 30000, sinCosto: 2 } });
    expect(item!.compra!.renglones.map((r) => [r.id, r.estado])).toEqual([
      ["r3", "PEDIDO"],
      ["r2", "PROPUESTO"],
      ["r1", "PROPUESTO"],
    ]);
    const [deDaniel] = await aprobacionesDe({ workspaceId: WS, userId: DANIEL, respaldoUserId: CAMI, esAdmin: true }, AHORA);
    expect(deDaniel!.compra).toMatchObject({ estado: "APROBADA", soloMirar: true });
    // La ve, pero no le cuenta como «para aprobar» (ni en el número ni en el resumen de Telegram).
    expect(await contarAprobaciones({ workspaceId: WS, userId: DANIEL, respaldoUserId: CAMI, esAdmin: true }, AHORA)).toBe(0);
    expect(await contarAprobaciones({ workspaceId: WS, userId: SABI, respaldoUserId: CAMI, esAdmin: false }, AHORA)).toBe(1);
    expect(await aprobacionesDe({ workspaceId: WS, userId: CAMI, respaldoUserId: CAMI, esAdmin: false }, AHORA)).toEqual([]);
    // No pasa como vencida a Daniel.
    expect(await aprobacionesVencidas(WS, AHORA)).toEqual([]);
  });

  it("sin responsable de Stock, Daniel la puede marcar", async () => {
    sembrar();
    compra("APROBADA");
    const [item] = await deAdmin(DANIEL, true);
    expect(item!.compra).toMatchObject({ estado: "APROBADA", soloMirar: false });
  });

  it("aprobada con todo PEDIDO, RECIBIDO o SACADO ya no aparece", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra("APROBADA");
    B.datos.fotofficePropuestaCompraRenglon.find((r) => r.id === "r1")!.estado = "RECIBIDO";
    B.datos.fotofficePropuestaCompraRenglon.find((r) => r.id === "r2")!.estado = "SACADO";
    expect(await deAdmin(SABI, false)).toEqual([]);
    expect(await deAdmin(DANIEL, true)).toEqual([]);
  });
});
