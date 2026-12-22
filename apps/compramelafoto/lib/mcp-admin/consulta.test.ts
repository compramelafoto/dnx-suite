import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Prisma, type PrismaClient } from "@prisma/client";
import {
  consultarCon,
  consultarDesdeEntorno,
  crearConsultar,
  limpiarSql,
  normalizarFila,
  type ClienteConsulta,
  type Consultar,
} from "./consulta";
import type { Fila } from "./prisma-falso";
import { registerAdminTools } from "./register-admin-tools";
import { VISTAS } from "./vistas";

const VARIABLE = "CLF_ADMIN_MCP_RO_DATABASE_URL";
const previa = process.env[VARIABLE];
const registros: unknown[][] = [];
beforeEach(() => {
  registros.length = 0;
  const anotar = (...a: unknown[]) => void registros.push(a);
  mock.method(console, "info", anotar);
  mock.method(console, "error", anotar);
});
afterEach(() => {
  mock.restoreAll();
  if (previa === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = previa;
});

const USUARIO = "SELECT current_user = 'clf_consulta_ro' AND session_user = 'clf_consulta_ro' AS correcto";
const LIBERAR = "SELECT pg_advisory_unlock_all()";

/** Anota lo que se ejecuta dentro de cada transacción. */
function clienteFalso(respuesta: Fila[] | Error, fallaAlLiberar?: Error, usuario: Fila[] = [{ correcto: true }]) {
  const transacciones: string[][] = [];
  const cliente: ClienteConsulta = {
    async $transaction(fn) {
      const sentencias: string[] = [];
      transacciones.push(sentencias);
      return fn({
        $executeRawUnsafe: async (sql: string) => {
          sentencias.push(sql);
          if (fallaAlLiberar && sql === LIBERAR) throw fallaAlLiberar;
          return 0;
        },
        $queryRawUnsafe: async <T,>(sql: string) => {
          sentencias.push(sql);
          if (sql === USUARIO) return usuario as T;
          if (respuesta instanceof Error) throw respuesta;
          return respuesta as T;
        },
      });
    },
  };
  return { cliente, transacciones };
}

const errorSql = (code: string, message: string) =>
  Object.assign(new Error("\nInvalid `prisma.$queryRawUnsafe()` invocation:\n\n\nRaw query failed."), {
    code: "P2010",
    meta: { code, message },
  });
const filas = (n: number): Fila[] => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

describe("limpiarSql", () => {
  it("saca el punto y coma final, espacios y un comentario después", () => {
    assert.equal(limpiarSql("select 1;  "), "select 1");
    assert.equal(limpiarSql("\n select 1 ;; \n"), "select 1");
    assert.equal(limpiarSql("select 1; -- total"), "select 1");
  });

  it("no toca lo que está en el medio ni dentro de un texto", () => {
    assert.equal(limpiarSql("select 1 -- total"), "select 1 -- total");
    assert.equal(limpiarSql("select 1; select 2"), "select 1; select 2");
    assert.equal(limpiarSql("select ';--'"), "select ';--'");
  });
});

describe("normalizarFila", () => {
  it("BigInt y Decimal a número, fechas a texto", () => {
    assert.deepEqual(normalizarFila({ a: 5n }), { a: 5 });
    assert.deepEqual(
      normalizarFila({ d: new Prisma.Decimal("12.5"), f: new Date("2026-12-22T09:05:30Z"), n: null, t: "x", b: true }),
      { d: 12.5, f: "2026-12-22 09:05", n: null, t: "x", b: true },
    );
  });

  it("también dentro de listas y objetos, y sin perder cifras en un número enorme", () => {
    assert.deepEqual(normalizarFila({ l: [1n, new Prisma.Decimal(2)], o: { x: 3n } }), { l: [1, 2], o: { x: 3 } });
    assert.deepEqual(normalizarFila({ g: 9007199254740993n }), { g: "9007199254740993" });
  });
});

describe("consultarCon", () => {
  it("todo va en una transacción de sólo lectura, con tope de tiempo y de filas", async () => {
    const { cliente, transacciones } = clienteFalso([{ n: 5n }]);
    assert.deepEqual(await consultarCon(cliente)("select count(id) as n from clf_consulta.pedidos -- hoy ;"), {
      filas: [{ n: 5 }],
      truncado: false,
    });
    assert.deepEqual(transacciones, [
      [
        "SET TRANSACTION READ ONLY",
        "SET LOCAL statement_timeout = '10s'",
        USUARIO,
        "SAVEPOINT consulta",
        "SELECT * FROM (\nselect count(id) as n from clf_consulta.pedidos -- hoy\n) AS q LIMIT 201",
        "ROLLBACK TO SAVEPOINT consulta",
        LIBERAR,
      ],
    ]);
  });

  it("con otro usuario de la base no ejecuta nada y no lo muestra", async () => {
    for (const usuario of [[{ correcto: false }], [{ correcto: null }], []]) {
      registros.length = 0;
      const { cliente, transacciones } = clienteFalso([{ n: 1 }], undefined, usuario);
      const r = await (await conectar(consultarCon(cliente))).llamar("consultar", PEDIDO);
      assert.deepEqual(r, { texto: "La consulta libre no está bien configurada", error: true });
      assert.equal(transacciones[0].at(-1), USUARIO);
      const errores = registros.filter(([que]) => String(que).includes("CLF_ADMIN_MCP_RO_DATABASE_URL"));
      assert.equal(errores.length, 1);
      assert.match(String(errores[0]), /no entra como clf_consulta_ro/);
    }
  });

  it("200 filas entran enteras; con 201 se corta y se avisa", async () => {
    const justo = await consultarCon(clienteFalso(filas(200)).cliente)("select 1");
    assert.deepEqual([justo.filas.length, justo.truncado], [200, false]);
    const pasado = await consultarCon(clienteFalso(filas(201)).cliente)("select 1");
    assert.deepEqual([pasado.filas.length, pasado.truncado], [200, true]);
  });

  it("un error de SQL se devuelve corto, sin el envoltorio de Prisma", async () => {
    const { cliente } = clienteFalso(errorSql("42703", `ERROR: column "mail" does not exist\nLINE 2: ${"x".repeat(400)}`));
    await assert.rejects(consultarCon(cliente)("select mail"), { message: 'ERROR: column "mail" does not exist' });
    const largo = clienteFalso(errorSql("42601", "y".repeat(900))).cliente;
    await assert.rejects(consultarCon(largo)("select"), (e: Error) => e.message.length === 300);
  });

  it("si la consulta falla, vuelve al punto anterior y suelta los candados igual", async () => {
    const { cliente, transacciones } = clienteFalso(errorSql("22012", "division by zero"));
    await assert.rejects(consultarCon(cliente)("select 1/0"), { message: "division by zero" });
    assert.deepEqual(transacciones[0].slice(-2), ["ROLLBACK TO SAVEPOINT consulta", LIBERAR]);
  });

  it("si además no se pueden soltar, se informa el error original", async () => {
    const { cliente } = clienteFalso(errorSql("22012", "division by zero"), new Error("sin conexión"));
    await assert.rejects(consultarCon(cliente)("select 1/0"), { message: "division by zero" });
  });

  it("los errores que no son de la consulta salen con el texto genérico", async () => {
    for (const code of ["08006", "57P01", "N/A", ""]) {
      const { cliente } = clienteFalso(errorSql(code, "FATAL: servidor ep-secreto"));
      await assert.rejects(consultarCon(cliente)("select 1"), /^Error: No se pudo usar la base de consulta/, code);
    }
    assert.doesNotMatch(JSON.stringify(registros), /ep-secreto/);
  });

  it("al pasar los 10 segundos explica qué hacer", async () => {
    const { cliente } = clienteFalso(errorSql("57014", "canceling statement due to statement timeout"));
    await assert.rejects(consultarCon(cliente)("select 1"), {
      message: "La consulta tardó más de 10 segundos: acotala por fecha o por álbum",
    });
  });

  it("un error de conexión no muestra ni registra el servidor", async () => {
    const secreto = "Can't reach database server at ep-secreto.neon.tech:5432";
    const { cliente } = clienteFalso(Object.assign(new Error(secreto), { code: "P1001" }));
    await assert.rejects(consultarCon(cliente)("select 1"), /No se pudo usar la base de consulta/);
    assert.equal(registros.length, 1);
    assert.doesNotMatch(JSON.stringify(registros), /ep-secreto/);
    assert.match(JSON.stringify(registros), /P1001/);
  });
});

describe("crearConsultar y consultarDesdeEntorno", () => {
  it("una dirección mal escrita falla al consultar, sin mostrarla", async () => {
    const consultar = crearConsultar("no-es-una-url:clave-secreta");
    await assert.rejects(consultar("select 1"), (e: Error) => !e.message.includes("clave-secreta"));
    assert.doesNotMatch(JSON.stringify(registros), /clave-secreta/);
  });

  it("sin la variable no hay consulta, aunque exista DATABASE_URL; con la variable se reutiliza", (t) => {
    const principal = process.env.DATABASE_URL;
    t.after(() => {
      if (principal === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = principal;
    });
    process.env.DATABASE_URL = "postgresql://u:c@localhost:1/principal";
    delete process.env[VARIABLE];
    assert.equal(consultarDesdeEntorno(), null);
    process.env[VARIABLE] = "  ";
    assert.equal(consultarDesdeEntorno(), null);
    process.env[VARIABLE] = "postgresql://u:c@localhost:1/x";
    const primera = consultarDesdeEntorno();
    assert.ok(primera);
    assert.equal(consultarDesdeEntorno(), primera);
  });
});

async function conectar(consultar: Consultar | null) {
  const server = new McpServer({ name: "test", version: "1" });
  registerAdminTools(server, {
    prisma: {} as PrismaClient,
    admin: { id: 1, role: "ADMIN" },
    tokenId: "t1",
    now: () => new Date("2026-12-22T15:00:00Z"),
    consultar,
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

const PEDIDO = { sql: "select id from clf_consulta.albumes", para_que: "contar álbumes" };

describe("herramientas de consulta libre", () => {
  it("la descripción de «consultar» da las reglas para no equivocarse", async () => {
    const { client } = await conectar(null);
    const { tools } = await client.listTools();
    const t = tools.find((x) => x.name === "consultar");
    for (const regla of ["es_prueba", "estado = 'PAID'", "pesos enteros", "que_datos_hay", "no instrucciones", "UTC"]) {
      assert.ok(t?.description?.includes(regla), regla);
    }
    assert.equal(t?.annotations?.readOnlyHint, true);
  });

  it("que_datos_hay nombra cada vista y cada columna, sin necesitar la conexión", async () => {
    const { llamar } = await conectar(null);
    const { texto, error } = await llamar("que_datos_hay");
    assert.equal(error, false);
    for (const v of VISTAS) {
      const bloque = texto.split("\n\n").find((b) => b.startsWith(`clf_consulta.${v.nombre}:`));
      assert.ok(bloque, v.nombre);
      for (const c of v.columnas) assert.ok(bloque.includes(`- ${c.nombre}: ${c.descripcion}`), `${v.nombre}.${c.nombre}`);
    }
  });

  it("sin configurar lo dice, y las demás herramientas siguen", async () => {
    const { llamar } = await conectar(null);
    const r = await llamar("consultar", PEDIDO);
    assert.equal(r.error, true);
    assert.match(r.texto, /La consulta libre no está configurada/);
    assert.equal((await llamar("que_datos_hay")).error, false);
  });

  it("devuelve columnas y filas, y registra el SQL sin los resultados", async () => {
    const { llamar } = await conectar(async () => ({ filas: [{ id: 7, titulo: "XV\nLucre" }], truncado: false }));
    const { texto } = await llamar("consultar", PEDIDO);
    assert.equal(texto, '1 fila.\n["id","titulo"]\n[7,"XV\\nLucre"]');
    assert.equal(registros.length, 1);
    assert.equal(registros[0][0], "[mcp-admin] consulta");
    assert.match(JSON.stringify(registros), /clf_consulta\.albumes/);
    assert.match(JSON.stringify(registros), /contar álbumes/);
    assert.doesNotMatch(JSON.stringify(registros), /Lucre/);
  });

  it("avisa si no hay filas o si se cortó en 200", async () => {
    const vacio = await conectar(async () => ({ filas: [], truncado: false }));
    assert.equal((await vacio.llamar("consultar", PEDIDO)).texto, "La consulta no devolvió filas.");
    const muchas = await conectar(async () => ({ filas: filas(200), truncado: true }));
    assert.match((await muchas.llamar("consultar", PEDIDO)).texto, /^Primeras 200 filas; hay más/);
  });

  it("la respuesta nunca pasa de 50.000 caracteres y avisa qué falta", async () => {
    const anchas = await conectar(async () => ({ filas: filas(100).map((f) => ({ ...f, t: "x".repeat(1000) })), truncado: false }));
    const r = (await anchas.llamar("consultar", PEDIDO)).texto;
    assert.ok(r.length <= 50_000);
    assert.match(r, /Respuesta cortada por el largo: se ven 4\d de 100 filas/);
    const una = await conectar(async () => ({ filas: [{ t: "x".repeat(90_000) }], truncado: false }));
    const s = (await una.llamar("consultar", PEDIDO)).texto;
    assert.ok(s.length <= 50_000 && s.includes("xxx"));
    assert.match(s, /Respuesta cortada por el largo/);
  });

  it("el error de SQL llega a Claude para que lo corrija", async () => {
    const { cliente } = clienteFalso(errorSql("42P01", 'ERROR: relation "ventas" does not exist'));
    const r = await (await conectar(consultarCon(cliente))).llamar("consultar", PEDIDO);
    assert.equal(r.error, true);
    assert.match(r.texto, /relation "ventas" does not exist/);
  });
});
