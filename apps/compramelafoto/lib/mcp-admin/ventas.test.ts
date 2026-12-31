import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import { tabla, type Fila } from "./prisma-falso";
import { registerAdminTools } from "./register-admin-tools";
import { rangoDelDia } from "./ventas";

const NOW = new Date("2026-12-22T15:00:00Z"); // 12:00 en Argentina
const iso = (r: { start: Date; end: Date }) => [r.start.toISOString(), r.end.toISOString()];

describe("rangoDelDia", () => {
  it("el día de Buenos Aires va de las 03:00Z a las 03:00Z del siguiente", () => {
    assert.deepEqual(iso(rangoDelDia("2026-12-22", NOW)), ["2026-12-22T03:00:00.000Z", "2026-12-23T03:00:00.000Z"]);
  });

  it("«hoy» cambia recién a las 03:00Z", () => {
    for (const hora of ["00:00", "01:00", "02:59"]) {
      assert.equal(rangoDelDia(undefined, new Date(`2026-12-22T${hora}:00Z`)).start.toISOString(), "2026-12-21T03:00:00.000Z", hora);
    }
    assert.equal(rangoDelDia(undefined, new Date("2026-12-22T03:00:00Z")).start.toISOString(), "2026-12-22T03:00:00.000Z");
  });

  it("una fecha imposible da un error claro", () => {
    for (const mala of ["2026-02-30", "2026-13-01", "22/12/2026", "ayer"]) {
      assert.throws(() => rangoDelDia(mala, NOW), /no es una fecha válida/, mala);
    }
  });
});

