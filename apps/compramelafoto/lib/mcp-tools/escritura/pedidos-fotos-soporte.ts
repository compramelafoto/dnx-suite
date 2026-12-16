/**
 * Más herramientas del conector con Claude (las ideas 1 a 4):
 * - `buscar_pedidos` y `ver_pedido`: versiones del conector, SIN correo ni teléfono del comprador
 *   (las del DNX Bot muestran el correo del comprador en pedidos pagados). El nombre de pila
 *   sigue la misma regla que el resto del conector (`buyerLabel` + `allowUnpaidOrderClientData`).
 * - `buscar_foto`: encuentra una foto por el nombre de su archivo, para poder usar
 *   `cambiar_venta_de_foto` (la del DNX Bot) sin saber el número interno.
 * - `ver_tutoriales`: la del DNX Bot.
 * - `pedir_ayuda_al_soporte`: abre un pedido de soporte a nombre del fotógrafo (escritura,
 *   con confirmación). Lo atiende el equipo de ComprameLaFoto; no le escribe a nadie más.
 */
import { defineTool, type BotTool } from "@repo/dnx-bot";
import { z } from "zod";
import { buyerLabel, formatFechaAR, formatPesos } from "@/lib/mcp-tools/format";

export const MAX_TICKETS_POR_DIA = 3;
const MS_DIA = 86_400_000;
const NO_PEDIDO = "No encontré ese pedido entre los de tus álbumes.";

export type FilaPedido = {
  id: number;
  buyerName: string | null;
  status: "PENDING" | "PAID" | "FAILED" | "CANCELED" | "REFUNDED" | string;
  totalCents: number;
  createdAt: Date;
  albumTitle: string;
};

export type DetallePedido = FilaPedido & {
  fotos: number;
  entregadoAt: Date | null;
  linkVigenteHasta: Date | null;
  origin: string | null;
  redemptionOrderId: number | null;
};

export type FilaFoto = { id: number; originalFilename: string | null; sellDigital: boolean; sellPrint: boolean };

export type FiltroPedidos = {
  albumIds: number[];
  albumId?: number;
  estado: "todos" | "pagados" | "sin_pagar";
  nombre?: string;
  /** Si es false, la búsqueda por nombre sólo mira pedidos pagados (no se revela quién dejó uno sin pagar). */
  revelarSinPagar: boolean;
};

export type MasDeps = {
  issuer: () => string;
  now: () => Date;
  albumIds: (userId: number) => Promise<number[]>;
  revelarSinPagar: (userId: number) => Promise<boolean>;
  buscarPedidos: (f: FiltroPedidos) => Promise<FilaPedido[]>;
  detallePedido: (albumIds: number[], orderId: number) => Promise<DetallePedido | null>;
  albumDelFotografo: (userId: number, albumId: number) => Promise<{ title: string } | null>;
  buscarFotos: (albumId: number, texto: string) => Promise<FilaFoto[]>;
  ticketsUltimoDia: (email: string, desde: Date) => Promise<number>;
  crearTicket: (p: {
    motivo: string;
    resumen: string;
    urgente: boolean;
    orderId?: number;
    actor: { userId: number; email: string; name: string | null; role: string };
  }) => Promise<number>;
};

const ESTADO: Record<string, string> = {
  PAID: "pagado",
  PENDING: "sin pagar",
  FAILED: "pago rechazado",
  CANCELED: "cancelado",
  REFUNDED: "devuelto",
};
const estadoTexto = (s: string) => ESTADO[s] ?? s.toLowerCase();

/** Estados que cuentan como «sin pagar» en el resto del conector. */
export const SIN_PAGAR = ["PENDING", "FAILED"] as const;

