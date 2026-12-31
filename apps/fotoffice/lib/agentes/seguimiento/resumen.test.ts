import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));

const { mandarResumenSemanal, tasaDeCierre, textoDelResumen } = await import("./resumen");
const { escribirCanal, CLAVE_CANAL_AGENTES, VARIABLE_TOKEN_AGENTES } = await import("../canal-reglas");

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const WS = "ws-1";
const DUENO = 1;
const SABI = 40;
const CAMI = 20;
const ar = (s: string) => new Date(`${s}-03:00`);
// Lunes 4/1/2027; la semana del resumen va del lunes 28/12 al domingo 3/1.
const LUNES = ar("2027-01-04T09:00:00");

let enviados: { chat_id: string; text: string }[] = [];
let falla = false;
const telegram = {
  fetch: (async (_url: unknown, init: RequestInit) => {
    if (falla) return Response.json({ ok: false, error_code: 400, description: "no" }, { status: 400 });
    enviados.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true, result: { message_id: 100 + enviados.length } });
  }) as unknown as typeof fetch,
};
const mandar = (ahora = LUNES) => mandarResumenSemanal(WS, ahora, { telegram });

function sembrarEquipo() {
  for (const [userId, name, role] of [[DUENO, "Daniel Cuart", "WORKSPACE_OWNER"], [SABI, "Sabina Gómez", "STAFF"], [CAMI, "Camila Pérez", "STAFF"]] as const) {
    B.agregar("workspaceMembership", { id: `m${userId}`, workspaceId: WS, userId, role });
    B.agregar("user", { id: userId, name, email: `u${userId}@ejemplo.com` });
  }
  // El agente encendido: agentes vigentes y su responsable de SEGUIMIENTO (Ruling 21).
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00Z"), respaldoUserId: DUENO, agentesEncendido: true });
  B.agregar("fotofficeAgenteResponsable", { id: "r-seg", workspaceId: WS, agente: "SEGUIMIENTO", userId: SABI, plazoHoras: null });
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
}

function consulta(leadId: string, vendedoraUserId: number | null, status = "NEW") {
  B.agregar("serviceSalesLead", { id: leadId, workspaceId: WS, name: leadId, status });
  B.agregar("fotofficeConsulta", { id: `c-${leadId}`, workspaceId: WS, leadId, clientId: `cl-${leadId}`, vendedoraUserId });
}
const seguimiento = (id: string, duenaUserId: number, resueltaEn: Date, estado = "ENVIADA") =>
  B.agregar("fotofficeSeguimiento", { id, workspaceId: WS, consultaLeadId: "x", versionId: id, duenaUserId, estado, resueltaEn });
const recorrido = (leadId: string, outcome: "GANADA" | "PERDIDA", closedAt: Date, kind = "VENTA") =>
  B.agregar("fotofficeJourney", { id: `j-${leadId}-${outcome}-${kind}`, workspaceId: WS, kind, subjectType: "CAPTACION", subjectId: leadId, outcome, closedAt });

function presupuesto(id: string, leadId: string, status: string, totals: unknown, createdAt = ar("2026-12-10T10:00:00")) {
  B.agregar("fotofficePresupuesto", { id, workspaceId: WS, consultaLeadId: leadId, status, currentVersionId: `v-${id}`, createdAt });
  B.agregar("fotofficePresupuestoVersion", { id: `v-${id}`, workspaceId: WS, presupuestoId: id, number: 1, totals });
}

beforeEach(() => {
  B.vaciar();
  enviados = [];
  falla = false;
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv(VARIABLE_TOKEN_AGENTES, TOKEN);
});
afterEach(() => vi.unstubAllEnvs());

describe("tasaDeCierre", () => {
  it("ganadas sobre cerradas; «—» sin cerradas", () => {
    expect(tasaDeCierre(3, 2)).toBe("60 %");
    expect(tasaDeCierre(2, 1)).toBe("67 %");
    expect(tasaDeCierre(0, 4)).toBe("0 %");
    expect(tasaDeCierre(0, 0)).toBe("—");
  });
});

