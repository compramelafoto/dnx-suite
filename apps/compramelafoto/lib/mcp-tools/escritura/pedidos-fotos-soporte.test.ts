import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buscarFotoTool,
  buscarPedidosTool,
  MAX_TICKETS_POR_DIA,
  pedirAyudaTool,
  verPedidoTool,
  type DetallePedido,
  type FiltroPedidos,
  type MasDeps,
} from "./pedidos-fotos-soporte";
import { catalogoEscritura } from "./catalogo";
import { NOMBRES_QUE_MODIFICAN } from "./nombres";

const ISSUER = "https://clf.test";
const NOW = new Date("2026-12-16T15:00:00Z");
const ACTOR = { userId: 7, role: "PHOTOGRAPHER", email: "foto@estudio.test", name: "Ana" };

const PAGADO: DetallePedido = {
  id: 501,
  buyerName: "Lucía Pérez",
  status: "PAID",
  totalCents: 12000,
  createdAt: new Date("2026-12-10T12:00:00Z"),
  albumTitle: "Colación",
  fotos: 4,
  entregadoAt: new Date("2026-12-10T12:05:00Z"),
  linkVigenteHasta: new Date("2026-12-20T00:00:00Z"),
  origin: "ALBUM",
  redemptionOrderId: null,
};
const SIN_PAGAR: DetallePedido = { ...PAGADO, id: 502, buyerName: "Marcos Gómez", status: "PENDING", entregadoAt: null, linkVigenteHasta: null };

function deps(over: Partial<MasDeps> = {}) {
  const filtros: FiltroPedidos[] = [];
  const tickets: unknown[] = [];
  const d: MasDeps = {
    issuer: () => ISSUER,
    now: () => NOW,
    albumIds: async () => [10],
    revelarSinPagar: async () => false,
    buscarPedidos: async (f) => {
      filtros.push(f);
      return [PAGADO, SIN_PAGAR];
    },
    detallePedido: async (_ids, id) => [PAGADO, SIN_PAGAR].find((o) => o.id === id) ?? null,
    albumDelFotografo: async (_u, albumId) => (albumId === 10 ? { title: "Colación" } : null),
    buscarFotos: async () => [{ id: 9001, originalFilename: "IMG_1234.jpg", sellDigital: true, sellPrint: false }],
    ticketsUltimoDia: async () => 0,
    crearTicket: async (p) => {
      tickets.push(p);
      return 77;
    },
    ...over,
  };
  return { d, filtros, tickets };
}

const SIN_DATOS_DE_CONTACTO = /@|\+?\d{3}[\s-]?\d{3,}|Pérez|Gómez/;

