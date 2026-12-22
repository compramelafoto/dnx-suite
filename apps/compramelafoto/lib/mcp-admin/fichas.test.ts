import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import { tabla, type Fila } from "./prisma-falso";
import { registerAdminTools } from "./register-admin-tools";

const NOW = new Date("2026-12-22T15:00:00Z");
const HERRAMIENTAS = ["ver_pedido", "buscar_album", "ver_album", "buscar_fotografo", "ver_fotografo"];
const PERSONALES = {
  buyerEmail: "ana.perez@gmail.com",
  buyerName: "Ana Pérez",
  buyerPhone: "3415551234",
  customerEmail: "ana.perez@gmail.com",
  customerName: "Ana Pérez",
  customerPhone: "3415551234",
};
const DEL_FOTOGRAFO = {
  email: "laura.foto@gmail.com",
  phone: "3416667777",
  whatsapp: "3416667777",
  cuit: "27-28999888-3",
  cbu: "2850590940090418135201",
  payoutAlias: "laura.alias.mp",
  address: "Calle Falsa 123",
};
const SECRETOS = ["ana.perez", "Pérez", "341555", "341666", "laura.foto", "28999888", "285059", "alias", "Calle Falsa"];

const laura = { id: 7, name: "Laura Gómez", companyName: "Estudio Luz", role: "PHOTOGRAPHER", isBlocked: false, createdAt: new Date("2025-03-01T12:00:00Z"), ...DEL_FOTOGRAFO };

const album = (id: number, cambios: Fila = {}): Fila => ({
  id,
  title: `Álbum ${id}`,
  publicSlug: `slug-${id}`,
  userId: 7,
  user: laura,
  hiddenPhotosEnabled: false,
  expiresAt: new Date("2027-01-15T15:00:00Z"),
  createdAt: new Date("2026-12-01T12:00:00Z"),
  isTest: false,
  isPublic: true,
  isHidden: false,
  schoolId: null,
  deletedAt: null,
  cleanupStatus: "NONE",
  ...cambios,
});

const pedido = (id: number, cambios: Fila = {}): Fila => ({
  id,
  status: "PAID",
  totalCents: 18000,
  currency: "ARS",
  createdAt: new Date("2026-12-20T13:30:00Z"),
  origin: "STANDARD_CHECKOUT",
  checkoutPaymentSource: "MERCADO_PAGO",
  mpPaymentId: "998877",
  digitalDeliveredAt: new Date("2026-12-20T13:40:00Z"),
  downloadLinkViewedAt: null,
  isTest: false,
  albumId: 1,
  album: album(1),
  items: [{ quantity: 2, productType: "DIGITAL" }],
  videoItems: [],
  ...PERSONALES,
  ...cambios,
});

const impresion = (id: number, cambios: Fila = {}): Fila => ({
  id,
  status: "IN_PRODUCTION",
  statusUpdatedAt: new Date("2026-12-21T13:00:00Z"),
  paymentStatus: "PAID",
  total: 9000,
  currency: "ARS",
  createdAt: new Date("2026-12-20T13:30:00Z"),
  mpPaymentId: null,
  tags: [],
  photographerId: 7,
  photographer: laura,
  items: [{ quantity: 3 }],
  internalNotes: "Llamar a Ana Pérez al 3415551234",
  ...PERSONALES,
  ...cambios,
});

const caso = (id: number, cambios: Fila): Fila => ({
  id,
  status: "OPEN",
  reason: "Ana Pérez 3415551234",
  description: "Soy Ana Pérez, ana.perez@gmail.com",
  orderId: null,
  printOrderId: null,
  ...cambios,
});

type Datos = { pedidos?: Fila[]; impresiones?: Fila[]; albumes?: Fila[]; usuarios?: Fila[]; casos?: Fila[]; fotos?: Fila[]; descargas?: Fila[] };