async function conectar(datos: { pedidos?: Fila[]; impresiones?: Fila[]; albumes?: Fila[]; usuarios?: Fila[] }, now = NOW) {
  const prisma = {
    order: tabla(datos.pedidos ?? []),
    printOrder: tabla(datos.impresiones ?? []),
    album: tabla(datos.albumes ?? []),
    user: tabla(datos.usuarios ?? []),
  };
  const server = new McpServer({ name: "test", version: "1" });
  registerAdminTools(server, {
    prisma: prisma as unknown as PrismaClient,
    admin: { id: 1, role: "ADMIN" },
    tokenId: "t1",
    now: () => now,
    consultar: null,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const llamar = async (args: Fila = {}) => {
    const r = (await client.callTool({ name: "ventas_del_dia", arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    return { texto: r.content.map((c) => c.text).join("\n"), error: r.isError === true };
  };
  return { client, llamar };
}

const pedido = (fecha: string, totalCents: number, cambios: Fila = {}): Fila => ({
  status: "PAID",
  isTest: false,
  currency: "ARS",
  albumId: 1,
  totalCents,
  createdAt: new Date(fecha),
  buyerEmail: "ana.perez@gmail.com",
  buyerName: "Ana Pérez",
  buyerPhone: "3415551234",
  ...cambios,
});
const impresion = (fecha: string, total: number, cambios: Fila = {}): Fila => ({
  paymentStatus: "PAID",
  currency: "ARS",
  total,
  tags: [],
  createdAt: new Date(fecha),
  customerEmail: "ana.perez@gmail.com",
  customerPhone: "3415551234",
  ...cambios,
});

describe("ventas_del_dia", () => {
  it("es de sólo lectura y la descripción no dice que los montos no se suman", async () => {
    const { client } = await conectar({});
    const t = (await client.listTools()).tools.find((x) => x.name === "ventas_del_dia");
    assert.equal(t?.annotations?.readOnlyHint, true);
    assert.doesNotMatch(t?.description ?? "", /no se suman/);
  });

  it("suma sólo lo pagado y real, con el total del día y sin contar las copias", async () => {
    const { llamar } = await conectar({
      pedidos: [
        pedido("2026-12-22T04:00:00Z", 10000),
        pedido("2026-12-22T14:00:00Z", 5000),
        pedido("2026-12-22T10:00:00Z", 999, { status: "PENDING" }),
        pedido("2026-12-22T10:00:00Z", 888, { isTest: true }),
        pedido("2026-12-22T02:00:00Z", 777), // todavía era el 21
        pedido("2026-12-22T10:00:00Z", 1234, { currency: "USD" }),
      ],
      impresiones: [
        impresion("2026-12-22T11:00:00Z", 3000),
        impresion("2026-12-22T11:00:00Z", 4000, { tags: ["ALBUM_ORDER:5"] }),
        impresion("2026-12-22T11:00:00Z", 555, { paymentStatus: "PENDING" }),
      ],
      albumes: [{ id: 1, title: "Torneo", userId: 7 }],
      usuarios: [{ id: 7, name: "Laura", companyName: null }],
    });
    const { texto } = await llamar();
    assert.match(texto, /22\/12\/2026 \(hoy, hasta las 12:00\)/);
    assert.match(texto, /Pedidos de álbum \(digitales, impresiones y videos\): \$15\.000 en 2 pedidos/);
    assert.match(texto, /Pedidos de impresión sueltos: \$3\.000 en 1 pedido\b/);
    assert.match(texto, /Total: \$18\.000 en 3 pedidos\./);
    assert.match(texto, /1 pedido en otra moneda/);
  });

  it("cuenta aparte las impresiones en otra moneda", async () => {
    const { llamar } = await conectar({
      pedidos: [pedido("2026-12-22T10:00:00Z", 10, { currency: "USD" })],
      impresiones: [impresion("2026-12-22T11:00:00Z", 20, { currency: "USD" })],
    });
    const { texto } = await llamar();
    assert.match(texto, /sueltos: \$0 en 0 pedidos/);
    assert.match(texto, /Además, 2 pedidos en otra moneda/);
  });

  it("la comparación avisa los pedidos en otra moneda de la semana anterior", async () => {
    const { llamar } = await conectar({
      pedidos: [pedido("2026-12-15T10:00:00Z", 10, { currency: "USD" })],
      impresiones: [impresion("2026-12-15T11:00:00Z", 20, { currency: "USD" })],
    });
    const { texto } = await llamar();
    assert.match(texto, /Hace una semana.*Además, 2 pedidos en otra moneda/);
    assert.equal(texto.match(/otra moneda/g)?.length, 1);
  });

  it("hoy se compara con la semana anterior hasta la misma hora; un día cerrado, entero", async () => {
    const pedidos = [pedido("2026-12-15T14:00:00Z", 2000), pedido("2026-12-15T16:00:00Z", 5000)];
    const impresiones = [impresion("2026-12-15T14:00:00Z", 300), impresion("2026-12-15T16:00:00Z", 900)];
    const hoy = (await (await conectar({ pedidos, impresiones })).llamar()).texto;
    assert.match(
      hoy,
      /Hace una semana, hasta la misma hora: \$2\.300 en 2 pedidos \(de álbum, \$2\.000 en 1 pedido; de impresión sueltos, \$300 en 1 pedido\)\./,
    );
    const cerrado = (await (await conectar({ pedidos })).llamar({ fecha: "2026-12-15" })).texto;
    assert.match(cerrado, /Pedidos de álbum .*: \$7\.000 en 2 pedidos/);
    assert.ok(!cerrado.includes("hoy"));
  });

  it("muestra los 5 álbumes y los 5 fotógrafos que más vendieron", async () => {
    const ids = [1, 2, 3, 4, 5, 6];
    const { llamar } = await conectar({
      pedidos: [...ids.map((i) => pedido("2026-12-22T10:00:00Z", i * 1000, { albumId: i })), pedido("2026-12-22T10:00:00Z", 6000, { albumId: 7 })],
      // El 6 y el 7 son del mismo fotógrafo: juntos quedan primeros.
      albumes: [...ids, 7].map((i) => ({ id: i, title: `Álbum ${i}`, userId: i === 7 ? 16 : 10 + i })),
      usuarios: ids.map((i) => ({ id: 10 + i, name: `Foto ${"abcdef"[i - 1]}`, companyName: null, email: "f@x.com" })),
    });
    const { texto } = await llamar();
    assert.match(texto, /1\. Foto f #16 · \$12\.000 en 2 pedidos/);
    assert.match(texto, /#6 Álbum 6 · \$6\.000/);
    assert.ok(!texto.includes("Foto a"), texto);
    assert.ok(!/Álbum 1\b/.test(texto), texto);
  });

  it("sin ventas lo dice; una fecha imposible o futura es un error claro", async () => {
    const { llamar } = await conectar({});
    const vacio = await llamar();
    assert.match(vacio.texto, /Total: \$0 en 0 pedidos/);
    assert.deepEqual(await llamar({ fecha: "2026-02-30" }), { texto: "«2026-02-30» no es una fecha válida (usá AAAA-MM-DD).", error: true });
    assert.deepEqual(await llamar({ fecha: "2026-12-23" }), { texto: "Ese día todavía no llegó.", error: true });
  });

  it("no filtra datos de compradores ni de fotógrafos, y tapa los que haya en títulos y nombres", async () => {
    const { llamar } = await conectar({
      pedidos: [pedido("2026-12-22T10:00:00Z", 1000)],
      impresiones: [impresion("2026-12-22T11:00:00Z", 3000)],
      albumes: [{ id: 1, title: "XV llamar 341 555\n1234 o ana.perez@gmail.com", userId: 7 }],
      usuarios: [{ id: 7, name: "ana.perez@gmail.com", companyName: "Estudio 341 555\n1234", email: "ana.perez@gmail.com", phone: "3415551234", cuit: "20-30123456-7", cbu: "2850590940090418135201" }],
    });
    const { texto } = await llamar();
    assert.match(texto, /Fotógrafo #7/);
    assert.match(texto, /\[teléfono\]/);
    assert.doesNotMatch(texto, /ana\.|gmail|341|555|1234|30123456|285059|Pérez/);
  });
});