describe("buscar_pedidos y ver_pedido", () => {
  it("lista con nombre de pila en pagados y #número en sin pagar; sin contactos ni apellidos", async () => {
    const { d, filtros } = deps();
    const r = await buscarPedidosTool(d).run({ estado: "todos" }, ACTOR as never);
    assert.match(r.message, /#501 · Lucía · pagado · \$\s?12\.000 · Colación/);
    assert.match(r.message, /#502 · Pedido #502 · sin pagar/);
    assert.doesNotMatch(r.message, SIN_DATOS_DE_CONTACTO);
    assert.equal(filtros[0].revelarSinPagar, false);
  });

  it("con datos habilitados muestra el nombre de pila también sin pagar", async () => {
    const { d } = deps({ revelarSinPagar: async () => true });
    const r = await buscarPedidosTool(d).run({ estado: "todos" }, ACTOR as never);
    assert.match(r.message, /#502 · Marcos · sin pagar/);
  });

  it("álbum ajeno: error; sin resultados por nombre: lo explica", async () => {
    const { d } = deps({ buscarPedidos: async () => [] });
    const t = buscarPedidosTool(d);
    assert.equal((await t.run({ estado: "todos", albumId: 99 }, ACTOR as never)).ok, false);
    const r = await t.run({ estado: "todos", nombre: "Pérez" }, ACTOR as never);
    assert.match(r.message, /no se buscan por nombre/);
  });

  it("ver_pedido pagado: entrega y enlace; sin pagar: ofrece el recordatorio; ajeno: error", async () => {
    const { d } = deps();
    const t = verPedidoTool(d);
    const a = await t.run({ pedido: 501 }, ACTOR as never);
    assert.match(a.message, /Pedido #501 · pagado/);
    assert.match(a.message, /Comprador: Lucía/);
    assert.match(a.message, /Fotos: 4/);
    assert.match(a.message, /enlace de descarga sirve hasta/);
    assert.doesNotMatch(a.message, SIN_DATOS_DE_CONTACTO);
    const b = await t.run({ pedido: 502 }, ACTOR as never);
    assert.match(b.message, /Comprador: Pedido #502/);
    assert.match(b.message, /preparar_recordatorio/);
    assert.equal((await t.run({ pedido: 999 }, ACTOR as never)).ok, false);
  });

  it("enlace vencido: indica dónde reenviarlo", async () => {
    const { d } = deps({ detallePedido: async () => ({ ...PAGADO, linkVigenteHasta: new Date("2026-12-01T00:00:00Z") }) });
    const r = await verPedidoTool(d).run({ pedido: 501 }, ACTOR as never);
    assert.match(r.message, /No hay un enlace de descarga vigente: se puede reenviar desde https:\/\/clf\.test\/fotografo\/pedidos/);
  });
});

describe("buscar_foto", () => {
  it("devuelve el número y cómo se vende; álbum ajeno es error", async () => {
    const t = buscarFotoTool(deps().d);
    const r = await t.run({ albumId: 10, archivo: "1234" }, ACTOR as never);
    assert.match(r.message, /Foto #9001 · IMG_1234\.jpg · digital: sí · impresa: no/);
    assert.equal((await t.run({ albumId: 11, archivo: "1234" }, ACTOR as never)).ok, false);
  });
});

describe("pedir_ayuda_al_soporte", () => {
  const input = { motivo: "TECHNICAL_ISSUE" as const, resumen: "No puedo subir fotos al álbum de la colación desde ayer.", urgente: true };

  it("el resumen previo no crea nada; al confirmar crea el ticket a nombre del fotógrafo", async () => {
    const { d, tickets } = deps();
    const t = pedirAyudaTool(d);
    const resumen = await t.describe!(t.input.parse(input), ACTOR as never);
    assert.match(resumen, /pedido de soporte URGENTE sobre una falla de la plataforma/);
    assert.equal(tickets.length, 0);
    const r = await t.run(t.input.parse(input), ACTOR as never);
    assert.match(r.message, /#77/);
    assert.equal(tickets.length, 1);
    assert.equal((tickets[0] as { actor: { email: string } }).actor.email, "foto@estudio.test");
  });

  it(`tope de ${MAX_TICKETS_POR_DIA} por día y pedido ajeno`, async () => {
    const lleno = pedirAyudaTool(deps({ ticketsUltimoDia: async () => MAX_TICKETS_POR_DIA }).d);
    await assert.rejects(lleno.describe!(lleno.input.parse(input), ACTOR as never), /últimas 24 horas/);
    const t = pedirAyudaTool(deps().d);
    await assert.rejects(t.describe!(t.input.parse({ ...input, pedido: 999 }), ACTOR as never), /No encontré ese pedido/);
  });
});

describe("catálogo", () => {
  it("incluye las nuevas; ver_pedido es la del conector (sin correo), no la del bot", async () => {
    const cat = new Map(catalogoEscritura().map((x) => [x.tool.name, x]));
    for (const n of ["buscar_pedidos", "ver_pedido", "buscar_foto", "ver_tutoriales"]) assert.equal(cat.get(n)?.tool.kind, "read", n);
    assert.equal(cat.get("pedir_ayuda_al_soporte")?.tool.kind, "write");
    assert.equal(cat.get("pedir_ayuda_al_soporte")?.destructiva, false);
    assert.equal(cat.get("cambiar_venta_de_foto")?.destructiva, true);
    assert.ok(NOMBRES_QUE_MODIFICAN.has("cambiar_venta_de_foto"));
    assert.match(cat.get("ver_pedido")!.tool.description, /Nunca muestra correo/);
  });
});
