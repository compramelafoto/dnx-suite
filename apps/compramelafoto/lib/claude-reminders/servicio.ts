/**
 * Borradores de recordatorio: Claude los prepara (conector) y el fotógrafo los envía o los
 * descarta desde el panel (/fotografo/recordatorios). El conector nunca envía.
 *
 * Es el único módulo de los recordatorios que lee `buyerEmail`: lo necesita para enviar,
 * para revisar la baja y para descartar pedidos superados. Ese dato nunca sale de acá hacia
 * Claude: el conector sólo recibe números de pedido y nombres de pila.
 */
import type { PrismaClient } from "@prisma/client";
import { isOrderSuperseded } from "@/lib/order-superseded";
import { queueEmail } from "@/lib/email-queue";
import { leerMarcaGrupo } from "@/lib/split-1n-carrito-evento/marca";
import { cobroPilotoEnCurso } from "@/lib/split-1n-piloto/snapshot";
import { armarCorreo, nombreDePila } from "./correo";
import { enmascarar } from "./enmascarar";
import { correoDeAviso, enviarAviso } from "./interesados-servicio";

export { enmascarar };
import {
  clasificar,
  cupoRestante,
  limpiarMensaje,
  MAX_PEDIDOS_POR_BORRADOR,
  venceEl,
  vencido,
  type Clasificacion,
  type HechosPedido,
} from "./reglas";

export const RECORDATORIOS_PATH = "/fotografo/recordatorios";

type Db = PrismaClient;

export type DatosPedido = {
  id: number;
  buyerName: string | null;
  buyerEmail: string;
  totalCents: number;
  albumTitle: string;
  enlaceCompra: string;
};

function baseUrl(): string {
  return (process.env.APP_BASE_URL || "https://www.compramelafoto.com").replace(/\/+$/, "");
}

/** Lee todo lo necesario para decidir y para enviar. */
export async function leerHechos(
  db: Db,
  ids: number[],
): Promise<{ hechos: Map<number, HechosPedido>; datos: Map<number, DatosPedido> }> {
  const hechos = new Map<number, HechosPedido>();
  const datos = new Map<number, DatosPedido>();
  if (ids.length === 0) return { hechos, datos };
  const orders = await db.order.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      albumId: true,
      status: true,
      isTest: true,
      createdAt: true,
      buyerName: true,
      buyerEmail: true,
      buyerUserId: true,
      buyerPhone: true,
      totalCents: true,
      mpInitPoint: true,
      pricingSnapshot: true,
      album: { select: { userId: true, title: true, publicSlug: true } },
      buyerUser: { select: { unsubscribedAt: true } },
      abandonedReminders: { where: { channel: "EMAIL", status: "SENT" }, select: { sentAt: true } },
    },
  });
  const emails = [...new Set(orders.map((o) => o.buyerEmail.trim().toLowerCase()).filter(Boolean))];
  const [manuales, bajas] = await Promise.all([
    db.manualOrderReminder.findMany({ where: { orderId: { in: ids } }, select: { orderId: true } }),
    emails.length
      ? db.orderReminderOptOut.findMany({ where: { email: { in: emails } }, select: { email: true } })
      : Promise.resolve([] as Array<{ email: string }>),
  ]);
  const yaRecordados = new Set(manuales.map((m) => m.orderId));
  const conBaja = new Set(bajas.map((b) => b.email));

  for (const o of orders) {
    const pendiente = o.status === "PENDING" || o.status === "FAILED";
    const superado = pendiente
      ? (
          await isOrderSuperseded(
            {
              id: o.id,
              albumId: o.albumId,
              buyerEmail: o.buyerEmail,
              buyerUserId: o.buyerUserId,
              buyerPhone: o.buyerPhone,
              createdAt: o.createdAt,
            },
            { includePending: true },
          )
        ).superseded
      : false;
    const email = o.buyerEmail.trim().toLowerCase();
    hechos.set(o.id, {
      id: o.id,
      albumOwnerId: o.album.userId,
      status: o.status,
      isTest: o.isTest,
      createdAt: o.createdAt,
      automaticoEnviadoAt: o.abandonedReminders[0]?.sentAt ?? null,
      manualEnviado: yaRecordados.has(o.id),
      bajaPedida: !email || conBaja.has(email) || o.buyerUser?.unsubscribedAt != null,
      superado,
      cobroEspecial: Boolean(leerMarcaGrupo(o.pricingSnapshot)) || cobroPilotoEnCurso(o.pricingSnapshot),
    });
    datos.set(o.id, {
      id: o.id,
      buyerName: o.buyerName,
      buyerEmail: o.buyerEmail,
      totalCents: o.totalCents,
      albumTitle: o.album.title,
      enlaceCompra:
        o.mpInitPoint ||
        (o.album.publicSlug
          ? `${baseUrl()}/a/${o.album.publicSlug}/comprar/resumen?orderId=${o.id}`
          : `${baseUrl()}/a/comprar?orderId=${o.id}`),
    });
  }
  return { hechos, datos };
}

