import "server-only";
import { prisma, type Prisma } from "@/lib/prisma";
import { marcarEntregado, marcarListoParaRetirar } from "@/lib/print-batches/servicio";
import { marcarEntregaPorQr, type EntregaPorQr } from "@/lib/school-fulfillment/entrega-por-qr";
import type { UbicacionEnEmbudo } from "@/lib/schools/embudo-pedidos-escolares";
import type { Accion, Actor, TipoDePedido } from "./reglas";
import type { PedidoDelSobre } from "./resolver";
import { ejecutarAccionCon, registrarEnEscuelaCon, type DbDeEventos } from "./servicio-nucleo";

/**
 * QR único de entrega: acciones sobre el pedido e historial (`EntregaEvento`). Quién puede hacer
 * qué lo decide `accionesPermitidas` (se vuelve a chequear acá); el correo al cliente sólo sale en
 * pedidos comunes (`marcarListoParaRetirar`), nunca en escolares.
 */

type Cliente = Prisma.TransactionClient | typeof prisma;

function dbDe(c: Cliente, enTransaccion: boolean): DbDeEventos {
  return {
    existeEvento: async (tipo, pedidoId, evento) =>
      (await c.entregaEvento.findFirst({ where: { tipoPedido: tipo, pedidoId, evento }, select: { id: true } })) != null,
    crearEvento: async (d) => {
      await c.entregaEvento.create({ data: { tipoPedido: d.tipo, pedidoId: d.pedidoId, evento: d.evento, userId: d.userId, nota: d.nota, dispositivoId: d.dispositivoId } });
    },
    moverAParaEntregar: (p) => moverAParaEntregar(c, p),
    transaccion: (fn) =>
      enTransaccion
        ? fn(dbDe(c, true))
        : (prisma.$transaction((tx) => fn(dbDe(tx, true))) as ReturnType<typeof fn>),
  };
}

/** Pasa el pedido escolar a «Para entregar»: tienda, ítem `AT_SCHOOL` + `printedAt` de diseños; canje, `printedAt` del diseño o de la fila de copias. */
async function moverAParaEntregar(c: Cliente, p: PedidoDelSobre): Promise<void> {
  const ahora = new Date();
  const disenos = p.disenos;
  if (p.tipo === "ESCOLAR_TIENDA" && p.interno.itemTiendaId != null) {
    await c.preCompraOrderItem.update({ where: { id: p.interno.itemTiendaId }, data: { status: "AT_SCHOOL" } });
  }
  if (disenos.length) {
    await c.designProject.updateMany({ where: { id: { in: disenos }, printedAt: null }, data: { printedAt: ahora } });
    return;
  }
  if (p.tipo === "ESCOLAR_CANJE" && p.interno.orderCanjeId != null) {
    const orderId = p.interno.orderCanjeId;
    const actual = await c.schoolCopiesPrintJob.findUnique({ where: { orderId } });
    const fechas = { sentToPrintAt: actual?.sentToPrintAt ?? ahora, printedAt: actual?.printedAt ?? ahora };
    await c.schoolCopiesPrintJob.upsert({
      where: { orderId },
      create: { orderId, photographerUserId: p.duenoId, ...fechas },
      update: fechas,
    });
  }
}

/** Registra «En poder de la escuela» una sola vez y, si `mover`, lo pasa a «Para entregar» (todo en una transacción). No envía correos. */
export async function registrarEnEscuela(p: PedidoDelSobre, userId: number, mover: boolean): Promise<{ registrado: boolean }> {
  return registrarEnEscuelaCon(dbDe(prisma, false), p, userId, mover);
}

/** Lo que `marcarEntregaPorQr` necesita de la entrega, armado desde el pedido ya resuelto. */
function comoEntrega(p: PedidoDelSobre): EntregaPorQr {
  return {
    tipo: p.tipo === "ESCOLAR_TIENDA" ? "TIENDA" : "CANJE",
    id: (p.tipo === "ESCOLAR_TIENDA" ? p.interno.itemTiendaId : p.interno.orderCanjeId) ?? 0,
    fotografoId: p.duenoId,
    paso: p.reglas.pasoEscolar as UbicacionEnEmbudo,
    disenos: p.disenos,
  } as EntregaPorQr;
}

/** Hace la acción (volviendo a chequear que el actor pueda) y deja el evento en el historial. */
export async function ejecutarAccion(
  p: PedidoDelSobre,
  actor: Actor,
  accion: Accion,
  userId: number | null,
  dispositivo: { id: number; nombre: string } | null = null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return ejecutarAccionCon(
    {
      listoComun: marcarListoParaRetirar,
      entregadoComun: marcarEntregado,
      marcarEscolar: (ped, a) => marcarEntregaPorQr(comoEntrega(ped), a),
      crearEvento: dbDe(prisma, false).crearEvento,
    },
    p,
    actor,
    accion,
    userId,
    dispositivo,
  );
}

/** Desde cuándo y quién tiene cada pedido en la escuela (el primer `EN_ESCUELA`). */
export async function enEscuelaDe(tipo: TipoDePedido, ids: number[]): Promise<Map<number, { nombre: string; at: Date }>> {
  const salida = new Map<number, { nombre: string; at: Date }>();
  if (!ids.length) return salida;
  const eventos = await prisma.entregaEvento.findMany({
    where: { tipoPedido: tipo, pedidoId: { in: ids }, evento: "EN_ESCUELA" },
    orderBy: { id: "asc" },
    select: { pedidoId: true, userId: true, createdAt: true },
  });
  const userIds = [...new Set(eventos.map((e) => e.userId).filter((u): u is number => u != null))];
  const usuarios = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const nombres = new Map(usuarios.map((u) => [u.id, u.name?.trim() || ""]));
  for (const e of eventos) {
    if (salida.has(e.pedidoId)) continue;
    salida.set(e.pedidoId, { nombre: (e.userId != null ? nombres.get(e.userId) : "") || "—", at: e.createdAt });
  }
  return salida;
}
