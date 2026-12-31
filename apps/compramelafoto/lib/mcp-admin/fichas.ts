/**
 * Fichas de pedido, álbum y fotógrafo, y sus búsquedas. Las consultas no piden datos del comprador
 * ni el contacto, los documentos o los datos de cobro del fotógrafo.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { getStatusLabel } from "../admin/helpers";
import { formatFechaAR, formatPesos } from "../mcp-tools/format";
import { cuandoSeBorran, esEscolar } from "./limpieza";
import type { AdminToolsContext } from "./register-admin-tools";
import { ANNOTATIONS, ESTADOS, fail, MOTIVOS, ok, OTRO_MOTIVO } from "./soporte";
import {
  avisoOtraMoneda,
  enPedidos,
  fotografoSeguro,
  IMPRESIONES_SUELTAS,
  impresionesPagadas,
  PEDIDOS_DE_ALBUM,
  tituloSeguro,
} from "./ventas";

const MAX_RESULTADOS = 10;
const ROLES_FOTOGRAFO = ["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"] as const;
const ROLES: Record<string, string> = { PHOTOGRAPHER: "Fotógrafo", LAB_PHOTOGRAPHER: "Laboratorio y fotógrafo" };
const ESTADOS_PEDIDO: Record<string, string> = {
  PENDING: "Pendiente de pago",
  PAID: "Pagado",
  CANCELED: "Cancelado",
  REFUNDED: "Reembolsado",
  FAILED: "Falló el pago",
};
// `getStatusLabel` no lo tiene.
const ESTADOS_IMPRESION: Partial<Record<string, string>> = { RETIRED: "Retirado" };
const ORIGENES: Partial<Record<string, string>> = {
  PREVENTA_PACK: "Es un pack de preventa.",
  PACK_REDEMPTION: "Es el canje de un pack de preventa.",
};

const SELECT_FOTOGRAFO = { id: true, name: true, companyName: true } satisfies Prisma.UserSelect;
const SELECT_ALBUM_CORTO = { id: true, title: true, user: { select: SELECT_FOTOGRAFO } } satisfies Prisma.AlbumSelect;
type AlbumCorto = Prisma.AlbumGetPayload<{ select: typeof SELECT_ALBUM_CORTO }>;

/** Con año: un pedido o un vencimiento pueden ser de otro. */
function fecha(d: Date): string {
  const año = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric" }).format(d);
  return formatFechaAR(d).replace(" ", `/${año} `);
}

/** Los montos en otra moneda no son pesos: se muestran tal como están guardados. */
function monto(valor: number, moneda: string): string {
  return moneda === "ARS" ? formatPesos(valor) : `${valor} ${moneda} (unidad mínima de la moneda)`;
}

/** Número de pedido, álbum o usuario escrito en una búsqueda («#12» o «12»). */
function comoNumero(texto: string): number | null {
  const m = /^#?(\d{1,9})$/.exec(texto);
  return m ? Number(m[1]) : null;
}

/** Prisma no escapa los comodines de `LIKE`: sin esto, «100%» o «a_b» encuentran de más. */
const literal = (texto: string) => texto.replace(/[\\%_]/g, "\\$&");

const cortar = (lineas: string[]) =>
  lineas.length > MAX_RESULTADOS
    ? [...lineas.slice(0, MAX_RESULTADOS), "Hay más: afiná el texto para verlos."]
    : lineas;

const renglonesDeAlbum = (a: AlbumCorto) => [
  `Álbum #${a.id}: ${tituloSeguro(a.title)}`,
  `Fotógrafo: ${fotografoSeguro(a.user)}`,
];

/** Sólo número, estado y motivo de la lista: el texto del caso se ve con `ver_caso`. */
async function casosDe(prisma: PrismaClient, where: Prisma.SupportTicketWhereInput): Promise<string> {
  const casos = await prisma.supportTicket.findMany({
    where,
    orderBy: { id: "asc" },
    select: { id: true, status: true, reason: true },
  });
  if (casos.length === 0) return "Sin casos de soporte asociados.";
  const lista = casos.map((c) => `#${c.id} (${ESTADOS[c.status]}, ${MOTIVOS.get(c.reason) ?? OTRO_MOTIVO})`);
  return `Casos de soporte: ${lista.join(", ")}.`;
}