export type ResultadoPreparar =
  | { ok: false; error: string }
  | { ok: true; borradorId: string; clasificacion: Clasificacion; mensaje: string; venceEl: Date };

/** Valida sin guardar (para el resumen previo del conector). */
export async function evaluarPedidos(
  db: Db,
  fotografoId: number,
  ids: number[],
  ahora: Date,
): Promise<Clasificacion> {
  const { hechos } = await leerHechos(db, ids);
  return clasificar(ids, hechos, fotografoId, ahora);
}

export async function prepararBorrador(
  db: Db,
  fotografoId: number,
  ids: number[],
  mensajeCrudo: string,
  ahora: Date,
): Promise<ResultadoPreparar> {
  if (ids.length === 0 || ids.length > MAX_PEDIDOS_POR_BORRADOR) {
    return { ok: false, error: `Indicá entre 1 y ${MAX_PEDIDOS_POR_BORRADOR} pedidos.` };
  }
  const mensaje = limpiarMensaje(mensajeCrudo);
  if (mensaje.length < 10) return { ok: false, error: "El mensaje es demasiado corto." };
  const clasificacion = await evaluarPedidos(db, fotografoId, ids, ahora);
  if (clasificacion.aptos.length === 0) {
    return { ok: false, error: "Ninguno de esos pedidos puede recibir un recordatorio ahora." };
  }
  const vence = venceEl(ahora);
  const d = await db.claudeReminderDraft.create({
    data: { userId: fotografoId, message: mensaje, orderIds: clasificacion.aptos, expiresAt: vence },
    select: { id: true },
  });
  return { ok: true, borradorId: d.id, clasificacion, mensaje, venceEl: vence };
}

export type Borrador = {
  id: string;
  kind: string;
  albumId: number | null;
  interestIds: number[];
  message: string;
  orderIds: number[];
  status: string;
  expiresAt: Date;
  sentAt: Date | null;
  discardedAt: Date | null;
  createdAt: Date;
};

