import "server-only";
import { prisma } from "@/lib/prisma";
import { parseExternalPreventaRefs } from "@/lib/canje-externo/external-preventa";
import { parseDesignV2Data } from "@/lib/design-v2/design-data";
import { INFO_PASOS, ubicarPedido, type UbicacionEnEmbudo } from "@/lib/schools/embudo-pedidos-escolares";
import { leerCodigoDeCanje, secretoDeEntrega } from "./codigo-de-canje";
import { comprasAparteEscolares } from "@/lib/orders/print-export/extras-de-la-familia";
import { alumnosDePacks } from "@/lib/orders/print-export/alumno-de-packs";
import { nombreDelFotografo, nombreSinContacto } from "@/lib/print-batches/puerta-del-lab";
import type { ItemDeContenido } from "@/lib/entrega-qr/contenido";
import { canjeDePreventas, itemsDeCanjes } from "@/lib/design-v2/contenido-escolar";
import { nombreDeRespaldoDelAlumno } from "@/lib/entrega-qr/reglas";
import { avanceDeCanjes, canjesDeTienda } from "@/lib/schools/canje-de-tienda-server";
import { cursoDelPedido } from "@/lib/preventa-canjeable/curso-del-pedido";

/**
 * Lo que abre el QR de la etiqueta de un pedido escolar (`/q/[codigo]`).
 *
 * Hay dos clases de código:
 * - Tienda escolar: el `fulfillmentQrToken` guardado en el ítem.
 * - Canje de un pack cobrado por fuera (librito o copias sueltas), o copia que la familia compró
 *   aparte de su pack: "c<pedido>.<firma>".
 *
 * Desde el QR se puede marcar el pedido "Listo para entregar" (sólo el fotógrafo dueño, con su
 * sesión) o "Entregado" (el fotógrafo, o quien lo recibe con el botón «Confirmar que lo recibí»).
 */

export type EntregaPorQr = {
  tipo: "TIENDA" | "CANJE";
  /** Ítem de la tienda escolar o pedido de canje. */
  id: number;
  albumId: number;
  /** Dueño del álbum (el fotógrafo). */
  fotografoId: number;
  alumno: string;
  curso: string | null;
  escuela: string | null;
  paso: UbicacionEnEmbudo;
  /** Fotos que van en el pedido, con el tipo de cada una ("13x18", "Digital"…). */
  fotos: Array<{ photoId: number; tipos: string[] }>;
  /** Libritos del pedido (para la vista previa del fotógrafo). */
  disenos: number[];
  /** Lo que sigue lo usa el QR único (`lib/entrega-qr/resolver.ts`). */
  fotografo: string;
  schoolId: number | null;
  albumTitulo: string | null;
  /** Nombre completo de quien compró (sin correo ni teléfono). */
  cliente: string;
  comprador: { userId: number | null; email: string | null };
  /** Número de pedido que se muestra: el id del canje o, en la tienda, el id de la preventa. */
  pedido: number;
  /** Copias y digitales del pedido de canje (en la tienda, los del canje asociado a la preventa, si hay). */
  items: ItemDeContenido[];
  /** El pedido del álbum que tiene fotos digitales (canje), o null. */
  orderConDigitales: { orderId: number; albumId: number } | null;
  /** Fila de avance de las copias sueltas (canje sin librito), si existe. */
  copiasJobId: number | null;
};

export type AccionDeEntrega = "LISTO" | "ENTREGADO";

const textoCurso = (nombre: string | null | undefined, division?: string | null) =>
  nombre?.trim() ? `${nombre.trim()}${division?.trim() ? ` ${division.trim()}` : ""}` : null;

function etiquetaDeItem(productType: string, size: string | null, quantity: number): string {
  const base = productType === "DIGITAL" ? "Digital" : size?.trim() || "Impresa";
  return quantity > 1 ? `${base} ×${quantity}` : base;
}