export function buscarPedidosTool(deps: MasDeps): BotTool {
  return defineTool({
    name: "buscar_pedidos",
    description:
      "Busca pedidos de los álbumes del fotógrafo (hasta 10, los más nuevos primero). Filtros opcionales: álbum, estado (pagados o sin pagar) y nombre del comprador. Muestra número de pedido, comprador (sólo nombre de pila, o «Pedido #número» si el fotógrafo no habilitó ver datos de pedidos sin pagar), estado, monto, álbum y fecha. Nunca muestra correo ni teléfono.",
    kind: "read",
    input: z.strictObject({
      albumId: z.number().int().positive().optional(),
      estado: z.enum(["todos", "pagados", "sin_pagar"]).default("todos"),
      nombre: z.string().trim().min(2).max(60).optional().describe("Nombre o apellido que dio el comprador"),
    }),
    run: async (i, actor) => {
      const ids = await deps.albumIds(actor.userId);
      if (i.albumId && !ids.includes(i.albumId)) return { ok: false, message: "No encontré ese álbum entre los tuyos." };
      if (ids.length === 0) return { ok: true, message: "Todavía no tenés pedidos." };
      const revelar = await deps.revelarSinPagar(actor.userId);
      const rows = await deps.buscarPedidos({
        albumIds: ids,
        albumId: i.albumId,
        estado: i.estado,
        nombre: i.nombre,
        revelarSinPagar: revelar,
      });
      if (rows.length === 0) {
        return {
          ok: true,
          message:
            i.nombre && !revelar
              ? "No encontré pedidos pagados con ese nombre. (Los pedidos sin pagar no se buscan por nombre porque en tu configuración elegiste no ver esos datos.)"
              : "No encontré pedidos con esos filtros.",
        };
      }
      const lineas = rows.map(
        (o) =>
          `#${o.id} · ${buyerLabel({ id: o.id, buyerName: o.buyerName, status: o.status as never }, revelar)} · ${estadoTexto(o.status)} · ${formatPesos(o.totalCents)} · ${o.albumTitle} · ${formatFechaAR(o.createdAt)}`,
      );
      return { ok: true, message: lineas.join("\n") };
    },
  });
}

export function verPedidoTool(deps: MasDeps): BotTool {
  return defineTool({
    name: "ver_pedido",
    description:
      "Detalle de un pedido de los álbumes del fotógrafo: estado, monto, cantidad de fotos, si se entregó y hasta cuándo sirve el enlace de descarga. Sirve para contestarle a un cliente que pregunta por su compra. Nunca muestra correo ni teléfono del comprador.",
    kind: "read",
    input: z.strictObject({ pedido: z.number().int().positive().describe("Número de pedido, sin el #") }),
    run: async ({ pedido }, actor) => {
      const ids = await deps.albumIds(actor.userId);
      const o = ids.length ? await deps.detallePedido(ids, pedido) : null;
      if (!o) return { ok: false, message: NO_PEDIDO };
      const revelar = await deps.revelarSinPagar(actor.userId);
      const ahora = deps.now();
      const lineas = [
        `Pedido #${o.id} · ${estadoTexto(o.status)} · ${formatPesos(o.totalCents)}`,
        `Comprador: ${buyerLabel({ id: o.id, buyerName: o.buyerName, status: o.status as never }, revelar)}`,
        `Álbum: ${o.albumTitle} · hecho el ${formatFechaAR(o.createdAt)}`,
      ];
      if (o.origin === "PREVENTA_PACK") {
        lineas.push(
          o.redemptionOrderId != null
            ? `Es un pack de preventa ya canjeado: las fotos están en el pedido #${o.redemptionOrderId}.`
            : "Es un pack de preventa sin canjear: la familia todavía no eligió sus fotos. El enlace del canje se reenvía desde el panel, en Pedidos.",
        );
      } else {
        lineas.push(`Fotos: ${o.fotos}`);
      }
      if (o.status === "PAID") {
        lineas.push(o.entregadoAt ? `Entregado el ${formatFechaAR(o.entregadoAt)}.` : "Todavía no figura como entregado.");
        lineas.push(
          o.linkVigenteHasta && o.linkVigenteHasta > ahora
            ? `El enlace de descarga sirve hasta el ${formatFechaAR(o.linkVigenteHasta)}.`
            : `No hay un enlace de descarga vigente: se puede reenviar desde ${deps.issuer()}/fotografo/pedidos.`,
        );
      } else if ((SIN_PAGAR as readonly string[]).includes(o.status)) {
        lineas.push("Si querés, puedo dejarte preparado un recordatorio (preparar_recordatorio): lo enviás vos desde tu panel.");
      }
      return { ok: true, message: lineas.join("\n") };
    },
  });
}

