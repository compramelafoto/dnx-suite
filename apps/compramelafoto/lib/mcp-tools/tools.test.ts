import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "@/lib/auth";
import { emptyText } from "./format";
import { registerClfTools } from "./register-tools";

const NOW = new Date("2026-12-15T15:00:00Z");
const hace = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const TOOLS = [
  "resumen_de_ventas",
  "oportunidades_de_venta",
  "listar_albumes",
  "detalle_album",
  "pedidos_sin_pagar",
  "ventas_recientes",
];

type Row = Record<string, unknown>;

/** Aplica un `select` de Prisma (sólo primer nivel y relaciones con select) a una fila. */
function project(row: Row, select?: Record<string, unknown>): Row {
  if (!select) return { ...row };
  const out: Row = {};
  for (const k of Object.keys(select)) {
    if (!select[k]) continue;
    const sub = select[k];
    if (sub && typeof sub === "object" && "select" in (sub as Row)) {
      const v = row[k];
      const inner = (sub as { select: Record<string, unknown> }).select;
      out[k] = Array.isArray(v) ? v.map((x) => project(x as Row, inner)) : project(v as Row, inner);
    } else {
      out[k] = row[k];
    }
  }
  return out;
}

type Fake = { prisma: PrismaClient; selects: Array<{ model: string; select: Record<string, unknown> }> };

function fakePrisma(data: { albums: Row[]; orders: Row[]; interests?: Row[] }): Fake {
  const selects: Fake["selects"] = [];
  const rec = (model: string, args: { select?: Record<string, unknown> }) => {
    if (args.select) selects.push({ model, select: args.select });
  };
  const inList = (v: unknown, list: unknown[] | undefined) => !list || list.includes(v);
  const matchOrder = (o: Row, w: Row = {}) => {
    const albumIn = (w.albumId as { in?: number[] } | undefined)?.in;
    const idW = w.id as { in?: number[]; lt?: number } | undefined;
    const st = w.status as string | { in: string[] } | undefined;
    return (
      inList(o.albumId, albumIn) &&
      (!idW?.in || idW.in.includes(o.id as number)) &&
      (idW?.lt === undefined || (o.id as number) < idW.lt) &&
      (st === undefined || (typeof st === "string" ? o.status === st : st.in.includes(o.status as string)))
    );
  };
  const fake = {
    $queryRaw: async () => [],
    album: {
      findMany: async (args: { where: Row; select?: Record<string, unknown> }) => {
        rec("album", args);
        if (args.where.OR) return data.albums.map((a) => ({ id: a.id }));
        const idW = args.where.id as { in?: number[] } | undefined;
        return data.albums.filter((a) => inList(a.id, idW?.in)).map((a) => project(a, args.select));
      },
      findFirst: async (args: { where: Row; select?: Record<string, unknown> }) => {
        rec("album", args);
        const a = data.albums.find((x) => x.id === args.where.id);
        return a ? project(a, args.select) : null;
      },
    },
    order: {
      aggregate: async () => {
        const paid = data.orders.filter((o) => o.status === "PAID");
        return {
          _sum: { totalCents: paid.reduce((s, o) => s + (o.totalCents as number), 0) },
          _count: { _all: paid.length },
        };
      },
      groupBy: async (args: { by: string[]; where: Row }) => {
        const rows = data.orders.filter((o) => matchOrder(o, args.where));
        const groups = new Map<string, Row[]>();
        for (const o of rows) {
          const key = args.by.map((b) => o[b]).join("|");
          groups.set(key, [...(groups.get(key) ?? []), o]);
        }
        return [...groups.values()].map((g) => ({
          ...Object.fromEntries(args.by.map((b) => [b, g[0][b]])),
          _count: { _all: g.length },
          _sum: { totalCents: g.reduce((s, o) => s + (o.totalCents as number), 0) },
        }));
      },
      findMany: async (args: { where: Row; select: Record<string, unknown>; take?: number }) => {
        rec("order", args);
        return data.orders
          .filter((o) => matchOrder(o, args.where))
          .sort((a, b) => (b.id as number) - (a.id as number))
          .slice(0, args.take)
          .map((o) => project(o, args.select));
      },
    },
    albumPack: { count: async () => 2 },
    albumInterest: {
      count: async () => 3,
      groupBy: async () => [],
    },
    albumNotification: { count: async () => 0 },
  };
  return { prisma: fake as unknown as PrismaClient, selects };
}