/** El pedido que corresponde a un código de QR, o null si el código no es válido. */
export async function cargarEntregaPorQr(codigo: string): Promise<EntregaPorQr | null> {
  const limpio = codigo.trim();
  if (!limpio) return null;
  const secreto = secretoDeEntrega();
  const canje = secreto ? leerCodigoDeCanje(limpio, secreto) : null;
  return canje ? cargarCanje(canje) : cargarItemDeTienda(limpio);
}

async function cargarCanje(orderId: number): Promise<EntregaPorQr | null> {
  const [pedido, pack, disenos, copias] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        albumId: true,
        buyerUserId: true,
        buyerEmail: true,
        buyerName: true,
        album: {
          select: {
            userId: true,
            title: true,
            schoolId: true,
            school: { select: { name: true } },
            user: { select: { name: true, companyName: true } },
          },
        },
        items: { select: { photoId: true, productType: true, size: true, quantity: true }, orderBy: { id: "asc" } },
      },
    }),
    // El pack cobrado por fuera es el pedido de preventa; éste es su canje.
    prisma.order.findFirst({
      where: { redemptionOrderId: orderId },
      select: { buyerName: true, buyerUserId: true, buyerEmail: true, redemptionPaymentRefsJson: true, preCompraPaymentRef: true },
    }),
    prisma.designProject.findMany({
      where: { albumOrderId: orderId },
      select: { id: true, status: true, sentToPrintAt: true, printedAt: true, deliveredAt: true },
      orderBy: { id: "asc" },
    }),
    prisma.schoolCopiesPrintJob.findUnique({ where: { orderId } }),
  ]);
  if (!pedido?.album) return null;
  // Sin pack: puede ser una copia que la familia compró aparte (lleva el alumno de su canje).
  const compraAparte = pack ? null : (await comprasAparteEscolares({ orderIds: [orderId] }))[0] ?? null;
  if (!pack && !compraAparte) return null;
  const externo = pack ? parseExternalPreventaRefs(pack.redemptionPaymentRefsJson) : null;

  const alumnoDelPack = pack ? (await alumnosDePacks([pack]))[0] : null;

  const porFoto = new Map<number, string[]>();
  for (const it of pedido.items) {
    porFoto.set(it.photoId, [...(porFoto.get(it.photoId) ?? []), etiquetaDeItem(String(it.productType), it.size, it.quantity)]);
  }
  // Comprador: el del pedido del canje y, si éste no tiene ni cuenta ni correo, el del pack.
  const delPedido = { userId: pedido.buyerUserId ?? null, email: pedido.buyerEmail?.trim() || null };
  const comprador =
    delPedido.userId == null && !delPedido.email && pack
      ? { userId: pack.buyerUserId ?? null, email: pack.buyerEmail?.trim() || null }
      : delPedido;
  const digitales = pedido.items.some((it) => String(it.productType) === "DIGITAL");
  const tieneCopiasFisicas = pedido.items.some((it) => String(it.productType) !== "DIGITAL");
  const paso = ubicarPedido({
    kind: "PACK_EXTERNO",
    canjeado: true,
    disenos,
    tieneCopiasFisicas,
    copias:
      tieneCopiasFisicas && disenos.length === 0
        ? {
            sentToPrintAt: copias?.sentToPrintAt ?? null,
            printedAt: copias?.printedAt ?? null,
            deliveredAt: copias?.deliveredAt ?? null,
          }
        : null,
  });
  return {
    tipo: "CANJE",
    id: orderId,
    albumId: pedido.albumId,
    fotografoId: pedido.album.userId,
    alumno: alumnoDelPack?.alumno || compraAparte?.alumno || nombreDeRespaldoDelAlumno(pack?.buyerName) || "—",
    curso: textoCurso(alumnoDelPack?.curso ?? compraAparte?.curso),
    escuela: pedido.album.school?.name?.trim() || externo?.schoolName?.trim() || compraAparte?.escuela || null,
    paso,
    fotos: [...porFoto.entries()].map(([photoId, tipos]) => ({ photoId, tipos })),
    disenos: disenos.map((d) => d.id),
    fotografo: nombreDelFotografo(pedido.album.user),
    schoolId: pedido.album.schoolId ?? null,
    albumTitulo: pedido.album.title?.trim() || null,
    cliente: nombreSinContacto(pack?.buyerName?.trim() || compraAparte?.buyerName?.trim() || pedido.buyerName?.trim() || ""),
    pedido: orderId,
    comprador,
    items: pedido.items.map((it) => ({
      tipo: String(it.productType) === "DIGITAL" ? ("DIGITAL" as const) : ("IMPRESA" as const),
      medida: it.size?.trim() || null,
      cantidad: it.quantity,
    })),
    orderConDigitales: digitales ? { orderId, albumId: pedido.albumId } : null,
    copiasJobId: copias?.id ?? null,
  };
}

