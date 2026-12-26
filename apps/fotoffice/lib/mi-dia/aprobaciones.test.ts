import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La base en memoria tipa sus tablas como unknown: lo que estas pruebas usan de ellas.
type Modelo = { updateMany(a: unknown): Promise<unknown>; findFirst(a: unknown): Promise<unknown> };

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: {} }));

const { aprobacionesDe, contarAprobaciones } = await import("./aprobaciones");
const { estaVencida, venceLaAprobacion } = await import("./aprobaciones-puro");
const { cargarMiDia } = await import("./datos");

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
const de = (userId: number) => aprobacionesDe({ workspaceId: WS, userId, respaldoUserId: DANIEL }, AHORA);
const ids = async (userId: number) => (await de(userId)).map((i) => i.id);

beforeEach(() => {
  B.vaciar();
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