const USER = (allow = false) =>
  ({ id: 5, allowUnpaidOrderClientData: allow }) as unknown as AuthUser;

async function connect(fake: Fake, opts: { allow?: boolean; superseded?: number[] } = {}) {
  const server = new McpServer({ name: "test", version: "1" });
  registerClfTools(server, {
    prisma: fake.prisma,
    user: USER(opts.allow),
    now: () => NOW,
    supersedeCheck: async (o) => ({ superseded: (opts.superseded ?? []).includes(o.id) }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as {
      content: Array<{ type: string; text: string }>;
      isError?: boolean;
    };
    return { text: res.content.map((c) => c.text).join("\n"), isError: res.isError === true };
  };
  return { client, call };
}

const album = (id: number, extra: Row = {}): Row => ({
  id,
  title: `Álbum ${id}`,
  publicSlug: `album-${id}`,
  expiresAt: new Date(NOW.getTime() + 3 * 86_400_000),
  digitalPhotoPriceCents: 1500,
  ...extra,
});

const order = (id: number, extra: Row = {}): Row => ({
  id,
  albumId: 1,
  status: "PAID",
  totalCents: 84000,
  createdAt: hace(2),
  buyerName: "Ana Pérez",
  buyerEmail: "x@y.com",
  buyerPhone: "341555",
  buyerUserId: null,
  isTest: false,
  album: { title: "Álbum 1" },
  abandonedReminders: [],
  ...extra,
});

describe("herramientas del conector (sin datos)", () => {
  it("lista exactamente las 6 herramientas, todas de sólo lectura", async () => {
    const { client } = await connect(fakePrisma({ albums: [], orders: [] }));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [...TOOLS].sort());
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true, t.name);
      assert.equal(t.annotations?.openWorldHint, false, t.name);
      // El directorio de Claude exige el título dentro de las anotaciones.
      assert.ok(t.title, t.name);
      assert.equal(t.annotations?.title, t.title, t.name);
    }
  });

  it("resumen_de_ventas sin ventas responde el texto vacío de ventas", async () => {
    const { call } = await connect(fakePrisma({ albums: [], orders: [] }));
    assert.equal((await call("resumen_de_ventas")).text, emptyText("ventas"));
  });

  it("las demás herramientas responden su texto vacío", async () => {
    const { call } = await connect(fakePrisma({ albums: [], orders: [] }));
    assert.equal((await call("oportunidades_de_venta")).text, emptyText("oportunidades"));
    assert.equal((await call("listar_albumes", { estado: "activos" })).text, emptyText("albumes"));
    assert.equal((await call("pedidos_sin_pagar")).text, emptyText("pedidos"));
    assert.equal((await call("ventas_recientes")).text, emptyText("ventas"));
  });

  it("detalle_album de un álbum ajeno es un error con el texto exacto", async () => {
    const { call } = await connect(fakePrisma({ albums: [album(1)], orders: [] }));
    const r = await call("detalle_album", { albumId: 99 });
    assert.equal(r.isError, true);
    assert.equal(r.text, "No encontré ese álbum entre los tuyos.");
    const r2 = await call("pedidos_sin_pagar", { albumId: 99 });
    assert.equal(r2.isError, true);
  });
});