async function cargarItemDeTienda(token: string): Promise<EntregaPorQr | null> {
  const item = await prisma.preCompraOrderItem.findUnique({
    where: { fulfillmentQrToken: token },
    select: {
      id: true,
      status: true,
      order: {
        select: {
          id: true,
          status: true,
          albumId: true,
          studentFirstName: true,
          studentLastName: true,
          buyerName: true,
          buyerEmail: true,
          buyerUserId: true,
          schoolCourse: { select: { name: true, division: true } },
          studentCourseSnapshot: true,
          studentDivisionSnapshot: true,
          album: {
            select: {
              userId: true,
              title: true,
              schoolId: true,
              school: { select: { name: true } },
              user: { select: { name: true, companyName: true } },
            },
          },
        },
      },
      designProject: {
        select: {
          id: true,
          status: true,
          sentToPrintAt: true,
          printedAt: true,
          deliveredAt: true,
          currentRevision: { select: { dataJson: true } },
        },
      },
    },
  });
  if (!item?.order.album) return null;
  const d = item.designProject;
  // Si la familia ya canjeó todos sus packs y el ítem no avanzó, sigue como su canje: igual que el panel.
  const canjeCompleto = (await canjesDeTienda([item.order.id])).get(item.order.id) ?? null;
  const avanceDelCanje = canjeCompleto != null ? ((await avanceDeCanjes([canjeCompleto])).get(canjeCompleto) ?? null) : null;
  const paso = ubicarPedido({
    kind: "TIENDA_ESCOLAR",
    orderStatus: String(item.order.status),
    items: [{ status: String(item.status), diseno: d ? { status: d.status, sentToPrintAt: d.sentToPrintAt, printedAt: d.printedAt, deliveredAt: d.deliveredAt } : null }],
    canje: avanceDelCanje,
  });
  // En la tienda escolar las fotos que van son las del librito.
  // Lo mismo que dice la etiqueta: copias y digitales del canje asociado a la preventa, más el librito.
  const canjeId = (await canjeDePreventas([item.order.id])).get(item.order.id) ?? null;
  const itemsDelCanje = canjeId != null ? ((await itemsDeCanjes([canjeId])).get(canjeId) ?? []) : [];
  const canjeAlbumId =
    canjeId != null && itemsDelCanje.some((it) => it.tipo === "DIGITAL")
      ? ((await prisma.order.findUnique({ where: { id: canjeId }, select: { albumId: true } }))?.albumId ?? item.order.albumId)
      : null;
  const photoIds = d ? (parseDesignV2Data(d.currentRevision?.dataJson)?.photoIds ?? []) : [];
  return {
    tipo: "TIENDA",
    id: item.id,
    albumId: item.order.albumId,
    fotografoId: item.order.album.userId,
    alumno: [item.order.studentFirstName, item.order.studentLastName].filter(Boolean).join(" ").trim() || "—",
    curso: (() => {
      const c = cursoDelPedido(item.order);
      return textoCurso(c?.name, c?.division);
    })(),
    escuela: item.order.album.school?.name?.trim() || null,
    paso,
    fotos: [...new Set(photoIds)].map((photoId) => ({ photoId, tipos: ["Librito"] })),
    disenos: d ? [d.id] : [],
    fotografo: nombreDelFotografo(item.order.album.user),
    schoolId: item.order.album.schoolId ?? null,
    albumTitulo: item.order.album.title?.trim() || null,
    cliente: nombreSinContacto(item.order.buyerName?.trim() || ""),
    comprador: { userId: item.order.buyerUserId ?? null, email: item.order.buyerEmail?.trim() || null },
    pedido: item.order.id,
    items: itemsDelCanje,
    orderConDigitales: canjeId != null && canjeAlbumId != null ? { orderId: canjeId, albumId: canjeAlbumId } : null,
    copiasJobId: null,
  };
}

