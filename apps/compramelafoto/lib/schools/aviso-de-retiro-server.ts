/**
 * Aviso «Listo para retirar» (servidor): a quién le llega, el envío del correo y la marca que pasa
 * el pedido de «Para entregar» a «Listo para retirar». La parte pura está en `aviso-de-retiro.ts`.
 *
 * Un pedido avisado tiene una fila en `SchoolPickupNotice` (por tipo e id del pedido). Volver a
 * avisar la actualiza; volver a «Para entregar» la borra.
 */

import { prisma } from "@/lib/prisma";
import { queueEmail } from "@/lib/email-queue";
import { isPlaceholderEmail, parseExternalPreventaRefs } from "@/lib/canje-externo/external-preventa";
import { comprasAparteEscolares } from "@/lib/orders/print-export/extras-de-la-familia";
import {
  ASUNTO_POR_DEFECTO,
  MENSAJE_POR_DEFECTO,
  armarCorreoDeRetiro,
  problemaDelAviso,
  type DatosDelPedido,
  type PedidoDeRetiro,
  type ResultadoDelAvisoParaPantalla,
} from "./aviso-de-retiro";
import { textoCurso } from "./embudo-pedidos-escolares";

export type MensajeDeRetiro = { asunto: string; mensaje: string; guardado: boolean };

/** El último mensaje que usó el fotógrafo o, si nunca mandó uno, el de ejemplo. */
export async function cargarMensajeDeRetiro(photographerId: number): Promise<MensajeDeRetiro> {
  const m = await prisma.schoolPickupMessage.findUnique({
    where: { photographerUserId: photographerId },
    select: { subject: true, body: true },
  });
  return m
    ? { asunto: m.subject, mensaje: m.body, guardado: true }
    : { asunto: ASUNTO_POR_DEFECTO, mensaje: MENSAJE_POR_DEFECTO, guardado: false };
}

const clave = (p: { kind: string; id: number }) => `${p.kind}-${p.id}`;

/** Los avisos de retiro de estos pedidos, por clave «TIPO-id». */
export async function avisosDeRetiro(
  pedidos: PedidoDeRetiro[],
): Promise<Map<string, { sentAt: Date; sendCount: number }>> {
  if (pedidos.length === 0) return new Map();
  const filas = await prisma.schoolPickupNotice.findMany({
    where: { OR: pedidos.map((p) => ({ orderKind: p.kind, orderId: p.id })) },
    select: { orderKind: true, orderId: true, sentAt: true, sendCount: true },
  });
  return new Map(filas.map((f) => [clave({ kind: f.orderKind, id: f.orderId }), { sentAt: f.sentAt, sendCount: f.sendCount }]));
}

type Destinatario = PedidoDeRetiro & {
  email: string | null;
  demo: boolean;
  datos: Omit<DatosDelPedido, "fotografo">;
};

function correoReal(...emails: Array<string | null | undefined>): string | null {
  for (const e of emails) if (e?.includes("@") && !isPlaceholderEmail(e)) return e.trim();
  return null;
}

/** Los pedidos elegidos que son de este fotógrafo, con el correo y los datos de cada familia. */
async function destinatarios(photographerId: number, pedidos: PedidoDeRetiro[]): Promise<Destinatario[]> {
  const idsDe = (k: PedidoDeRetiro["kind"]) => pedidos.filter((p) => p.kind === k).map((p) => p.id);
  const [tienda, packs, compras] = await Promise.all([
    idsDe("TIENDA_ESCOLAR").length
      ? prisma.preCompraOrder.findMany({
          where: { id: { in: idsDe("TIENDA_ESCOLAR") }, album: { userId: photographerId } },
          select: {
            id: true,
            buyerEmail: true,
            buyerName: true,
            isTest: true,
            studentFirstName: true,
            studentLastName: true,
            schoolCourse: { select: { name: true, division: true } },
            album: { select: { school: { select: { name: true } } } },
          },
        })
      : [],
    idsDe("PACK_EXTERNO").length
      ? prisma.order.findMany({
          where: { id: { in: idsDe("PACK_EXTERNO") }, album: { userId: photographerId } },
          select: {
            id: true,
            buyerEmail: true,
            buyerName: true,
            isTest: true,
            redemptionOrderId: true,
            redemptionPaymentRefsJson: true,
            album: { select: { school: { select: { name: true } } } },
          },
        })
      : [],
    idsDe("COMPRA_APARTE").length
      ? comprasAparteEscolares({ photographerId, orderIds: idsDe("COMPRA_APARTE") })
      : [],
  ]);
  // El pack cobrado por fuera no tiene correo real hasta que la familia canjea: se usa el del canje.
  const canjes = packs.map((p) => p.redemptionOrderId).filter((id): id is number => id != null);
  const correosDeCanje = new Map(
    (canjes.length
      ? await prisma.order.findMany({ where: { id: { in: canjes } }, select: { id: true, buyerEmail: true } })
      : []
    ).map((o) => [o.id, o.buyerEmail]),
  );

  const out: Destinatario[] = [];
  for (const o of tienda) {
    out.push({
      kind: "TIENDA_ESCOLAR",
      id: o.id,
      email: correoReal(o.buyerEmail),
      demo: o.isTest,
      datos: {
        familia: o.buyerName,
        alumno: [o.studentFirstName, o.studentLastName].filter(Boolean).join(" ").trim() || null,
        curso: textoCurso(o.schoolCourse),
        colegio: o.album?.school?.name ?? null,
      },
    });
  }
  for (const p of packs) {
    const externo = parseExternalPreventaRefs(p.redemptionPaymentRefsJson);
    out.push({
      kind: "PACK_EXTERNO",
      id: p.id,
      email: correoReal(p.redemptionOrderId != null ? correosDeCanje.get(p.redemptionOrderId) : null, p.buyerEmail),
      demo: p.isTest,
      datos: {
        familia: p.buyerName ?? externo?.parentName ?? null,
        alumno: externo?.studentName ?? null,
        curso: externo?.courseName ?? null,
        colegio: p.album?.school?.name ?? externo?.schoolName ?? null,
      },
    });
  }
  for (const c of compras) {
    out.push({
      kind: "COMPRA_APARTE",
      id: c.orderId,
      email: correoReal(c.buyerEmail),
      demo: false,
      datos: { familia: c.buyerName, alumno: c.alumno, curso: c.curso, colegio: c.escuela },
    });
  }
  return out;
}