describe("textoDelResumen", () => {
  it("una línea por vendedora, el dinero abierto y las consultas sin dueña", () => {
    const t = textoDelResumen({
      semana: "del 28/12 al 03/01",
      filas: [
        { nombre: "Camila <3", consultas: 2, seguidos: 0, ganadas: 0, perdidas: 0 },
        { nombre: "Sabina Gómez", consultas: 5, seguidos: 4, ganadas: 3, perdidas: 2 },
      ],
      abiertoArs: 4_373_147,
      sinDuena: 12,
    });
    const lineas = t.split("\n");
    expect(t).toContain("del 28/12 al 03/01");
    expect(lineas).toContain("<b>Camila &lt;3</b>: consultas 2 · seguidos 0 · ganadas 0 · perdidas 0 · tasa —");
    expect(lineas).toContain("<b>Sabina Gómez</b>: consultas 5 · seguidos 4 · ganadas 3 · perdidas 2 · tasa 60 %");
    expect(lineas).toContain("Dinero en presupuestos abiertos: $4.373.147");
    expect(lineas).toContain("Consultas sin dueña: 12");
    expect(t).not.toContain("sin movimiento");
  });

  it("sin nada que contar: resumen corto", () => {
    expect(textoDelResumen({ semana: "del 28/12 al 03/01", filas: [], abiertoArs: 0, sinDuena: 0 })).toContain("Semana sin movimiento");
  });
});