/** Qué acciones tiene sentido ofrecer según el paso en que está el pedido. */
export function accionesPosibles(paso: UbicacionEnEmbudo): { listo: boolean; entregado: boolean } {
  const orden = ["POR_CANJEAR", "REVISAR_DISENO", "CAMBIOS_PEDIDOS", "PARA_IMPRIMIR", "EN_IMPRENTA", "PARA_ENTREGAR", "ENTREGADO"];
  const i = orden.indexOf(paso);
  // Desde que está aprobado ("Para imprimir") ya se puede embolsar y entregar.
  return { listo: i >= 3 && i < 5, entregado: i >= 3 && i < 6 };
}

export const TITULO_PASO = (paso: UbicacionEnEmbudo) =>
  paso in INFO_PASOS ? INFO_PASOS[paso as keyof typeof INFO_PASOS].titulo : paso === "CANCELADO" ? "Cancelado" : "Pago pendiente";

/**
 * Marca el pedido "Listo para entregar" (impreso y en la escuela) o "Entregado". Quién puede
 * hacerlo lo decide quien llama. Devuelve false si el pedido no está en un paso que lo permita.
 */
export async function marcarEntregaPorQr(e: EntregaPorQr, accion: AccionDeEntrega): Promise<boolean> {
  const posibles = accionesPosibles(e.paso);
  if (accion === "LISTO" ? !posibles.listo : !posibles.entregado) return false;
  const ahora = new Date();

  if (e.tipo === "TIENDA") {
    await prisma.$transaction([
      prisma.preCompraOrderItem.update({
        where: { id: e.id },
        data: { status: accion === "LISTO" ? "AT_SCHOOL" : "DELIVERED" },
      }),
      ...(e.disenos.length
        ? [
            prisma.designProject.updateMany({ where: { id: { in: e.disenos }, printedAt: null }, data: { printedAt: ahora } }),
            ...(accion === "ENTREGADO"
              ? [prisma.designProject.updateMany({ where: { id: { in: e.disenos } }, data: { deliveredAt: ahora } })]
              : []),
          ]
        : []),
    ]);
    return true;
  }

  // Canje: los libritos guardan su avance en el diseño; las copias sueltas, en su fila de avance.
  if (e.disenos.length) {
    await prisma.designProject.updateMany({ where: { id: { in: e.disenos }, printedAt: null }, data: { printedAt: ahora } });
    if (accion === "ENTREGADO") {
      await prisma.designProject.updateMany({ where: { id: { in: e.disenos } }, data: { deliveredAt: ahora } });
    }
    return true;
  }
  const actual = await prisma.schoolCopiesPrintJob.findUnique({ where: { orderId: e.id } });
  const fechas = {
    sentToPrintAt: actual?.sentToPrintAt ?? ahora,
    printedAt: actual?.printedAt ?? ahora,
    ...(accion === "ENTREGADO" ? { deliveredAt: ahora } : {}),
  };
  await prisma.schoolCopiesPrintJob.upsert({
    where: { orderId: e.id },
    create: { orderId: e.id, photographerUserId: e.fotografoId, ...fechas },
    update: fechas,
  });
  return true;
}