export type ResultadoDelAviso = ResultadoDelAvisoParaPantalla;

/**
 * Manda el aviso de retiro a las familias de los pedidos elegidos y los pasa a «Listo para
 * retirar». Guarda el mensaje para ofrecérselo la próxima vez. Las DEMO nunca reciben correo.
 */
export async function avisarRetiro(params: {
  photographerId: number;
  pedidos: PedidoDeRetiro[];
  asunto: string;
  mensaje: string;
  now?: Date;
}): Promise<ResultadoDelAviso> {
  const problema = problemaDelAviso(params.asunto, params.mensaje);
  if (problema) throw new AvisoInvalido(problema);
  const now = params.now ?? new Date();
  const fotografo = await prisma.user.findUnique({
    where: { id: params.photographerId },
    select: { name: true, email: true },
  });

  await prisma.schoolPickupMessage.upsert({
    where: { photographerUserId: params.photographerId },
    create: { photographerUserId: params.photographerId, subject: params.asunto, body: params.mensaje },
    update: { subject: params.asunto, body: params.mensaje },
  });

  const lista = await destinatarios(params.photographerId, params.pedidos);
  let enviados = 0;
  let sinCorreo = 0;
  for (const d of lista) {
    const email = d.demo ? null : d.email;
    if (email) {
      const correo = armarCorreoDeRetiro(
        { asunto: params.asunto, mensaje: params.mensaje },
        { ...d.datos, fotografo: fotografo?.name ?? null },
      );
      await queueEmail({
        to: email,
        subject: correo.subject,
        body: correo.text,
        htmlBody: correo.html,
        replyTo: fotografo?.email ?? null,
        idempotencyKey: `aviso-retiro-${d.kind}-${d.id}-${now.getTime()}`,
      });
      enviados++;
    } else {
      sinCorreo++;
    }
    await prisma.schoolPickupNotice.upsert({
      where: { orderKind_orderId: { orderKind: d.kind, orderId: d.id } },
      create: { photographerUserId: params.photographerId, orderKind: d.kind, orderId: d.id, email, sentAt: now },
      update: { email, sentAt: now, sendCount: { increment: 1 } },
    });
  }
  return { avisados: lista.length, enviados, sinCorreo };
}

/** Cuántas familias de los pedidos elegidos recibirían el aviso, antes de mandarlo. */
export async function contarDestinatariosDeRetiro(
  photographerId: number,
  pedidos: PedidoDeRetiro[],
): Promise<{ conCorreo: number; sinCorreo: number }> {
  const lista = await destinatarios(photographerId, pedidos);
  const conCorreo = lista.filter((d) => !d.demo && d.email).length;
  return { conCorreo, sinCorreo: lista.length - conCorreo };
}

/** «Volver a Para entregar»: borra el aviso de estos pedidos (sólo los del fotógrafo). */
export async function borrarAvisosDeRetiro(photographerId: number, pedidos: PedidoDeRetiro[]): Promise<number> {
  if (pedidos.length === 0) return 0;
  const r = await prisma.schoolPickupNotice.deleteMany({
    where: {
      photographerUserId: photographerId,
      OR: pedidos.map((p) => ({ orderKind: p.kind, orderId: p.id })),
    },
  });
  return r.count;
}

export class AvisoInvalido extends Error {}