export function buscarFotoTool(deps: MasDeps): BotTool {
  return defineTool({
    name: "buscar_foto",
    description:
      "Busca fotos de un álbum del fotógrafo por el nombre de su archivo (por ejemplo «IMG_1234» o «DSC0456») y dice su número y si se vende en digital y en impresa. Usala antes de cambiar_venta_de_foto, que necesita el número de la foto.",
    kind: "read",
    input: z.strictObject({
      albumId: z.number().int().positive(),
      archivo: z.string().trim().min(3).max(120).describe("Nombre o parte del nombre del archivo"),
    }),
    run: async ({ albumId, archivo }, actor) => {
      const a = await deps.albumDelFotografo(actor.userId, albumId);
      if (!a) return { ok: false, message: "No encontré ese álbum entre los tuyos." };
      const fotos = await deps.buscarFotos(albumId, archivo);
      if (fotos.length === 0) return { ok: true, message: `No encontré fotos con «${archivo}» en «${a.title}».` };
      const lineas = fotos.map(
        (f) =>
          `Foto #${f.id} · ${f.originalFilename ?? "(sin nombre)"} · digital: ${f.sellDigital ? "sí" : "no"} · impresa: ${f.sellPrint ? "sí" : "no"}`,
      );
      return { ok: true, message: [`En «${a.title}»:`, ...lineas].join("\n") };
    },
  });
}

const MOTIVOS = ["PAYMENT_FAILED", "ORDER_STATUS", "LAB_ISSUE", "COMMISSION_ISSUE", "TECHNICAL_ISSUE", "OTHER"] as const;
const MOTIVO_TEXTO: Record<(typeof MOTIVOS)[number], string> = {
  PAYMENT_FAILED: "un problema con un cobro",
  ORDER_STATUS: "el estado de un pedido",
  LAB_ISSUE: "un problema con el laboratorio",
  COMMISSION_ISSUE: "una comisión",
  TECHNICAL_ISSUE: "una falla de la plataforma",
  OTHER: "una consulta",
};

