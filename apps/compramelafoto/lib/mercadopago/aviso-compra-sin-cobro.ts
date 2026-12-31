/**
 * Alguien quiso comprar y el vendedor no tiene Mercado Pago conectado.
 *
 * Al comprador se le explica con palabras suyas (no puede conectar nada) y al vendedor se le
 * manda un correo con los datos de contacto, para que conecte la cuenta y no pierda la venta.
 * Origen: álbum 1954, 24 intentos seguidos entre el 17 y el 22/12/2026 sin que nadie avisara.
 */
import { prisma } from "@/lib/prisma";
import { queueEmail } from "@/lib/email-queue";
import { escapeHtml } from "@/lib/preventa-canjeable/pack-access-email-content";
import { albumEnPiloto } from "@/lib/split-1n-piloto/config";
import { cargarConfigPiloto } from "@/lib/split-1n-piloto/receptores-clf";

export const COMPRA_SIN_COBRO_ERROR =
  "Por el momento este álbum no puede recibir pagos. No se te cobró nada. Ya le avisamos al fotógrafo: probá de nuevo más tarde.";

/** Tope de correos por vendedor y por día: un álbum muy visitado no le llena la casilla. */
export const MAX_AVISOS_POR_DIA = 10;

type Comprador = { email: string; name?: string | null; phone?: string | null };

function diaArgentino(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(now);
}

/**
 * El piloto Split 1:N le cobra al receptor que dio su consentimiento, aunque no haya
 * una clave de Mercado Pago guardada: esa venta no se frena. Ante la duda, `false`.
 */
export async function puedeCobrarPorPiloto(albumId: number, photographerUserId: number | null): Promise<boolean> {
  if (photographerUserId == null) return false;
  try {
    const config = await cargarConfigPiloto();
    return config.enabled && albumEnPiloto(config, albumId) && config.receiverByUserId.has(photographerUserId);
  } catch {
    return false;
  }
}

export function armarAvisoCompraSinCobro(params: {
  albumTitle: string;
  buyer: Comprador;
  connectUrl: string;
}): { subject: string; body: string; htmlBody: string } {
  const album = params.albumTitle.replace(/\s+/g, " ").trim() || "tu álbum";
  const contacto = [params.buyer.name, params.buyer.email, params.buyer.phone]
    .map((v) => v?.replace(/\s+/g, " ").trim())
    .filter((v): v is string => Boolean(v))
    .join(" · ");
  const parrafos = [
    `Alguien quiso comprar en tu álbum «${album}» y no pudo pagar, porque tu cuenta de Mercado Pago no está conectada a ComprameLaFoto.`,
    `Mientras no la conectes, ese álbum no puede vender. Se conecta desde acá: ${params.connectUrl}`,
    `Cuando la conectes, escribile a quien quiso comprar para que vuelva a intentarlo: ${contacto}`,
  ];
  const link = escapeHtml(params.connectUrl);
  return {
    subject: "No pudieron comprarte: falta conectar Mercado Pago",
    body: parrafos.join("\n\n"),
    htmlBody: parrafos
      .map((p) => `<p>${escapeHtml(p).replace(link, `<a href="${link}">${link}</a>`)}</p>`)
      .join(""),
  };
}

/** Encola el correo al vendedor. Uno por comprador, álbum y día. Nunca lanza. */
export async function avisarCompraSinCobro(params: {
  albumId: number;
  photographerUserId: number | null;
  eventId: number | null;
  /** Código de `resolveAlbumOrderMercadoPagoCredentials`: dice a quién le falta conectar. */
  code: string;
  buyer: Comprador;
  now?: Date;
}): Promise<void> {
  try {
    let sellerId = params.photographerUserId;
    if (params.code === "ORGANIZER_MP_NOT_CONNECTED" && params.eventId != null) {
      const event = await prisma.event.findUnique({ where: { id: params.eventId }, select: { creatorId: true } });
      sellerId = event?.creatorId ?? null;
    }
    if (sellerId == null) return;

    const prefijo = `mp-desconectado:${sellerId}:${diaArgentino(params.now ?? new Date())}:`;
    const [seller, album, enviados] = await Promise.all([
      prisma.user.findUnique({ where: { id: sellerId }, select: { email: true } }),
      prisma.album.findUnique({ where: { id: params.albumId }, select: { title: true } }),
      prisma.emailQueue.count({ where: { idempotencyKey: { startsWith: prefijo } } }),
    ]);
    if (!seller?.email || enviados >= MAX_AVISOS_POR_DIA) return;

    const appUrl = (process.env.APP_URL || "https://www.compramelafoto.com").replace(/\/+$/, "");
    await queueEmail({
      to: seller.email,
      ...armarAvisoCompraSinCobro({
        albumTitle: album?.title ?? "",
        buyer: params.buyer,
        connectUrl: `${appUrl}/fotografo/configuracion?tab=mercadopago`,
      }),
      priority: 2,
      idempotencyKey: `${prefijo}${params.albumId}:${params.buyer.email.trim().toLowerCase()}`,
    });
  } catch (err: unknown) {
    console.error("[compra-sin-cobro] no se pudo avisar al vendedor", {
      albumId: params.albumId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