export async function listarBorradores(db: Db, fotografoId: number): Promise<Borrador[]> {
  return db.claudeReminderDraft.findMany({
    where: { userId: fotografoId },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}

export async function borradorDe(db: Db, fotografoId: number, id: string): Promise<Borrador | null> {
  return db.claudeReminderDraft.findFirst({ where: { id, userId: fotografoId } });
}

export async function descartarBorrador(db: Db, fotografoId: number, id: string, ahora: Date): Promise<boolean> {
  const r = await db.claudeReminderDraft.updateMany({
    where: { id, userId: fotografoId, status: "PENDING" },
    data: { status: "DISCARDED", discardedAt: ahora },
  });
  return r.count > 0;
}

export type ResultadoEnvio =
  | { ok: false; error: string }
  | { ok: true; enviados: number; omitidos: Clasificacion["omitidos"]; sinCupo: number; fallidos: number };

function esDuplicado(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/** Envía el borrador (con el texto que dejó el fotógrafo). Vuelve a aplicar todas las reglas. */
export async function enviarBorrador(
  db: Db,
  fotografo: { id: number; name: string | null; companyName?: string | null; email: string },
  id: string,
  mensajeEditado: string,
  ahora: Date,
): Promise<ResultadoEnvio> {
  const b = await borradorDe(db, fotografo.id, id);
  if (!b) return { ok: false, error: "No encontré ese borrador." };
  if (b.status !== "PENDING") return { ok: false, error: "Ese borrador ya fue enviado o descartado." };
  if (vencido(b, ahora)) return { ok: false, error: "Ese borrador venció. Pedile a Claude uno nuevo." };
  if (b.kind === "INTERESADOS") {
    const r = await enviarAviso(db, fotografo, b, mensajeEditado, ahora);
    return r.ok ? { ...r, omitidos: Array.from({ length: r.omitidos }, () => ({ id: 0, motivo: "ya_recordado" as const })) } : r;
  }
  const mensaje = limpiarMensaje(mensajeEditado);
  if (mensaje.length < 10) return { ok: false, error: "El mensaje es demasiado corto." };

  // Se marca primero: si dos pestañas aprietan «Enviar», sólo una sigue.
  const tomado = await db.claudeReminderDraft.updateMany({
    where: { id, userId: fotografo.id, status: "PENDING" },
    data: { status: "SENT", sentAt: ahora, message: mensaje },
  });
  if (tomado.count === 0) return { ok: false, error: "Ese borrador ya fue enviado o descartado." };

  const { hechos, datos } = await leerHechos(db, b.orderIds);
  const { aptos, omitidos } = clasificar(b.orderIds, hechos, fotografo.id, ahora);
  const enviados24h = await db.manualOrderReminder.count({
    where: { userId: fotografo.id, sentAt: { gt: new Date(ahora.getTime() - 86_400_000) } },
  });
  let cupo = cupoRestante(enviados24h);
  const nombreFotografo = (fotografo.companyName || fotografo.name || "Tu fotógrafo").trim();
  let enviados = 0;
  let sinCupo = 0;
  let fallidos = 0;

  for (const orderId of aptos) {
    if (cupo <= 0) {
      sinCupo += 1;
      continue;
    }
    const p = datos.get(orderId);
    if (!p) continue;
    let reminderId: string;
    try {
      const r = await db.manualOrderReminder.create({
        data: { orderId, draftId: b.id, userId: fotografo.id, sentAt: ahora },
        select: { id: true },
      });
      reminderId = r.id;
    } catch (err) {
      if (esDuplicado(err)) {
        omitidos.push({ id: orderId, motivo: "ya_recordado" });
        continue;
      }
      throw err;
    }
    const correo = armarCorreo({
      nombre: nombreDePila(p.buyerName),
      fotografo: nombreFotografo,
      album: p.albumTitle,
      mensaje,
      enlaceCompra: p.enlaceCompra,
      enlaceBaja: `${baseUrl()}/recordatorios/baja/${reminderId}`,
    });
    try {
      await queueEmail({
        to: p.buyerEmail,
        subject: correo.asunto,
        body: correo.texto,
        htmlBody: correo.html,
        priority: 4,
        idempotencyKey: `manual_order_reminder_${orderId}`,
        replyTo: fotografo.email,
      });
    } catch (err) {
      // Sin correo encolado no cuenta como recordado: se libera el pedido.
      console.error("[recordatorios] no se pudo encolar", orderId, err);
      await db.manualOrderReminder.delete({ where: { id: reminderId } }).catch(() => undefined);
      fallidos += 1;
      continue;
    }
    enviados += 1;
    cupo -= 1;
  }
  return { ok: true, enviados, omitidos, sinCupo, fallidos };
}

/** Baja desde el enlace del correo. Devuelve el correo (enmascarado) o null si el enlace no sirve. */
export async function darDeBaja(db: Db, reminderId: string): Promise<string | null> {
  const r = await db.manualOrderReminder.findUnique({ where: { id: reminderId }, select: { orderId: true } });
  if (!r) {
    const email = await correoDeAviso(db, reminderId);
    if (!email) return null;
    await db.orderReminderOptOut.upsert({ where: { email }, create: { email }, update: {} });
    return enmascarar(email);
  }
  const o = await db.order.findUnique({ where: { id: r.orderId }, select: { buyerEmail: true } });
  const email = o?.buyerEmail.trim().toLowerCase();
  if (!email) return null;
  await db.orderReminderOptOut.upsert({ where: { email }, create: { email }, update: {} });
  return enmascarar(email);
}

export async function datosDeBaja(db: Db, reminderId: string): Promise<string | null> {
  const r = await db.manualOrderReminder.findUnique({ where: { id: reminderId }, select: { orderId: true } });
  if (!r) {
    const email = await correoDeAviso(db, reminderId);
    return email ? enmascarar(email) : null;
  }
  const o = await db.order.findUnique({ where: { id: r.orderId }, select: { buyerEmail: true } });
  return o?.buyerEmail ? enmascarar(o.buyerEmail.trim().toLowerCase()) : null;
}


/** Pedidos con nombre de pila (o «Pedido #id») y monto, para mostrar en el panel. */
export async function destinatarios(
  db: Db,
  ids: number[],
  mostrarNombre: boolean,
): Promise<Array<{ id: number; etiqueta: string; totalCents: number; album: string }>> {
  if (ids.length === 0) return [];
  const rows = await db.order.findMany({
    where: { id: { in: ids } },
    select: { id: true, buyerName: true, totalCents: true, album: { select: { title: true } } },
    orderBy: { id: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    etiqueta: (mostrarNombre && nombreDePila(r.buyerName)) || `Pedido #${r.id}`,
    totalCents: r.totalCents,
    album: r.album.title,
  }));
}