/** null si no existe. */
async function fichaDeAlbum(prisma: PrismaClient, numero: number): Promise<string[] | null> {
  const p = await prisma.order.findUnique({
    where: { id: numero },
    select: {
      id: true,
      status: true,
      totalCents: true,
      currency: true,
      createdAt: true,
      origin: true,
      checkoutPaymentSource: true,
      mpPaymentId: true,
      digitalDeliveredAt: true,
      downloadLinkViewedAt: true,
      isTest: true,
      items: { select: { quantity: true, productType: true } },
      videoItems: { select: { id: true } },
      album: { select: SELECT_ALBUM_CORTO },
    },
  });
  if (!p) return null;
  const pago = {
    MERCADO_PAGO: p.mpPaymentId ? `Mercado Pago (pago ${p.mpPaymentId})` : "Mercado Pago (sin pago registrado)",
    PREPAID_PACK: "cubierto por un pack prepago",
    SIMULATED: "simulado",
  }[p.checkoutPaymentSource];
  const entrega = p.digitalDeliveredAt ? `Entregado el ${fecha(p.digitalDeliveredAt)}.` : "No figura como entregado.";
  const descarga = p.downloadLinkViewedAt
    ? `El enlace de descarga se abrió por primera vez el ${fecha(p.downloadLinkViewedAt)}.`
    : "El enlace de descarga todavía no se abrió.";
  // Los videos se entregan por el mismo enlace. Sin nada digital (sólo impresiones, o una preventa sin
  // canjear, que todavía no tiene ítems) no hay entrega de la que hablar.
  const videos = p.videoItems.length;
  const conEntrega = videos > 0 || p.items.some((i) => i.productType === "DIGITAL");
  const origen = ORIGENES[p.origin];
  return [
    `Pedido de álbum #${p.id} · ${ESTADOS_PEDIDO[p.status]} · ${monto(p.totalCents, p.currency)}${p.isTest ? " · DE PRUEBA" : ""}`,
    `Hecho el ${fecha(p.createdAt)}. Fotos o ítems: ${p.items.reduce((n, i) => n + i.quantity, 0)}.${videos > 0 ? ` Videos: ${videos}.` : ""}`,
    `Pago: ${pago}.`,
    ...(conEntrega ? [`${entrega} ${descarga}`] : []),
    ...(origen ? [origen] : []),
    ...renglonesDeAlbum(p.album),
    await casosDe(prisma, { orderId: p.id }),
  ];
}

/** null si no existe. */
async function fichaImpresion(prisma: PrismaClient, numero: number): Promise<string[] | null> {
  const p = await prisma.printOrder.findUnique({
    where: { id: numero },
    select: {
      id: true,
      status: true,
      statusUpdatedAt: true,
      paymentStatus: true,
      total: true,
      currency: true,
      createdAt: true,
      mpPaymentId: true,
      tags: true,
      items: { select: { quantity: true } },
      photographer: { select: SELECT_FOTOGRAFO },
    },
  });
  if (!p) return null;
  // La copia para imprimir de un pedido de álbum: el álbum está en aquel pedido.
  const origen = p.tags.map((t) => /^ALBUM_ORDER:(\d+)$/.exec(t)?.[1]).find(Boolean);
  const original = origen
    ? await prisma.order.findUnique({ where: { id: Number(origen) }, select: { album: { select: SELECT_ALBUM_CORTO } } })
    : null;
  const copias = p.items.reduce((n, i) => n + i.quantity, 0);
  return [
    `Pedido de impresión #${p.id} · ${ESTADOS_IMPRESION[p.status] ?? getStatusLabel(p.status)} (desde el ${fecha(p.statusUpdatedAt)}) · ${monto(p.total, p.currency)}`,
    `Hecho el ${fecha(p.createdAt)}. ${copias} ${copias === 1 ? "copia" : "copias"}.`,
    `Pago: ${getStatusLabel(p.paymentStatus)}${p.mpPaymentId ? ` (Mercado Pago, pago ${p.mpPaymentId})` : ""}.`,
    ...(origen ? [`Es la copia para imprimir del pedido de álbum #${origen}: no es otra venta.`] : []),
    ...(original
      ? renglonesDeAlbum(original.album)
      : [`Fotógrafo: ${p.photographer ? fotografoSeguro(p.photographer) : "sin asignar"}`]),
    await casosDe(prisma, { printOrderId: p.id }),
  ];
}

function visibilidad(a: { isPublic: boolean; isHidden: boolean }): string {
  if (a.isHidden) return "oculto";
  return a.isPublic ? "público" : "no listado (sólo con el enlace)";
}

const siNo = (v: boolean) => (v ? "sí" : "no");

