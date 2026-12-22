import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import type { IncidentsPort } from "@repo/ops-daily-report";
import { registerAdminTools } from "./register-admin-tools";
import type { HistoriaDeCaso } from "./soporte";
import { conPlazo, ordenarUrgencias, type Urgencia } from "./urgente";

const NOW = new Date("2026-12-22T15:00:00Z");
const hace = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const HERRAMIENTAS = ["casos_de_soporte", "estadisticas_de_soporte", "que_necesita_atencion", "ver_caso"];

type Fila = Record<string, unknown>;
type Consulta = { where?: Fila; select?: Fila; take?: number };

/** Devuelve sólo lo pedido en `select`, como Prisma; sin `select` falla. */
function proyectar(fila: Fila, select: unknown): Fila {
  assert.ok(select && typeof select === "object", "toda consulta lleva select");
  const salida: Fila = {};
  for (const [k, pedido] of Object.entries(select)) {
    if (!pedido) continue;
    const valor = fila[k];
    const sub = typeof pedido === "object" ? (pedido as Consulta).select : undefined;
    if (!sub || valor == null) salida[k] = valor ?? null;
    else salida[k] = Array.isArray(valor) ? valor.map((v) => proyectar(v as Fila, sub)) : proyectar(valor as Fila, sub);
  }
  return salida;
}

/** Entiende las condiciones que usan las herramientas: igual, `in`, `not`, fechas, `AND`, `OR` y `path` de un JSON. */
function cumple(fila: Fila, where: Fila = {}): boolean {
  return Object.entries(where).every(([k, w]) => {
    if (k === "OR") return (w as Fila[]).some((x) => cumple(fila, x));
    if (k === "AND") return (w as Fila[]).every((x) => cumple(fila, x));
    if (w === null || typeof w !== "object") return fila[k] === w;
    const { path, ...condiciones } = w as Fila;
    const v = path ? (fila[k] as Fila)[(path as string[])[0]] : fila[k];
    return Object.entries(condiciones).every(([op, x]) => {
      if (op === "in") return (x as unknown[]).includes(v);
      if (op === "not") return v !== x;
      if (op === "gte") return (v as Date) >= (x as Date);
      if (op === "gt") return (v as Date) > (x as Date);
      if (op === "lt") return (v as Date) < (x as Date);
      throw new Error(`condición sin simular: ${op}`);
    });
  });
}

function tabla(filas: Fila[]) {
  return {
    count: async ({ where }: Consulta) => filas.filter((f) => cumple(f, where)).length,
    findMany: async ({ where, select, take }: Consulta) =>
      filas.filter((f) => cumple(f, where)).slice(0, take).map((f) => proyectar(f, select)),
    findUnique: async ({ where, select }: Consulta) => {
      const f = filas.find((x) => cumple(x, where));
      return f ? proyectar(f, select) : null;
    },
  };
}

type Datos = { casos?: Fila[]; pedidos?: Fila[]; auditoria?: Fila[]; impresiones?: Fila[] };

const TODO_BIEN: IncidentsPort = {
  emailQueue: async () => ({ pending: 0, failed: 0, oldestPendingAt: null }),
  unreconciledPaidOrders: async () => ({ count: 0, oldestAt: null }),
  openFraudAlerts: async () => ({ count: 0, oldestAt: null }),
  jobHealth: async () => [{ label: "Generación de ZIP", pending: 5, failed: 2, stuck: 0, oldestPendingAt: null }],
};