describe("herramientas del conector (con datos)", () => {
  const data = () => ({
    albums: [album(1)],
    orders: [
      order(10),
      order(11, { status: "PENDING", totalCents: 12000, createdAt: hace(30), abandonedReminders: [{ id: "r1" }] }),
      order(12, { status: "FAILED", totalCents: 9000 }),
      order(13, { status: "PENDING", totalCents: 7000 }),
    ],
  });

  it("ninguna salida contiene emails, teléfonos ni apellidos, ni siquiera revelando pendientes", async () => {
    for (const allow of [false, true]) {
      const { call } = await connect(fakePrisma(data()), { allow });
      const outs = [
        await call("resumen_de_ventas", { dias: 30 }),
        await call("oportunidades_de_venta"),
        await call("listar_albumes", { estado: "por_vencer" }),
        await call("detalle_album", { albumId: 1 }),
        await call("pedidos_sin_pagar"),
        await call("ventas_recientes", { dias: 30 }),
      ];
      for (const o of outs) {
        assert.ok(!o.text.includes("@"), o.text);
        assert.ok(!o.text.includes("341555"), o.text);
        assert.ok(!o.text.includes("Pérez"), o.text);
      }
    }
  });

  it("las consultas del conector nunca seleccionan buyerEmail ni buyerPhone, salvo la de superados", async () => {
    const fake = fakePrisma(data());
    const { call } = await connect(fake);
    await call("oportunidades_de_venta");
    await call("pedidos_sin_pagar");
    await call("ventas_recientes");
    const conContacto = fake.selects.filter((s) => "buyerEmail" in s.select || "buyerPhone" in s.select);
    // Sólo la consulta del descarte de superados (incluye `buyerUserId` y `albumId`, no `buyerName`).
    for (const s of conContacto) {
      assert.equal(s.model, "order");
      assert.ok("buyerUserId" in s.select && !("buyerName" in s.select));
    }
  });

  it("ventas_recientes y pedidos_sin_pagar muestran nombre de pila o #id según corresponda", async () => {
    const hidden = await connect(fakePrisma(data()));
    const ventas = await hidden.call("ventas_recientes");
    assert.ok(ventas.text.includes("#10 · Ana · $84.000"), ventas.text);
    const sinPagar = await hidden.call("pedidos_sin_pagar");
    assert.ok(sinPagar.text.includes("#12 · Pedido #12"), sinPagar.text);
    assert.ok(sinPagar.text.includes("#11") && sinPagar.text.includes("ya recibió el recordatorio"));

    const shown = await connect(fakePrisma(data()), { allow: true });
    assert.ok((await shown.call("pedidos_sin_pagar")).text.includes("#12 · Ana"));
  });

  it("pedidos_sin_pagar descarta los pedidos superados", async () => {
    const { call } = await connect(fakePrisma(data()), { superseded: [12] });
    const r = await call("pedidos_sin_pagar");
    assert.ok(!r.text.includes("#12"), r.text);
    assert.ok(r.text.includes("#13"));
  });

  it("pagina con cursor: 10 por página y un cursor para seguir", async () => {
    const orders = Array.from({ length: 12 }, (_, i) => order(100 + i));
    const { call } = await connect(fakePrisma({ albums: [album(1)], orders }));
    const p1 = await call("ventas_recientes", { dias: 30 });
    assert.equal(p1.text.split("\n").filter((l) => l.startsWith("#")).length, 10);
    const m = p1.text.match(/cursor «(\d+)»/);
    assert.ok(m, p1.text);
    const p2 = await call("ventas_recientes", { dias: 30, cursor: m![1] });
    assert.equal(p2.text.split("\n").filter((l) => l.startsWith("#")).length, 2);
    assert.ok(!p2.text.includes("cursor"));
    assert.equal((await call("ventas_recientes", { cursor: "abc" })).isError, true);
  });

  it("detalle_album muestra precio, packs, interesados y avisos", async () => {
    const { call } = await connect(fakePrisma(data()));
    const r = await call("detalle_album", { albumId: 1 });
    assert.ok(r.text.includes("$1.500"), r.text);
    assert.ok(r.text.includes("Packs visibles: 2"));
    assert.ok(r.text.includes("Interesados que no compraron: 3"));
    assert.ok(r.text.includes("nadie se anotó"));
  });
});

describe("errores inesperados", () => {
  it("devuelve un texto genérico, sin filtrar el mensaje real", async () => {
    const fake = {
      album: {
        findMany: async () => {
          throw new Error("fallo con x@y.com");
        },
      },
    } as unknown as PrismaClient;
    const original = console.error;
    const logged: unknown[][] = [];
    console.error = (...a: unknown[]) => void logged.push(a);
    try {
      const { call } = await connect({ prisma: fake, selects: [] });
      const r = await call("listar_albumes", { estado: "activos" });
      assert.equal(r.isError, true);
      assert.equal(r.text, "Hubo un problema al consultar ComprameLaFoto. Probá de nuevo en un rato.");
      assert.ok(!r.text.includes("@"));
      assert.equal(logged[0][0], "[mcp-tool]");
      assert.equal(logged[0][1], "listar_albumes");
    } finally {
      console.error = original;
    }
  });
});