export function pedirAyudaTool(deps: MasDeps): BotTool {
  return defineTool({
    name: "pedir_ayuda_al_soporte",
    description: `Abre un pedido de soporte para el equipo de ComprameLaFoto a nombre del fotógrafo, con el resumen del problema. Usala si el fotógrafo lo pide o si algo no se pudo resolver desde acá (cobros, pedidos trabados, fallas). La respuesta le llega al fotógrafo en Soporte de su panel y por correo. Hasta ${MAX_TICKETS_POR_DIA} por día. No incluyas datos de compradores ni claves.`,
    kind: "write",
    input: z.strictObject({
      motivo: z.enum(MOTIVOS),
      resumen: z.string().trim().min(20).max(1500).describe("Qué pasa, qué se revisó y qué se encontró"),
      urgente: z.boolean().describe("true si impide vender o cobrar"),
      pedido: z.number().int().positive().optional().describe("Número de pedido relacionado, si hay"),
    }),
    describe: async (i, actor) => {
      const desde = new Date(deps.now().getTime() - MS_DIA);
      if ((await deps.ticketsUltimoDia(actor.email, desde)) >= MAX_TICKETS_POR_DIA) {
        throw new Error(
          `Ya abriste ${MAX_TICKETS_POR_DIA} pedidos de soporte en las últimas 24 horas. Revisalos en ${deps.issuer()}/fotografo/soporte o escribí a info@compramelafoto.com.`,
        );
      }
      if (i.pedido) {
        const ids = await deps.albumIds(actor.userId);
        if (!ids.length || !(await deps.detallePedido(ids, i.pedido))) throw new Error(NO_PEDIDO);
      }
      return [
        `Abrir un pedido de soporte${i.urgente ? " URGENTE" : ""} sobre ${MOTIVO_TEXTO[i.motivo]}${i.pedido ? ` (pedido #${i.pedido})` : ""}.`,
        `Resumen: «${i.resumen}».`,
        "Lo atiende el equipo de ComprameLaFoto y la respuesta te llega en Soporte y por correo.",
      ].join(" ");
    },
    run: async (i, actor) => {
      const id = await deps.crearTicket({
        motivo: i.motivo,
        resumen: i.resumen,
        urgente: i.urgente,
        orderId: i.pedido,
        actor: { userId: actor.userId, email: actor.email, name: actor.name ?? null, role: actor.role },
      });
      return {
        ok: true,
        message: `Listo, abrí el pedido de soporte #${id}. La respuesta te llega en ${deps.issuer()}/fotografo/soporte y por correo.`,
        data: { ticketId: id },
      };
    },
  });
}

export const masDeps: MasDeps = {
  issuer: () =>
    (process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.compramelafoto.com").replace(/\/+$/, ""),
  now: () => new Date(),
  albumIds: async (userId) => {
    const [{ prisma }, { resolvePhotographerAlbumIds }] = await Promise.all([
      import("@/lib/prisma"),
      import("@/lib/conversion-analytics/compute-metrics"),
    ]);
    return resolvePhotographerAlbumIds(prisma as never, userId);
  },
  revelarSinPagar: async (userId) => {
    const { prisma } = await import("@/lib/prisma");
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { allowUnpaidOrderClientData: true } });
    return u?.allowUnpaidOrderClientData === true;
  },
  buscarPedidos: async (f) => {
    const { prisma } = await import("@/lib/prisma");
    const estados =
      f.estado === "pagados" ? ["PAID"] : f.estado === "sin_pagar" ? [...SIN_PAGAR] : undefined;
    const porNombre = f.nombre
      ? {
          buyerName: { contains: f.nombre, mode: "insensitive" as const },
          ...(f.revelarSinPagar ? {} : { status: "PAID" as const }),
        }
      : {};
    const rows = await prisma.order.findMany({
      where: {
        isTest: false,
        albumId: f.albumId ? f.albumId : { in: f.albumIds },
        ...(estados ? { status: { in: estados as never } } : {}),
        ...porNombre,
      },
      // Nunca buyerEmail ni buyerPhone.
      select: { id: true, buyerName: true, status: true, totalCents: true, createdAt: true, album: { select: { title: true } } },
      orderBy: { id: "desc" },
      take: 10,
    });
    return rows.map(({ album, ...o }) => ({ ...o, albumTitle: album.title }));
  },
  detallePedido: async (albumIds, orderId) => {
    const { prisma } = await import("@/lib/prisma");
    const o = await prisma.order.findFirst({
      where: { id: orderId, albumId: { in: albumIds }, isTest: false },
      select: {
        id: true,
        buyerName: true,
        status: true,
        totalCents: true,
        createdAt: true,
        digitalDeliveredAt: true,
        origin: true,
        redemptionOrderId: true,
        album: { select: { title: true } },
        _count: { select: { items: true } },
      },
    });
    if (!o) return null;
    const token = await prisma.orderDownloadToken.findFirst({
      where: { orderId, type: "CLIENT_DIGITAL", photoId: null, expiresAt: { gt: new Date() } },
      select: { expiresAt: true },
      orderBy: { expiresAt: "desc" },
    });
    return {
      id: o.id,
      buyerName: o.buyerName,
      status: o.status,
      totalCents: o.totalCents,
      createdAt: o.createdAt,
      albumTitle: o.album.title,
      fotos: o._count.items,
      entregadoAt: o.digitalDeliveredAt,
      linkVigenteHasta: token?.expiresAt ?? null,
      origin: o.origin ? String(o.origin) : null,
      redemptionOrderId: o.redemptionOrderId,
    };
  },
  albumDelFotografo: async (userId, albumId) => {
    const { prisma } = await import("@/lib/prisma");
    return prisma.album.findFirst({ where: { id: albumId, userId, deletedAt: null }, select: { title: true } });
  },
  buscarFotos: async (albumId, texto) => {
    const { prisma } = await import("@/lib/prisma");
    return prisma.photo.findMany({
      where: { albumId, isRemoved: false, originalFilename: { contains: texto, mode: "insensitive" } },
      select: { id: true, originalFilename: true, sellDigital: true, sellPrint: true },
      orderBy: { id: "asc" },
      take: 10,
    });
  },
  ticketsUltimoDia: async (email, desde) => {
    const { prisma } = await import("@/lib/prisma");
    return prisma.supportTicket.count({ where: { requesterEmail: email.toLowerCase(), createdAt: { gte: desde } } });
  },
  crearTicket: async (p) => {
    const { createSupportTicket } = await import("@/lib/support/create-ticket");
    const t = await createSupportTicket({
      data: {
        reason: p.motivo,
        description: p.resumen.slice(0, 8000),
        printOrderId: null,
        ...(p.orderId ? { orderId: p.orderId } : {}),
        requesterName: p.actor.name,
        requesterEmail: p.actor.email.toLowerCase(),
        requesterPhone: null,
        requesterRole: p.actor.role,
      },
      requesterLabel: `${p.actor.name || p.actor.email} · ${p.actor.email}`,
      internalNote: "Abierto desde Claude (conector ComprameLaFoto). El resumen lo escribió Claude y el fotógrafo lo confirmó.",
      adminTitle: p.urgente ? "URGENTE · Pedido desde Claude" : "Pedido desde Claude",
    });
    return t.id;
  },
};