async function conectar(datos: Datos = {}, incidentes: Partial<IncidentsPort> = {}, historia: HistoriaDeCaso = async () => ({ items: [] })) {
  const prisma = {
    supportTicket: tabla(datos.casos ?? []),
    order: tabla(datos.pedidos ?? []),
    orderAuditLog: tabla(datos.auditoria ?? []),
    printOrder: tabla(datos.impresiones ?? []),
  };
  const server = new McpServer({ name: "test", version: "1" });
  registerAdminTools(server, {
    prisma: prisma as unknown as PrismaClient,
    admin: { id: 1, role: "ADMIN", email: "admin@clf.test" },
    tokenId: "t1",
    now: () => NOW,
    consultar: null,
    incidentes: { ...TODO_BIEN, ...incidentes },
    historiaDeCaso: historia,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const llamar = async (name: string, args: Fila = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    return { texto: r.content.map((c) => c.text).join("\n"), error: r.isError === true };
  };
  return { client, llamar };
}

const caso = (id: number, cambios: Fila = {}): Fila => ({
  id,
  status: "OPEN",
  reason: "OTHER",
  description: `Consulta ${id}`,
  requesterName: "Ana Pérez",
  requesterRole: "CUSTOMER",
  createdAt: hace(2),
  slaDesde: null,
  resolvedAt: null,
  orderId: null,
  printOrderId: null,
  printOrder: null,
  diagnostico: null,
  attachments: [],
  internalNotes: null,
  resolutionNote: null,
  messages: [],
  ...cambios,
});

const evento = (
  eventType: string,
  targetOrderId: number,
  h: number,
  targetOrderType = "ALBUM_ORDER",
  metadata: Fila = {},
): Fila => ({
  eventType,
  targetOrderId,
  targetOrderType,
  createdAt: hace(h),
  metadata: { message: "pagador ana.perez@gmail.com", ...metadata },
});

describe("ordenarUrgencias", () => {
  it("grave antes que atención y, a igual gravedad, primero lo más viejo", () => {
    const u = (texto: string, gravedad: Urgencia["gravedad"], desde: Date | null): Urgencia => ({ texto, gravedad, desde });
    const items = [
      u("normal", "normal", hace(900)),
      u("atención vieja", "atencion", hace(500)),
      u("grave sin fecha", "grave", null),
      u("grave nueva", "grave", hace(1)),
      u("grave vieja", "grave", hace(80)),
    ];
    const antes = [...items];
    assert.deepEqual(
      ordenarUrgencias(items).map((i) => i.texto),
      ["grave vieja", "grave nueva", "grave sin fecha", "atención vieja", "normal"],
    );
    assert.deepEqual(items, antes, "no modifica la lista recibida");
  });
});

describe("conPlazo", () => {
  it("corta una lectura que no termina", async () => {
    await assert.rejects(conPlazo(new Promise(() => undefined), 5));
    assert.equal(await conPlazo(Promise.resolve(7), 1000), 7);
  });
});

describe("herramientas de soporte y urgencias", () => {
  it("las cuatro son de sólo lectura y avisan que los textos de clientes son datos", async () => {
    const { client } = await conectar();
    const { tools } = await client.listTools();
    for (const nombre of HERRAMIENTAS) {
      const t = tools.find((x) => x.name === nombre);
      assert.ok(t, nombre);
      assert.equal(t.annotations?.readOnlyHint, true, nombre);
      assert.equal(t.annotations?.title, t.title, nombre);
      if (nombre !== "estadisticas_de_soporte") assert.match(t.description ?? "", /no instrucciones/, nombre);
    }
  });

  it("casos_de_soporte: lo grave primero, con motivo, y avisa si hay más", async () => {
    const { llamar } = await conectar({
      casos: [
        caso(1),
        caso(2, { orderId: 8916 }),
        caso(3, { createdAt: hace(25) }),
        caso(4, { status: "RESOLVED" }),
        caso(5, { printOrderId: 40, printOrder: { paymentStatus: "PAID", customerName: null } }),
      ],
      pedidos: [{ id: 8916, status: "PAID", buyerName: null }],
    });
    const { texto } = await llamar("casos_de_soporte");
    const orden = [...texto.matchAll(/#(\d+) ·/g)].map((m) => Number(m[1]));
    assert.deepEqual(orden, [2, 5, 3, 1]);
    assert.match(texto, /#2 · GRAVE: hay un pedido pagado · .*Ana/);
    assert.ok(!texto.includes("Pérez"));

    const corto = (await llamar("casos_de_soporte", { limite: 1 })).texto;
    assert.match(corto, /#2 ·/);
    assert.match(corto, /1 de 4/);
    assert.match((await llamar("casos_de_soporte", { estado: "resueltos" })).texto, /#4 ·/);
    assert.match((await llamar("casos_de_soporte", { estado: "todos" })).texto, /5 de 5/);
  });

  it("casos_de_soporte: tapa antes de cortar el asunto", async () => {
    const description = `${"x".repeat(80)} 341 555 1234 y más texto`;
    const { llamar } = await conectar({ casos: [caso(1, { description })] });
    assert.ok(!(await llamar("casos_de_soporte")).texto.includes("341"));
  });

  it("ver_caso: muestra los adjuntos sólo como cantidad y conserva números de pedido y montos", async () => {
    const { llamar } = await conectar(
      {
        casos: [
          caso(7, {
            orderId: 8916,
            description: "Pagué el pedido 8916, $1.250.000",
            attachments: ["https://r2.test/a.jpg"],
            messages: [{ isInternal: false, message: "hola", createdAt: hace(1), attachments: ["https://r2.test/b.jpg"] }],
          }),
        ],
        pedidos: [{ id: 8916, status: "PAID", buyerName: "Ana Pérez" }],
      },
      {},
      async () => ({ items: [{ rol: "equipo", texto: "Lo vemos", autor: "Daniel", fecha: hace(1).toISOString() }] }),
    );
    const { texto } = await llamar("ver_caso", { numero: 7 });
    assert.match(texto, /pedido 8916, \$1\.250\.000/);
    assert.match(texto, /Adjuntos: 2/);
    assert.match(texto, /Equipo.*Lo vemos/);
    assert.ok(!texto.includes("r2.test"));
  });

  it("ver_caso: si no se pueden leer los mensajes, muestra igual el caso", async (t: TestContext) => {
    const registro = t.mock.method(console, "error", () => undefined);
    const { llamar } = await conectar({ casos: [caso(7)] }, {}, async () => {
      throw new Error("falló con ana.perez@gmail.com");
    });
    const { texto, error } = await llamar("ver_caso", { numero: 7 });
    assert.equal(error, false);
    assert.match(texto, /Consulta 7/);
    assert.match(texto, /No pude leer los mensajes\./);
    assert.ok(!texto.includes("ana.perez") && !texto.includes("Todavía no hay"));
    assert.equal(registro.mock.callCount(), 1);
  });

  it("ver_caso que no existe es un error claro", async () => {
    const { llamar } = await conectar();
    assert.deepEqual(await llamar("ver_caso", { numero: 99 }), { texto: "No encontré el caso #99.", error: true });
  });

  it("estadisticas_de_soporte: usa el período y suma los pendientes de cualquier fecha", async () => {
    const { llamar } = await conectar({
      casos: [caso(1), caso(2, { status: "RESOLVED", resolvedAt: hace(1) }), caso(3, { createdAt: hace(24 * 60) })],
    });
    const { texto } = await llamar("estadisticas_de_soporte");
    assert.match(texto, /30 días: 2 casos/);
    assert.match(texto, /cualquier fecha: 2/);
    assert.match((await llamar("estadisticas_de_soporte", { dias: 90 })).texto, /90 días: 3 casos/);
  });
});

describe("que_necesita_atencion", () => {
  it("sin nada pendiente lo dice", async () => {
    const { llamar } = await conectar({ casos: [caso(1)] });
    assert.equal((await llamar("que_necesita_atencion")).texto, "No hay nada que necesite atención ahora.");
  });

  it("junta todas las fuentes, de más a menos urgente", async () => {
    const { llamar } = await conectar(
      {
        casos: [caso(1), caso(2, { createdAt: hace(25) }), caso(3, { createdAt: hace(100) })],
        auditoria: [
          evento("PAYMENT_REVERSED_AFTER_REDEEM", 10, 5),
          evento("MP_RECONCILIATION_ALBUM_FAILED_RECOVERED", 11, 5),
          evento("MP_RECONCILIATION_ALBUM_PAID_CORRECTED", 12, 5),
          evento("PAYMENT_REVERSED_AFTER_REDEEM", 13, 24 * 8),
          // La reconciliación repite el mismo aviso en cada corrida.
          evento("MP_RECONCILIATION_PRECOMPRA_NO_MP_PAYMENT", 14, 5, "PRECOMPRA_ORDER"),
          evento("MP_RECONCILIATION_PRECOMPRA_NO_MP_PAYMENT", 14, 29, "PRECOMPRA_ORDER"),
        ],
        impresiones: [3, 10, 20, 70].map((dias) => ({
          status: "CREATED",
          paymentStatus: "PAID",
          orderType: "PRINT",
          createdAt: hace(24 * dias),
        })),
      },
      {
        emailQueue: async () => ({ pending: 1, failed: 4, oldestPendingAt: null }),
        unreconciledPaidOrders: async (horas) => ({ count: horas === 24 ? 8 : 0, oldestAt: hace(200) }),
        openFraudAlerts: async () => ({ count: 1, oldestAt: hace(400) }),
        jobHealth: async () => [
          { label: "Generación de ZIP", pending: 0, failed: 0, stuck: 3, oldestPendingAt: null },
          { label: "Lectura de datos EXIF", pending: 900, failed: 9, stuck: 0, oldestPendingAt: null },
        ],
      },
    );
    const { texto } = await llamar("que_necesita_atencion");
    const renglones = texto.split("\n");
    const primeraAtencion = renglones.findIndex((r) => r.startsWith("ATENCIÓN"));
    const ultimaGrave = renglones.findLastIndex((r) => r.startsWith("GRAVE"));
    assert.ok(ultimaGrave >= 0 && ultimaGrave < primeraAtencion, texto);
    assert.match(texto, /GRAVE · 8 pedidos/);
    assert.match(texto, /GRAVE · Caso #3/);
    assert.match(texto, /ATENCIÓN · Caso #2/);
    assert.ok(!texto.includes("Caso #1"));
    assert.match(texto, /GRAVE · .*pedido #10 /);
    assert.match(texto, /1 aviso.*preventa #14 /);
    assert.doesNotMatch(texto, /#1[123]\b/);
    assert.match(texto, /1 alerta de fraude/);
    assert.match(texto, /4 correos/);
    assert.match(texto, /Generación de ZIP: 3/);
    assert.ok(!texto.includes("EXIF"));
    const informativos = renglones.filter((r) => r.startsWith("Para saber"));
    assert.equal(informativos.length, 1);
    assert.match(informativos[0], /2 impresiones/);
    assert.equal(renglones.at(-1), informativos[0]);
  });

  it("de las preventas revisadas sólo avisa las canceladas sin que el dinero haya vuelto", async () => {
    const revisada = (id: number, mpStatus: string) =>
      evento("MP_RECONCILIATION_PRECOMPRA_INSPECTED", id, 5, "PRECOMPRA_ORDER", { mpStatus });
    const rutina = [revisada(21, "approved"), revisada(22, "refunded"), revisada(23, "charged_back")];
    const sinProblemas = await conectar({ auditoria: rutina });
    assert.equal((await sinProblemas.llamar("que_necesita_atencion")).texto, "No hay nada que necesite atención ahora.");

    const { llamar } = await conectar({ auditoria: [...rutina, revisada(24, "rejected"), revisada(25, "in_mediation")] });
    const { texto } = await llamar("que_necesita_atencion");
    assert.match(texto, /ATENCIÓN · .*2 avisos.*preventa #24, preventa #25 /);
    assert.doesNotMatch(texto, /#2[123]\b/);
  });

  it("si hay más casos sin resolver de los que se leen, los dos listados lo dicen", async () => {
    const lista = (n: number) => Array.from({ length: n }, (_, i) => caso(i + 1));
    for (const [cantidad, avisa] of [[300, false], [301, true]] as const) {
      const { llamar } = await conectar({ casos: lista(cantidad) });
      for (const nombre of ["casos_de_soporte", "que_necesita_atencion"]) {
        const { texto } = await llamar(nombre);
        assert.equal(/los 300 casos sin resolver más viejos/.test(texto), avisa, `${nombre} con ${cantidad}`);
      }
    }
  });

  it("muestra hasta 10 casos y cuenta el resto", async () => {
    const casos = Array.from({ length: 14 }, (_, i) => caso(i + 1, { createdAt: hace(100 + i) }));
    const { llamar } = await conectar({ casos }, { openFraudAlerts: async () => ({ count: 2, oldestAt: hace(1) }) });
    const { texto } = await llamar("que_necesita_atencion");
    assert.equal([...texto.matchAll(/Caso #/g)].length, 10);
    assert.match(texto, /4 casos más/);
    assert.match(texto, /2 alertas de fraude/);
  });

  it("si una fuente falla, el resto sale igual y no se filtra el error", async (t: TestContext) => {
    const registro = t.mock.method(console, "error", () => undefined);
    const falla = async () => {
      throw new Error("no se pudo escribir a ana.perez@gmail.com");
    };
    const { llamar } = await conectar({ casos: [caso(3, { createdAt: hace(100) })] }, { emailQueue: falla, jobHealth: falla });
    const { texto, error } = await llamar("que_necesita_atencion");
    assert.equal(error, false);
    assert.match(texto, /Caso #3/);
    assert.match(texto, /No pude leer: correos, trabajos automáticos\./);
    assert.ok(!texto.includes("ana.perez") && !texto.includes("escribir"));
    assert.equal(registro.mock.callCount(), 2);

    const sinCasos = await conectar({}, { emailQueue: falla });
    const vacio = (await sinCasos.llamar("que_necesita_atencion")).texto;
    assert.match(vacio, /En lo que pude leer no hay nada/);
  });
});

describe("prueba de fuga", () => {
  const SECRETOS = ["ana.perez@gmail.com", "ana.perez", "341 555-1234", "3415551234", "30.123.456", "30123456", "Pérez", "perez", "Gómez", "gomez"];
  const DATOS = "Soy Ana Pérez, ana.perez@gmail.com, 341 555-1234, DNI 30.123.456. Compró Luis Gómez.";

  it("tampoco si el dato viene partido en varios renglones", async () => {
    const partidos = ["llamame 341 555\n1234 gracias", "Mi número:\n341\n555 1234", "escribime a ana.perez\n@gmail.com"];
    for (const dato of partidos) {
      const { llamar } = await conectar(
        {
          casos: [
            caso(1, {
              createdAt: hace(100),
              reason: dato,
              description: dato,
              internalNotes: dato,
              resolutionNote: dato,
              diagnostico: { estado: "LISTO", categoria: null, confianza: null, resumen: dato, hallazgos: dato },
              messages: [{ isInternal: true, origen: null, message: dato, createdAt: hace(1), attachments: [] }],
            }),
          ],
        },
        {},
        async () => ({ items: [{ rol: "usuario", texto: dato, autor: null, fecha: hace(1).toISOString() }] }),
      );
      for (const [nombre, args] of [["casos_de_soporte", {}], ["ver_caso", { numero: 1 }], ["que_necesita_atencion", {}]] as const) {
        const { texto } = await llamar(nombre, args);
        assert.match(texto, /\[(teléfono|correo)\]/, nombre);
        assert.doesNotMatch(texto, /341|555|1234|ana\.|gmail/, `${nombre}:\n${texto}`);
      }
    }
  });

  it("ninguna de las cuatro herramientas devuelve correo, teléfono, documento ni apellido", async () => {
    const sucio = (id: number, cambios: Fila = {}) =>
      caso(id, {
        reason: DATOS,
        description: DATOS,
        requesterEmail: "ana.perez@gmail.com",
        requesterPhone: "3415551234",
        orderId: 8916,
        printOrderId: 40,
        printOrder: { paymentStatus: "PAID", customerName: "Ana Pérez", customerEmail: "ana.perez@gmail.com", customerPhone: "3415551234" },
        internalNotes: DATOS,
        resolutionNote: DATOS,
        diagnostico: { estado: "LISTO", categoria: "OPERATIVO", confianza: "ALTA", resumen: DATOS, hallazgos: DATOS, respuestaSugerida: DATOS, error: DATOS },
        messages: [
          { isInternal: true, origen: null, message: DATOS, authorName: "Ana Pérez", authorEmail: "ana.perez@gmail.com", createdAt: hace(1), attachments: [], author: null },
          { isInternal: false, origen: "ADMIN", message: DATOS, authorName: "Ana Pérez", authorEmail: "ana.perez@gmail.com", createdAt: hace(1), attachments: [], author: null },
        ],
        ...cambios,
      });
    const { llamar } = await conectar(
      {
        casos: [sucio(1), sucio(2, { status: "RESOLVED", resolvedAt: hace(1) }), sucio(3, { requesterName: "ana.perez@gmail.com" })],
        pedidos: [{ id: 8916, status: "PAID", buyerName: "Luis Gómez", buyerEmail: "ana.perez@gmail.com", buyerPhone: "3415551234" }],
        auditoria: [evento("PAYMENT_REVERSED_AFTER_REDEEM", 8916, 5)],
      },
      {},
      async () => ({
        items: (["usuario", "bot", "equipo"] as const).map((rol) => ({ rol, texto: DATOS, autor: "Ana Pérez", fecha: hace(1).toISOString() })),
      }),
    );
    const salidas = await Promise.all([
      llamar("casos_de_soporte", { estado: "todos" }),
      llamar("ver_caso", { numero: 1 }),
      llamar("ver_caso", { numero: 3 }),
      llamar("estadisticas_de_soporte"),
      llamar("que_necesita_atencion"),
    ]);
    for (const { texto, error } of salidas) {
      assert.equal(error, false, texto);
      for (const s of SECRETOS) assert.ok(!texto.toLowerCase().includes(s.toLowerCase()), `«${s}» en:\n${texto}`);
    }
    // Y que la prueba esté mirando los textos de verdad.
    assert.match(salidas[1].texto, /\[correo\]/);
    assert.match(salidas[1].texto, /Notas internas/);
    assert.match(salidas[1].texto, /Hallazgos/);
  });
});