async function conectar(datos: Datos = {}) {
  const prisma = {
    order: tabla(datos.pedidos ?? []),
    printOrder: tabla(datos.impresiones ?? []),
    album: tabla(datos.albumes ?? []),
    user: tabla(datos.usuarios ?? []),
    supportTicket: tabla(datos.casos ?? []),
    photo: tabla(datos.fotos ?? []),
    orderDownloadToken: tabla(datos.descargas ?? []),
  };
  const server = new McpServer({ name: "test", version: "1" });
  registerAdminTools(server, {
    prisma: prisma as unknown as PrismaClient,
    admin: { id: 1, role: "ADMIN" },
    tokenId: "t1",
    now: () => NOW,
    consultar: null,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const llamar = async (name: string, args: Fila) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    return { texto: r.content.map((c) => c.text).join("\n"), error: r.isError === true };
  };
  return { client, llamar };
}

describe("fichas", () => {
  it("son de sólo lectura", async () => {
    const { client } = await conectar();
    const { tools } = await client.listTools();
    for (const nombre of HERRAMIENTAS) {
      assert.equal(tools.find((x) => x.name === nombre)?.annotations?.readOnlyHint, true, nombre);
    }
  });

  it("un número que no existe lo dice claro, sin error", async () => {
    const { llamar } = await conectar();
    for (const [nombre, args, texto] of [
      ["ver_pedido", { numero: 99 }, "No encontré el pedido de álbum #99."],
      ["ver_pedido", { numero: 99, tipo: "impresion" }, "No encontré el pedido de impresión #99."],
      ["ver_album", { numero: 99 }, "No encontré el álbum #99."],
      ["ver_fotografo", { numero: 99 }, "No encontré el fotógrafo #99."],
      ["buscar_album", { texto: "nada" }, "No encontré álbumes con ese texto."],
      ["buscar_fotografo", { texto: "nadie" }, "No encontré fotógrafos con ese texto."],
    ] as const) {
      assert.deepEqual(await llamar(nombre, args), { texto, error: false }, nombre);
    }
  });

  it("ver_pedido de álbum: estado, monto, pago, entrega, álbum, fotógrafo y casos", async () => {
    const { llamar } = await conectar({ pedidos: [pedido(100)], casos: [caso(3, { orderId: 100 }), caso(4, { orderId: 101 })] });
    const { texto } = await llamar("ver_pedido", { numero: 100 });
    assert.match(texto, /Pedido de álbum #100 · Pagado · \$18\.000/);
    assert.match(texto, /Hecho el 20\/12\/2026 10:30/);
    assert.match(texto, /Mercado Pago \(pago 998877\)/);
    assert.match(texto, /Entregado el 20\/12\/2026 10:40\. El enlace de descarga todavía no se abrió/);
    assert.match(texto, /Álbum #1: Álbum 1/);
    assert.match(texto, /Laura Gómez \(Estudio Luz\) #7/);
    assert.match(texto, /#3 \(Nuevo, Otro motivo\)/);
    assert.ok(!texto.includes("#4"));
  });

  it("ver_pedido sólo habla de la entrega si hay fotos digitales o videos", async () => {
    const sinEntrega = { digitalDeliveredAt: null };
    const { llamar } = await conectar({
      pedidos: [
        pedido(1, { ...sinEntrega, items: [{ quantity: 3, productType: "PRINT" }] }),
        pedido(2, { ...sinEntrega, items: [], origin: "PREVENTA_PACK" }),
        pedido(3, { ...sinEntrega, items: [{ quantity: 1, productType: "PRINT" }, { quantity: 1, productType: "DIGITAL" }] }),
        pedido(4, { items: [], videoItems: [{ id: 1 }, { id: 2 }] }),
      ],
    });
    const ver = async (numero: number) => (await llamar("ver_pedido", { numero })).texto;
    for (const n of [1, 2]) assert.doesNotMatch(await ver(n), /entregad|descarga/i);
    assert.match(await ver(2), /pack de preventa/);
    assert.match(await ver(3), /No figura como entregado\. El enlace de descarga/);
    // Los videos se entregan por el mismo enlace y no son ítems de foto.
    assert.match(await ver(4), /Videos: 2\.[\s\S]*Entregado el 20\/12\/2026/);
  });

  it("ver_pedido de impresión: distingue la copia de un pedido de álbum", async () => {
    const { llamar } = await conectar({
      pedidos: [pedido(100)],
      impresiones: [impresion(40), impresion(41, { tags: ["ALBUM_ORDER:100"] })],
      casos: [caso(5, { printOrderId: 40 })],
    });
    const suelta = (await llamar("ver_pedido", { numero: 40, tipo: "impresion" })).texto;
    assert.match(suelta, /Pedido de impresión #40 · En Producción \(desde el 21\/12\/2026 10:00\) · \$9\.000/);
    assert.match(suelta, /Pago: Pagado/);
    assert.match(suelta, /3 copias/);
    assert.match(suelta, /#5 \(Nuevo, Otro motivo\)/);
    const espejo = (await llamar("ver_pedido", { numero: 41, tipo: "impresion" })).texto;
    assert.match(espejo, /copia para imprimir del pedido de álbum #100/);
    assert.match(espejo, /Álbum #1: Álbum 1/);
  });

  it("buscar_album: por título, código o número, hasta 10 y con el título tapado", async () => {
    const albumes = [
      album(1, { title: "Alburemonia 2026", publicSlug: "alburemonia2026" }),
      album(2, { title: "Otro, llamar al 341 555\n1234", deletedAt: NOW }),
      ...Array.from({ length: 12 }, (_, i) => album(20 + i, { title: `Torneo ${i}` })),
    ];
    const { llamar } = await conectar({ albumes });
    const buscar = async (texto: string) => (await llamar("buscar_album", { texto })).texto;
    assert.match(await buscar("ALBUREMONIA"), /^#1 · Alburemonia 2026 · Laura Gómez/);
    assert.match(await buscar("Alburemonia2026"), /^#1 /);
    assert.match(await buscar("#2"), /^#2 · Otro, llamar al \[teléfono\] .*eliminado/);
    const muchos = await buscar("torneo");
    assert.equal(muchos.split("\n").filter((l) => l.startsWith("#")).length, 10);
    assert.match(muchos, /Hay más/);
  });

  it("el número o el código exacto va primero aunque haya muchos títulos más nuevos que coincidan", async () => {
    const albumes = [
      album(2026, { title: "Egresados" }),
      album(5, { title: "Acto", publicSlug: "fiesta" }),
      ...Array.from({ length: 12 }, (_, i) => album(3000 + i, { title: `Fiesta 2026 número ${i}` })),
    ];
    const usuarios = [
      ...Array.from({ length: 12 }, (_, i) => ({ ...laura, id: 100 + i, name: `Foto 2026 ${i}` })),
      { ...laura, id: 2026, name: "Marta" },
    ];
    const { llamar } = await conectar({ albumes, usuarios });
    const renglones = async (name: string, texto: string) => (await llamar(name, { texto })).texto.split("\n");

    const porNumero = await renglones("buscar_album", "2026");
    assert.match(porNumero[0], /^#2026 · Egresados/);
    assert.equal(porNumero.filter((l) => l.startsWith("#")).length, 10);
    assert.match(porNumero.at(-1) ?? "", /Hay más/);

    const porCodigo = await renglones("buscar_album", "fiesta");
    assert.match(porCodigo[0], /^#5 · Acto/);

    // Sin repetidos cuando el exacto también coincide por título.
    const repetido = await renglones("buscar_album", "3000");
    assert.equal(repetido.filter((l) => l.startsWith("#3000 ")).length, 1);

    const fotografos = await renglones("buscar_fotografo", "2026");
    assert.match(fotografos[0], /Marta .*#2026/);
    assert.equal(fotografos.filter((l) => /#\d+/.test(l)).length, 10);
    assert.match(fotografos.at(-1) ?? "", /Hay más/);
  });

  it("las búsquedas toman %, _ y \\ como texto y no como comodines", async () => {
    const { llamar } = await conectar({
      albumes: [
        album(1, { title: "Promo 100% digital", publicSlug: "a_b" }),
        album(2, { title: "Promo 100 fotos", publicSlug: "axb" }),
        album(3, { title: "Carpeta C:\\fotos" }),
      ],
      usuarios: [{ ...laura, name: "Ana_Luz" }, { ...laura, id: 8, name: "AnaXLuz", companyName: null }],
    });
    const ids = async (name: string, texto: string) =>
      // El número del renglón: en álbumes el del principio; en fotógrafos, el del nombre.
      [...(await llamar(name, { texto })).texto.matchAll(name === "buscar_album" ? /^#(\d+)/gm : /#(\d+)/g)].map((m) => Number(m[1]));
    assert.deepEqual(await ids("buscar_album", "100%"), [1]);
    assert.deepEqual(await ids("buscar_album", "a_b"), [1]);
    assert.deepEqual(await ids("buscar_album", "%"), [1]);
    assert.deepEqual(await ids("buscar_album", "C:\\fotos"), [3]);
    assert.deepEqual(await ids("buscar_fotografo", "a_l"), [7]);
  });

  it("las ventas en otra moneda se avisan en vez de mostrar sólo $0", async () => {
    const usd = { currency: "USD" };
    const { llamar } = await conectar({
      albumes: [album(1)],
      usuarios: [laura],
      pedidos: [pedido(1, usd), pedido(2, usd)],
      impresiones: [impresion(40, usd), impresion(41, { ...usd, tags: ["ALBUM_ORDER:1"] })],
    });
    const enAlbum = (await llamar("ver_album", { numero: 1 })).texto;
    assert.match(enAlbum, /Pedidos de álbum \(digitales, impresiones y videos\): \$0 en 0 pedidos\.\nAdemás, 2 pedidos en otra moneda, fuera de los montos\./);
    const enFotografo = (await llamar("ver_fotografo", { numero: 7 })).texto;
    assert.match(enFotografo, /Pedidos de impresión sueltos: \$0 en 0 pedidos\.\nAdemás, 3 pedidos en otra moneda/);
  });

  it("un pedido de impresión retirado sale en castellano", async () => {
    const { llamar } = await conectar({ impresiones: [impresion(40, { status: "RETIRED" })] });
    assert.match((await llamar("ver_pedido", { numero: 40, tipo: "impresion" })).texto, /#40 · Retirado \(/);
  });

  it("ver_album: configuración, fotos y ventas", async () => {
    const { llamar } = await conectar({
      albumes: [album(1, { hiddenPhotosEnabled: true, isTest: true, isPublic: false, schoolId: 3 }), album(2, { isHidden: true }), album(3, { mode: "SCHOOL" })],
      fotos: [{ albumId: 1, isRemoved: false }, { albumId: 1, isRemoved: false }, { albumId: 1, isRemoved: true }],
      pedidos: [pedido(1), pedido(2), pedido(3, { status: "PENDING" }), pedido(4, { isTest: true })],
    });
    const { texto } = await llamar("ver_album", { numero: 1 });
    assert.match(texto, /Seguridad por selfie: encendida/);
    assert.match(texto, /Vence: 15\/1\/2027 12:00/);
    assert.match(texto, /De prueba: sí/);
    assert.match(texto, /Visibilidad: no listado/);
    assert.match(texto, /Escolar: sí/);
    assert.match(texto, /Fotos: 2/);
    assert.match(texto, /Pedidos de álbum \(digitales, impresiones y videos\): \$36\.000 en 2 pedidos/);
    const otro = (await llamar("ver_album", { numero: 2 })).texto;
    assert.match(otro, /Visibilidad: oculto/);
    assert.match(otro, /Seguridad por selfie: apagada/);
    assert.match(otro, /No está marcado como escolar/);
    // Escolar sin escuela vinculada.
    assert.match((await llamar("ver_album", { numero: 3 })).texto, /Escolar: sí/);
  });

  it("ver_album: junto al vencimiento dice cuándo podrían borrarse las fotos de verdad", async () => {
    const dia = (texto: string) => new Date(`${texto}T15:00:00Z`);
    const { llamar } = await conectar({
      albumes: [
        album(1, { firstPhotoDate: dia("2026-12-01") }), // 45 días desde la primera foto: 15/1
        album(2, { firstPhotoDate: dia("2026-12-01"), expiresAt: dia("2026-12-10") }),
        album(3, { firstPhotoDate: dia("2026-01-01"), expiresAt: dia("2026-03-01") }),
        album(4, { firstPhotoDate: dia("2026-01-01"), mode: "SCHOOL" }),
        album(5),
        album(6, { firstPhotoDate: dia("2026-01-01"), cleanupStatus: "COMPLETED" }),
        album(7, { firstPhotoDate: dia("2026-01-01"), expiresAt: dia("2026-03-01") }),
      ],
      pedidos: [pedido(1, { albumId: 7, createdAt: dia("2026-12-20") })],
    });
    const ver = async (numero: number) => (await llamar("ver_album", { numero })).texto;
    assert.match(await ver(1), /Vence: 15\/1\/2027 12:00\. Las fotos podrían borrarse a partir del 15\/1\/2027 12:00\./);
    assert.match(await ver(2), /Vence: 10\/12\/2026 12:00\. Las fotos podrían borrarse a partir del 15\/1\/2027/);
    assert.match(await ver(3), /Las fotos podrían borrarse en cualquier momento\./);
    assert.match(await ver(4), /Es escolar: sus fotos no se borran por vencimiento\./);
    assert.match(await ver(5), /no tiene fecha de borrado/);
    assert.match(await ver(6), /Las fotos ya se borraron/);
    // Una venta reciente las conserva 45 días más.
    assert.match(await ver(7), /a partir del 3\/2\/2027/);
  });

  it("buscar_album avisa en qué orden salen", async () => {
    const { client } = await conectar();
    const t = (await client.listTools()).tools.find((x) => x.name === "buscar_album");
    assert.match(t?.description ?? "", /primero el exacto, después los más nuevos/);
  });

  it("buscar_fotografo: sólo fotógrafos, por nombre, estudio o número, y nunca por correo", async () => {
    const { llamar } = await conectar({
      usuarios: [
        laura,
        { ...laura, id: 8, name: "Marta", companyName: "Luz de Día", role: "LAB_PHOTOGRAPHER", isBlocked: true },
        { ...laura, id: 9, name: "Luz Clienta", role: "CUSTOMER" },
      ],
    });
    const buscar = (texto: string) => llamar("buscar_fotografo", { texto });
    const { texto } = await buscar("luz");
    assert.match(texto, /Laura Gómez \(Estudio Luz\) #7/);
    assert.match(texto, /Marta \(Luz de Día\) #8 · bloqueado/);
    assert.ok(!texto.includes("#9"));
    assert.match((await buscar("8")).texto, /#8/);
    assert.deepEqual(await buscar("laura.foto@gmail.com"), { texto: "No busco por correo. Probá con el nombre, el estudio o el número.", error: true });
  });

  it("ver_fotografo: rol, bloqueo, álbumes y ventas sin contar dos veces las copias", async () => {
    const { llamar } = await conectar({
      usuarios: [laura, { ...laura, id: 9, role: "CUSTOMER" }],
      albumes: [album(1), album(2), album(3, { deletedAt: NOW })],
      pedidos: [pedido(1), pedido(2, { album: album(5, { userId: 8 }) })],
      impresiones: [impresion(40), impresion(41, { tags: ["ALBUM_ORDER:1"] }), impresion(42, { paymentStatus: "PENDING" })],
    });
    const { texto } = await llamar("ver_fotografo", { numero: 7 });
    assert.match(texto, /Rol: Fotógrafo · Sin bloqueo/);
    assert.match(texto, /Álbumes: 2/);
    assert.match(texto, /Pedidos de álbum \(digitales, impresiones y videos\): \$18\.000 en 1 pedido\b/);
    assert.match(texto, /Pedidos de impresión sueltos: \$9\.000 en 1 pedido\b/);
    assert.match((await llamar("ver_fotografo", { numero: 9 })).texto, /No encontré/);
  });

  it("prueba de fuga: ninguna ficha devuelve datos de compradores ni de fotógrafos", async () => {
    const conDatos = { ...laura, name: "laura.foto@gmail.com", companyName: "Estudio 341 666 7777" };
    const conAlbum = album(1, { title: "Álbum de laura.foto@gmail.com", user: conDatos });
    const { llamar } = await conectar({
      usuarios: [conDatos],
      albumes: [conAlbum],
      pedidos: [pedido(100, { album: conAlbum })],
      impresiones: [impresion(40, { photographer: conDatos }), impresion(41, { tags: ["ALBUM_ORDER:100"] })],
      casos: [caso(3, { orderId: 100 }), caso(5, { printOrderId: 40 })],
    });
    for (const [nombre, args] of [
      ["ver_pedido", { numero: 100 }],
      ["ver_pedido", { numero: 40, tipo: "impresion" }],
      ["ver_pedido", { numero: 41, tipo: "impresion" }],
      ["buscar_album", { texto: "álbum" }],
      ["ver_album", { numero: 1 }],
      ["buscar_fotografo", { texto: "estudio" }],
      ["ver_fotografo", { numero: 7 }],
    ] as const) {
      const { texto, error } = await llamar(nombre, args);
      assert.equal(error, false, texto);
      assert.match(texto, /#\d/, `${nombre} no está mostrando nada:\n${texto}`);
      for (const s of SECRETOS) assert.ok(!texto.toLowerCase().includes(s.toLowerCase()), `«${s}» en ${nombre}:\n${texto}`);
    }
  });
});