describe("mandarResumenSemanal", () => {
  it("un lunes manda una vez a Daniel; la segunda llamada del mismo lunes no manda", async () => {
    sembrarEquipo();
    expect(await mandar()).toBe(true);
    expect(await mandar(ar("2027-01-04T09:15:00"))).toBe(false);
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ chat_id: "555", text: expect.stringContaining("Semana sin movimiento") });
    expect(B.datos.fotofficeAgenteMensaje).toMatchObject([{ workspaceId: WS, agente: "SEGUIMIENTO", refId: "resumen-2027-01-04", chatId: "555" }]);
  });

  it("con los agentes vigentes pero sin responsable de SEGUIMIENTO no manda el resumen", async () => {
    sembrarEquipo();
    B.datos.fotofficeAgenteResponsable.length = 0;
    expect(await mandar()).toBe(false);
    expect(enviados).toHaveLength(0);
    expect(B.datos.fotofficeAgenteMensaje).toHaveLength(0);
  });

  it("el lunes siguiente vuelve a mandar", async () => {
    sembrarEquipo();
    expect(await mandar()).toBe(true);
    expect(await mandar(ar("2027-01-11T09:00:00"))).toBe(true);
    expect(enviados).toHaveLength(2);
  });

  it("dos corridas a la vez mandan una sola", async () => {
    sembrarEquipo();
    expect((await Promise.all([mandar(), mandar()])).sort()).toEqual([false, true]);
    expect(enviados).toHaveLength(1);
  });

  it("el lunes espera al horario de avisos: 07:59 no manda, 08:00 sí", async () => {
    sembrarEquipo();
    expect(await mandar(ar("2027-01-04T07:59:00"))).toBe(false);
    expect(B.datos.fotofficeAgenteMensaje).toHaveLength(0);
    expect(await mandar(ar("2027-01-04T08:00:00"))).toBe(true);
  });

  it("los vencidos sin aceptar, sin rechazar y sin pedido siguen siendo dinero abierto", async () => {
    sembrarEquipo();
    consulta("s1", SABI, "QUOTED");
    consulta("s2", SABI, "QUOTED");
    presupuesto("p1", "s1", "VENCIDO", { total: 250_000 });
    presupuesto("p2", "s2", "VENCIDO", { total: 900_000 });
    B.agregar("fotofficePedido", { id: "ped", workspaceId: WS, presupuestoId: "p2" });
    await mandar();
    expect(enviados[0]!.text.split("\n")).toContain("Dinero en presupuestos abiertos: $250.000");
  });

  it("manda el presupuesto más reciente de la consulta: si está cerrado o con pedido, el viejo no suma", async () => {
    sembrarEquipo();
    for (const [lead, estado] of [["s1", "ACEPTADO"], ["s2", "RECHAZADO"], ["s3", "ENVIADO"], ["s4", "BORRADOR"]] as const) {
      consulta(lead, SABI, "QUOTED");
      presupuesto(`viejo-${lead}`, lead, "ENVIADO", { total: 100_000 }, ar("2026-12-01T10:00:00"));
      presupuesto(`nuevo-${lead}`, lead, estado, { total: 700_000 });
    }
    B.agregar("fotofficePedido", { id: "ped", workspaceId: WS, presupuestoId: "nuevo-s3" });
    await mandar();
    expect(enviados[0]!.text.split("\n")).toContain("Dinero en presupuestos abiertos: $0");
  });

  it("un martes no manda, y el día se mira en hora argentina", async () => {
    sembrarEquipo();
    expect(await mandar(ar("2027-01-05T09:00:00"))).toBe(false);
    // Domingo a la noche en Argentina, ya lunes en UTC.
    expect(await mandar(ar("2027-01-03T23:00:00"))).toBe(false);
    expect(enviados).toHaveLength(0);
  });

  it("si Telegram falla, no queda anotado y la corrida siguiente lo manda", async () => {
    sembrarEquipo();
    falla = true;
    expect(await mandar()).toBe(false);
    expect(B.datos.fotofficeAgenteMensaje).toHaveLength(0);
    falla = false;
    expect(await mandar()).toBe(true);
  });

  it("sin chat de Daniel no manda ni anota", async () => {
    sembrarEquipo();
    vi.stubEnv(VARIABLE_TOKEN_AGENTES, "");
    expect(await mandar()).toBe(false);
    expect(B.datos.fotofficeAgenteMensaje).toHaveLength(0);
  });

  it("cuenta por vendedora lo de la semana pasada, el dinero abierto y las sin dueña", async () => {
    sembrarEquipo();
    // Sabina: 2 abiertas, 1 ganada y 1 perdida en la semana.
    consulta("s1", SABI);
    consulta("s2", SABI, "QUOTED");
    consulta("s3", SABI, "WON");
    consulta("s4", SABI, "LOST");
    recorrido("s3", "GANADA", ar("2026-12-28T00:00:00"));
    recorrido("s4", "PERDIDA", ar("2027-01-03T23:59:00"));
    // Fuera de la semana o de otra clase: no cuentan.
    recorrido("s1", "GANADA", ar("2026-12-27T23:59:00"));
    recorrido("s2", "PERDIDA", ar("2027-01-04T00:00:00"));
    recorrido("s2", "GANADA", ar("2026-12-30T10:00:00"), "TRABAJO");
    seguimiento("f1", SABI, ar("2026-12-29T10:00:00"));
    seguimiento("f2", SABI, ar("2027-01-03T10:00:00"));
    seguimiento("f3", SABI, ar("2026-12-20T10:00:00"));
    seguimiento("f4", SABI, ar("2026-12-30T10:00:00"), "DESCARTADA");
    // Camila: sólo un seguimiento en la semana.
    seguimiento("f5", CAMI, ar("2026-12-30T10:00:00"));
    // Sin dueña: una sin nadie y otra a nombre del dueño. La cerrada no cuenta.
    consulta("n1", null);
    consulta("n2", DUENO);
    consulta("n3", null, "LOST");

    // Con opciones: la más elegida (no el total de arriba).
    presupuesto("p1", "s1", "ENVIADO", {
      total: 1,
      alternativas: [
        { id: "a", nombre: "Uno", descripcion: null, masElegida: false, totales: { total: 900_000 } },
        { id: "b", nombre: "Dos", descripcion: null, masElegida: true, totales: { total: 3_000_000 } },
      ],
    });
    // Sin opciones: el total. De la consulta s2 cuenta sólo el presupuesto más reciente.
    presupuesto("p2", "s2", "VISTO", { total: 1_373_147 }, ar("2026-12-12T10:00:00"));
    presupuesto("p3", "s2", "ENVIADO", { total: 500_000 }, ar("2026-12-01T10:00:00"));
    presupuesto("p4", "n1", "BORRADOR", { total: 700_000 });
    presupuesto("p5", "s3", "ENVIADO", { total: 800_000 });
    presupuesto("p6", "n2", "ENVIADO", { total: 600_000 });
    B.agregar("fotofficePedido", { id: "ped", workspaceId: WS, presupuestoId: "p6" });

    expect(await mandar()).toBe(true);
    const lineas = enviados[0]!.text.split("\n");
    const filas = lineas.filter((l) => l.startsWith("<b>") && l.includes("consultas"));
    expect(filas).toEqual([
      "<b>Camila Pérez</b>: consultas 0 · seguidos 1 · ganadas 0 · perdidas 0 · tasa —",
      "<b>Sabina Gómez</b>: consultas 2 · seguidos 2 · ganadas 1 · perdidas 1 · tasa 50 %",
    ]);
    expect(lineas).toContain("Dinero en presupuestos abiertos: $4.373.147");
    expect(lineas).toContain("Consultas sin dueña: 2");
    expect(enviados[0]!.text).toContain("del 28/12 al 03/01");
  });
});
