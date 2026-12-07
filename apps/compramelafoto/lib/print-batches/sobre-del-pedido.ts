import "server-only";
import { prisma } from "@/lib/prisma";
import { secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { hashDeToken, leerCodigoDeEntregaDePedido } from "./codigos";
import { leerResumen, nombreDeLaCookie, nombreDelFotografo, tokenConFormatoValido } from "./puerta-del-lab";
import { actorDelSobre, agruparFotos, textoDelEstadoDelPedido, type ActorDelSobre } from "./entrega-del-pedido";
import { direccionDelContacto } from "./puntos-de-retiro";
import { contactoDeRetiroDelPedido } from "./retiro-del-pedido";
import { textoDeContenido } from "./impresos";

/**
 * Lo que abre el QR del sobre de un pedido común: código → `PrintOrder` espejo → su entrada viva en
 * un lote no anulado → el lote. Código adulterado, de otro tipo, o pedido sin lote vivo: null (la
 * página dice «Este código no es válido.» en todos los casos, sin contar más).
 *
 * Lo que se arma acá puede verlo cualquiera que tenga el sobre: nombre del fotógrafo, el cliente
 * sin correo ni teléfono, número de pedido, estado, dónde se retira, qué copias lleva y sus fotos
 * (siempre con marca de agua, ver `/api/pedido/entrega/[codigo]/foto`). Nunca el total.
 */

export type DondeRetirar = { nombre: string; direccion: string | null; horario: string | null };

export type SobreDelPedido = {
  printOrderId: number;
  status: string;
  textoDelEstado: string;
  fotografo: string;
  cliente: string;
  pedido: number | null;
  album: string;
  retiraCliente: boolean;
  dondeRetirar: DondeRetirar | null;
  /** Qué lleva el sobre: «3× 13x18 brillo · 2× 10x15». */
  contenido: string;
  /** Fotos impresas del pedido, con lo que va de cada una («13x18 ×2»). */
  fotos: Array<{ photoId: number; tipos: string[] }>;
  /** Quién compró (para saber si el que escanea es el cliente); no viaja al navegador. */
  comprador: { userId: number | null; email: string | null };
  /** Cuántas fotos digitales trae el pedido del álbum, y de qué pedido (null si no hay ninguna). */
  digitales: { cantidad: number; orderId: number } | null;
  /** Sólo para decidir el actor en el servidor; no viajan al navegador. */
  interno: { batchId: number; photographerId: number; labId: number | null; tokenHash: string | null; albumId: number | null };
};

export type ErrorDeSecreto = { sinSecreto: true };

export async function cargarSobre(codigo: string): Promise<SobreDelPedido | ErrorDeSecreto | null> {
  const secreto = secretoDeEntrega();
  if (!secreto) return { sinSecreto: true };
  const printOrderId = leerCodigoDeEntregaDePedido(String(codigo || ""), secreto);
  if (printOrderId == null) return null;

  const entry = await prisma.printBatchEntry.findFirst({
    where: { printOrderId, quitadoAt: null, batch: { estado: { not: "ANULADO" } } },
    orderBy: { id: "desc" },
    select: {
      albumOrderId: true, retiraCliente: true, pickupLabContactId: true, resumen: true,
      printOrder: { select: { status: true, clientId: true, customerEmail: true } },
      batch: {
        select: {
          id: true, photographerId: true, labId: true, tokenHash: true, labContactId: true,
          photographer: { select: { name: true, companyName: true } },
        },
      },
    },
  });
  if (!entry || !entry.printOrder) return null;

  const r = leerResumen(entry.resumen);
  let dondeRetirar: DondeRetirar | null = null;
  if (entry.retiraCliente) {
    // Punto desactivado o que dejó de serlo: el predeterminado activo (la misma regla que el correo).
    const c = await contactoDeRetiroDelPedido(entry.batch.photographerId, entry.pickupLabContactId, entry.batch.labContactId);
    if (c) {
      dondeRetirar = {
        nombre: c.nombre?.trim() || c.lab?.name?.trim() || "El laboratorio",
        direccion: direccionDelContacto(c),
        horario: c.horario?.trim() || null,
      };
    }
  }

  const { albumId, fotos, comprador, digitales } = await fotosDelPedido(entry.albumOrderId);
  const status = entry.printOrder.status;
  return {
    printOrderId,
    status,
    textoDelEstado: textoDelEstadoDelPedido(status),
    fotografo: nombreDelFotografo(entry.batch.photographer),
    cliente: r.cliente,
    pedido: r.pedido ?? entry.albumOrderId,
    album: r.album,
    retiraCliente: entry.retiraCliente,
    dondeRetirar,
    contenido: textoDeContenido(r.copias),
    fotos,
    // El pedido del álbum manda; si falta, el cliente del pedido espejo.
    comprador: {
      userId: comprador.userId ?? entry.printOrder.clientId ?? null,
      email: comprador.email || entry.printOrder.customerEmail?.trim() || null,
    },
    digitales,
    interno: {
      batchId: entry.batch.id,
      photographerId: entry.batch.photographerId,
      labId: entry.batch.labId,
      tokenHash: entry.batch.tokenHash,
      albumId,
    },
  };
}

/** Las fotos impresas del pedido del álbum (sin las digitales), cada una con lo que lleva, y quién lo compró. */
async function fotosDelPedido(albumOrderId: number | null): Promise<{
  albumId: number | null;
  fotos: SobreDelPedido["fotos"];
  comprador: SobreDelPedido["comprador"];
  digitales: SobreDelPedido["digitales"];
}> {
  const vacio = { albumId: null, fotos: [], comprador: { userId: null, email: null }, digitales: null };
  if (albumOrderId == null) return vacio;
  const pedido = await prisma.order.findUnique({
    where: { id: albumOrderId },
    select: {
      albumId: true,
      buyerUserId: true,
      buyerEmail: true,
      items: { select: { photoId: true, size: true, quantity: true, productType: true }, orderBy: { id: "asc" } },
    },
  });
  if (!pedido) return vacio;
  const digitales = pedido.items.filter((it) => String(it.productType) === "DIGITAL");
  return {
    albumId: pedido.albumId,
    fotos: agruparFotos(pedido.items.filter((it) => String(it.productType) !== "DIGITAL")),
    comprador: { userId: pedido.buyerUserId ?? null, email: pedido.buyerEmail?.trim() || null },
    digitales: digitales.length ? { cantidad: digitales.reduce((s, it) => s + it.quantity, 0), orderId: albumOrderId } : null,
  };
}

export function esErrorDeSecreto(x: unknown): x is ErrorDeSecreto {
  return !!x && typeof x === "object" && (x as ErrorDeSecreto).sinSecreto === true;
}

/**
 * Quién abrió el QR, con la sesión (si hay) y la cookie del lote que dejó la puerta del
 * laboratorio (`lab_lote_<batchId>`, el token en claro; vale si su hash es el `tokenHash` del lote).
 */
export function actorParaElSobre(
  sobre: SobreDelPedido,
  auth: { id: number; labId?: number } | null,
  leerCookie: (nombre: string) => string | undefined,
): ActorDelSobre {
  const { photographerId, labId, tokenHash, batchId } = sobre.interno;
  const cookie = leerCookie(nombreDeLaCookie(batchId));
  return actorDelSobre({
    esDueno: auth != null && auth.id === photographerId,
    esCuentaDelLab: auth?.labId != null && labId != null && auth.labId === labId,
    tieneCookieDelLote: tokenHash != null && tokenConFormatoValido(cookie) && hashDeToken(cookie) === tokenHash,
  });
}