const numero = z.number().int().positive().max(2_147_483_647);
const texto = z.string().trim().min(1).max(120);

export function registrarFichas(tool: McpServer["registerTool"], ctx: AdminToolsContext): void {
  const { prisma } = ctx;

  tool(
    "ver_pedido",
    {
      title: "Ver un pedido",
      description:
        "Ficha de un pedido por número: estado, monto, pago, entrega (si tiene algo digital), álbum, fotógrafo y casos de soporte asociados, sin datos del comprador. «tipo» es «digital» (por defecto: pedidos de álbum, sean digitales, impresiones o videos) o «impresion» (pedidos de impresión): cada uno numera por su cuenta.",
      inputSchema: { numero, tipo: z.enum(["digital", "impresion"]).default("digital") },
      annotations: ANNOTATIONS,
    },
    async ({ numero, tipo }) => {
      const ficha = await (tipo === "digital" ? fichaDeAlbum : fichaImpresion)(prisma, numero);
      if (!ficha) return ok(`No encontré el pedido ${tipo === "digital" ? "de álbum" : "de impresión"} #${numero}.`);
      return ok(ficha.join("\n"));
    },
  );

  tool(
    "buscar_album",
    {
      title: "Buscar álbum",
      description: "Busca álbumes por título, código exacto (el del enlace) o número. Devuelve hasta 10: primero el exacto, después los más nuevos.",
      inputSchema: { texto },
      annotations: ANNOTATIONS,
    },
    async ({ texto }) => {
      const id = comoNumero(texto);
      const buscar = (where: Prisma.AlbumWhereInput, take: number) =>
        prisma.album.findMany({
          where,
          orderBy: { id: "desc" },
          take,
          select: { ...SELECT_ALBUM_CORTO, createdAt: true, deletedAt: true },
        });
      // El número o el código exacto va aparte y primero: entre muchos títulos podría quedar afuera.
      const exactos = await buscar(
        {
          OR: [{ publicSlug: { equals: literal(texto), mode: "insensitive" } }, ...(id === null ? [] : [{ id }])],
        },
        MAX_RESULTADOS,
      );
      const porTitulo = await buscar(
        { title: { contains: literal(texto), mode: "insensitive" }, id: { notIn: exactos.map((a) => a.id) } },
        MAX_RESULTADOS + 1 - exactos.length,
      );
      const albumes = [...exactos, ...porTitulo];
      if (albumes.length === 0) return ok("No encontré álbumes con ese texto.");
      const lineas = albumes.map(
        (a) =>
          `#${a.id} · ${tituloSeguro(a.title)} · ${fotografoSeguro(a.user)} · creado el ${fecha(a.createdAt)}${a.deletedAt ? " · eliminado" : ""}`,
      );
      return ok(cortar(lineas).join("\n"));
    },
  );

  tool(
    "ver_album",
    {
      title: "Ver un álbum",
      description:
        "Ficha de un álbum por número: seguridad por selfie, vencimiento, cuándo podrían borrarse las fotos, si es de prueba, visibilidad, si es escolar, cantidad de fotos, fotógrafo y pedidos de álbum pagados (digitales, impresiones y videos).",
      inputSchema: { numero },
      annotations: ANNOTATIONS,
    },
    async ({ numero }) => {
      const a = await prisma.album.findUnique({
        where: { id: numero },
        select: {
          ...SELECT_ALBUM_CORTO,
          hiddenPhotosEnabled: true,
          expiresAt: true,
          createdAt: true,
          deletedAt: true,
          isTest: true,
          isPublic: true,
          isHidden: true,
          schoolId: true,
          mode: true,
          type: true,
          cleanupStatus: true,
          firstPhotoDate: true,
          expirationExtensionDays: true,
          reactivatedAt: true,
        },
      });
      if (!a) return ok(`No encontré el álbum #${numero}.`);
      const pagados = { albumId: numero, status: "PAID", isTest: false } satisfies Prisma.OrderWhereInput;
      const [fotos, ventas, otraMoneda, borrado] = await Promise.all([
        prisma.photo.count({ where: { albumId: numero, isRemoved: false } }),
        prisma.order.aggregate({
          where: { ...pagados, currency: "ARS" },
          _sum: { totalCents: true },
          _count: { _all: true },
        }),
        prisma.order.count({ where: { ...pagados, currency: { not: "ARS" } } }),
        cuandoSeBorran(prisma, a, ctx.now(), fecha),
      ]);
      return ok(
        [
          ...renglonesDeAlbum(a),
          `Creado el ${fecha(a.createdAt)}.${a.deletedAt ? ` ELIMINADO el ${fecha(a.deletedAt)}.` : ""}`,
          `Seguridad por selfie: ${a.hiddenPhotosEnabled ? "encendida" : "apagada"}.`,
          `Vence: ${fecha(a.expiresAt)}. ${borrado}`,
          `Visibilidad: ${visibilidad(a)}. De prueba: ${siNo(a.isTest)}. ${esEscolar(a) ? "Escolar: sí" : "No está marcado como escolar"}.`,
          `Fotos: ${fotos}.`,
          `${PEDIDOS_DE_ALBUM}: ${enPedidos(ventas._sum.totalCents ?? 0, ventas._count._all)}.`,
          ...avisoOtraMoneda(otraMoneda),
        ].join("\n"),
      );
    },
  );

  tool(
    "buscar_fotografo",
    {
      title: "Buscar fotógrafo",
      description: "Busca fotógrafos por nombre, nombre del estudio o número de usuario (no por correo). Devuelve hasta 10.",
      inputSchema: { texto },
      annotations: ANNOTATIONS,
    },
    async ({ texto }) => {
      if (texto.includes("@")) return fail("No busco por correo. Probá con el nombre, el estudio o el número.");
      const id = comoNumero(texto);
      const buscar = (where: Prisma.UserWhereInput, take: number) =>
        prisma.user.findMany({
          where: { role: { in: [...ROLES_FOTOGRAFO] }, ...where },
          orderBy: { id: "asc" },
          take,
          select: { ...SELECT_FOTOGRAFO, isBlocked: true },
        });
      // El número exacto primero, como en `buscar_album`.
      const exactos = id === null ? [] : await buscar({ id }, 1);
      const porNombre = await buscar(
        {
          OR: [
            { name: { contains: literal(texto), mode: "insensitive" } },
            { companyName: { contains: literal(texto), mode: "insensitive" } },
          ],
          id: { notIn: exactos.map((u) => u.id) },
        },
        MAX_RESULTADOS + 1 - exactos.length,
      );
      const usuarios = [...exactos, ...porNombre];
      if (usuarios.length === 0) return ok("No encontré fotógrafos con ese texto.");
      const lineas = usuarios.map((u) => `${fotografoSeguro(u)}${u.isBlocked ? " · bloqueado" : ""}`);
      return ok(cortar(lineas).join("\n"));
    },
  );

  tool(
    "ver_fotografo",
    {
      title: "Ver un fotógrafo",
      description:
        "Ficha de un fotógrafo por número: nombre y estudio, rol, bloqueo, cantidad de álbumes y ventas pagadas (pedidos de álbum y pedidos de impresión sueltos). Sin datos de contacto ni de cobro.",
      inputSchema: { numero },
      annotations: ANNOTATIONS,
    },
    async ({ numero }) => {
      const u = await prisma.user.findFirst({
        where: { id: numero, role: { in: [...ROLES_FOTOGRAFO] } },
        select: { ...SELECT_FOTOGRAFO, role: true, isBlocked: true, createdAt: true },
      });
      if (!u) return ok(`No encontré el fotógrafo #${numero}.`);
      const pagados = { album: { userId: numero }, status: "PAID", isTest: false } satisfies Prisma.OrderWhereInput;
      const [albumes, deAlbum, otraMoneda, impresiones] = await Promise.all([
        prisma.album.count({ where: { userId: numero, deletedAt: null } }),
        prisma.order.aggregate({
          where: { ...pagados, currency: "ARS" },
          _sum: { totalCents: true },
          _count: { _all: true },
        }),
        prisma.order.count({ where: { ...pagados, currency: { not: "ARS" } } }),
        impresionesPagadas(prisma, { photographerId: numero }),
      ]);
      return ok(
        [
          fotografoSeguro(u),
          `Rol: ${ROLES[u.role]} · ${u.isBlocked ? "BLOQUEADO" : "Sin bloqueo"} · Registrado el ${fecha(u.createdAt)}.`,
          `Álbumes: ${albumes}.`,
          `${PEDIDOS_DE_ALBUM}: ${enPedidos(deAlbum._sum.totalCents ?? 0, deAlbum._count._all)}.`,
          `${IMPRESIONES_SUELTAS}: ${enPedidos(impresiones.monto, impresiones.cantidad)}.`,
          ...avisoOtraMoneda(otraMoneda + impresiones.otraMoneda),
        ].join("\n"),
      );
    },
  );
}
