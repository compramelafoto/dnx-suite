/**
 * Interesados de un álbum para el conector con Claude: el resumen (sólo cantidades) y los
 * borradores de aviso especial que el fotógrafo envía desde el panel.
 *
 * Este módulo lee el correo de los interesados para cruzarlo con las compras, las bajas y
 * para enviar. Ese dato nunca sale hacia Claude: el conector sólo recibe cantidades.
 */
import type { PrismaClient } from "@prisma/client";
import { queueEmail } from "@/lib/email-queue";
import { nombreDePila } from "./correo";
import {
  armarCorreoAviso,
  clasificarInteresados,
  cupoAvisosRestante,
  evaluarAlbumParaAviso,
  proximoAvisoPosible,
  type ClasificacionInteresados,
  type HechosAlbumAviso,
  type HechosInteresado,
} from "./interesados";
import { limpiarMensaje, venceEl, vencido } from "./reglas";

type Db = PrismaClient;
const MS_DIA = 86_400_000;

function baseUrl(): string {
  return (process.env.APP_BASE_URL || "https://www.compramelafoto.com").replace(/\/+$/, "");
}

const normal = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();

type FilaInteres = {
  id: number;
  email: string;
  firstName: string | null;
  name: string | null;
  lastNotifiedAt: Date | null;
  nextEmailAt: Date | null;
  sentE01: boolean;
  sentE08: boolean;
  selfieKey: string | null;
  biometricDeletedAt: Date | null;
  _count: { faceMatchEvents: number };
};

export async function leerAlbum(db: Db, albumId: number): Promise<(HechosAlbumAviso & { publicSlug: string | null }) | null> {
  const a = await db.album.findUnique({
    where: { id: albumId },
    select: { id: true, userId: true, title: true, deletedAt: true, expiresAt: true, publicSlug: true },
  });
  if (!a) return null;
  const ultimo = await db.manualInterestNotice.findFirst({
    where: { albumId },
    orderBy: { sentAt: "desc" },
    select: { sentAt: true },
  });
  return {
    id: a.id,
    ownerId: a.userId,
    title: a.title,
    borrado: a.deletedAt != null,
    expiresAt: a.expiresAt,
    publicSlug: a.publicSlug,
    ultimoAvisoAt: ultimo?.sentAt ?? null,
  };
}

/** Interesados del álbum con todo lo necesario para decidir (y su correo, sólo para uso interno). */
export async function leerInteresados(
  db: Db,
  albumId: number,
  soloIds?: number[],
): Promise<{ filas: FilaInteres[]; hechos: HechosInteresado[] }> {
  const filas = (await db.albumInterest.findMany({
    where: { albumId, ...(soloIds ? { id: { in: soloIds } } : {}) },
    select: {
      id: true,
      email: true,
      firstName: true,
      name: true,
      lastNotifiedAt: true,
      nextEmailAt: true,
      sentE01: true,
      sentE08: true,
      selfieKey: true,
      biometricDeletedAt: true,
      _count: { select: { faceMatchEvents: true } },
    },
    orderBy: { id: "asc" },
  })) as FilaInteres[];
  const emails = [...new Set(filas.map((f) => normal(f.email)).filter(Boolean))];
  const [pagos, bajas, usuarios] = emails.length
    ? await Promise.all([
        db.order.findMany({
          where: { albumId, status: "PAID", isTest: false },
          select: { buyerEmail: true },
        }),
        db.orderReminderOptOut.findMany({ where: { email: { in: emails } }, select: { email: true } }),
        db.user.findMany({
          where: { email: { in: emails }, unsubscribedAt: { not: null } },
          select: { email: true },
        }),
      ])
    : [[], [], []];
  const compraron = new Set(pagos.map((p) => normal(p.buyerEmail)));
  const conBaja = new Set([...bajas.map((b) => normal(b.email)), ...usuarios.map((u) => normal(u.email))]);
  const hechos = filas.map((f) => {
    const e = normal(f.email);
    return {
      id: f.id,
      compro: compraron.has(e),
      baja: !e || conBaja.has(e),
      automaticoAt: f.lastNotifiedAt,
      conFotos: f._count.faceMatchEvents > 0,
    };
  });
  return { filas, hechos };
}

export type ResumenInteresados = {
  album: string;
  anotados: number;
  compraron: number;
  sinComprar: number;
  conBaja: number;
  conSelfieSinComprar: number;
  conFotosSinComprar: number;
  serie: { sinEmpezar: number; enCurso: number; terminada: number; proximoCorreo: Date | null };
  suscriptosVencimiento: number;
  ultimoAvisoAt: Date | null;
  proximoAvisoPosible: Date | null;
  aptosParaAviso: number;
};

export async function resumenInteresados(
  db: Db,
  fotografoId: number,
  albumId: number,
  ahora: Date,
): Promise<ResumenInteresados | null> {
  const a = await leerAlbum(db, albumId);
  if (!a || a.borrado || a.ownerId !== fotografoId) return null;
  const [{ filas, hechos }, suscriptosVencimiento] = await Promise.all([
    leerInteresados(db, albumId),
    db.albumNotification.count({ where: { albumId } }),
  ]);
  const r: ResumenInteresados = {
    album: a.title,
    anotados: filas.length,
    compraron: 0,
    sinComprar: 0,
    conBaja: 0,
    conSelfieSinComprar: 0,
    conFotosSinComprar: 0,
    serie: { sinEmpezar: 0, enCurso: 0, terminada: 0, proximoCorreo: null },
    suscriptosVencimiento,
    ultimoAvisoAt: a.ultimoAvisoAt,
    proximoAvisoPosible: proximoAvisoPosible(a.ultimoAvisoAt),
    aptosParaAviso: evaluarAlbumParaAviso(a, fotografoId, ahora).ok ? clasificarInteresados(hechos, ahora).aptos.length : 0,
  };
  filas.forEach((f, i) => {
    const h = hechos[i];
    if (h.compro) {
      r.compraron += 1;
      return;
    }
    r.sinComprar += 1;
    if (h.baja) r.conBaja += 1;
    if (f.selfieKey && !f.biometricDeletedAt) r.conSelfieSinComprar += 1;
    if (h.conFotos) r.conFotosSinComprar += 1;
    if (f.sentE08) r.serie.terminada += 1;
    else if (f.sentE01) r.serie.enCurso += 1;
    else r.serie.sinEmpezar += 1;
    if (f.nextEmailAt && f.nextEmailAt > ahora && (!r.serie.proximoCorreo || f.nextEmailAt < r.serie.proximoCorreo)) {
      r.serie.proximoCorreo = f.nextEmailAt;
    }
  });
  return r;
}

export type EvaluacionAviso =
  | { ok: false; error: string }
  | { ok: true; album: string; clasificacion: ClasificacionInteresados };

export async function evaluarAviso(
  db: Db,
  fotografoId: number,
  albumId: number,
  soloConFotos: boolean,
  ahora: Date,
): Promise<EvaluacionAviso> {
  const a = await leerAlbum(db, albumId);
  const ok = evaluarAlbumParaAviso(a, fotografoId, ahora);
  if (!ok.ok) return ok;
  const { hechos } = await leerInteresados(db, albumId);
  const clasificacion = clasificarInteresados(hechos, ahora, soloConFotos);
  if (clasificacion.aptos.length === 0) {
    return { ok: false, error: `En «${a!.title}» no hay interesados que puedan recibir un aviso ahora.` };
  }
  return { ok: true, album: a!.title, clasificacion };
}

export type ResultadoPrepararAviso =
  | { ok: false; error: string }
  | { ok: true; borradorId: string; album: string; clasificacion: ClasificacionInteresados; mensaje: string; venceEl: Date };

export async function prepararAviso(
  db: Db,
  fotografoId: number,
  albumId: number,
  soloConFotos: boolean,
  mensajeCrudo: string,
  ahora: Date,
): Promise<ResultadoPrepararAviso> {
  const mensaje = limpiarMensaje(mensajeCrudo);
  if (mensaje.length < 10) return { ok: false, error: "El mensaje es demasiado corto." };
  const e = await evaluarAviso(db, fotografoId, albumId, soloConFotos, ahora);
  if (!e.ok) return e;
  const vence = venceEl(ahora);
  const d = await db.claudeReminderDraft.create({
    data: {
      userId: fotografoId,
      kind: "INTERESADOS",
      albumId,
      interestIds: e.clasificacion.aptos,
      orderIds: [],
      message: mensaje,
      expiresAt: vence,
    },
    select: { id: true },
  });
  return { ok: true, borradorId: d.id, album: e.album, clasificacion: e.clasificacion, mensaje, venceEl: vence };
}

export type ResultadoEnvioAviso =
  | { ok: false; error: string }
  | { ok: true; enviados: number; omitidos: number; sinCupo: number; fallidos: number };

function esDuplicado(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/** Envía un borrador de aviso a interesados. Vuelve a aplicar todas las reglas. */
export async function enviarAviso(
  db: Db,
  fotografo: { id: number; name: string | null; companyName?: string | null; email: string },
  b: { id: string; albumId: number | null; interestIds: number[]; status: string; expiresAt: Date },
  mensajeEditado: string,
  ahora: Date,
): Promise<ResultadoEnvioAviso> {
  if (b.status !== "PENDING") return { ok: false, error: "Ese borrador ya fue enviado o descartado." };
  if (vencido(b, ahora)) return { ok: false, error: "Ese borrador venció. Pedile a Claude uno nuevo." };
  if (!b.albumId) return { ok: false, error: "No encontré el álbum de ese aviso." };
  const mensaje = limpiarMensaje(mensajeEditado);
  if (mensaje.length < 10) return { ok: false, error: "El mensaje es demasiado corto." };
  const a = await leerAlbum(db, b.albumId);
  const albumOk = evaluarAlbumParaAviso(a, fotografo.id, ahora);
  if (!albumOk.ok) return albumOk;

  const tomado = await db.claudeReminderDraft.updateMany({
    where: { id: b.id, userId: fotografo.id, status: "PENDING" },
    data: { status: "SENT", sentAt: ahora, message: mensaje },
  });
  if (tomado.count === 0) return { ok: false, error: "Ese borrador ya fue enviado o descartado." };

  const { filas, hechos } = await leerInteresados(db, b.albumId, b.interestIds);
  const { aptos } = clasificarInteresados(hechos, ahora);
  const porId = new Map(filas.map((f) => [f.id, f]));
  const enviados24h = await db.manualInterestNotice.count({
    where: { userId: fotografo.id, sentAt: { gt: new Date(ahora.getTime() - MS_DIA) } },
  });
  let cupo = cupoAvisosRestante(enviados24h);
  const nombreFotografo = (fotografo.companyName || fotografo.name || "Tu fotógrafo").trim();
  const enlaceAlbum = `${baseUrl()}/a/${a!.publicSlug || a!.id}`;
  let enviados = 0;
  let sinCupo = 0;
  let fallidos = 0;
  const omitidos = b.interestIds.length - aptos.length;

  for (const interestId of aptos) {
    if (cupo <= 0) {
      sinCupo += 1;
      continue;
    }
    const f = porId.get(interestId);
    if (!f) continue;
    let noticeId: string;
    try {
      const r = await db.manualInterestNotice.create({
        data: { interestId, albumId: b.albumId, draftId: b.id, userId: fotografo.id, sentAt: ahora },
        select: { id: true },
      });
      noticeId = r.id;
    } catch (err) {
      if (esDuplicado(err)) continue;
      throw err;
    }
    const correo = armarCorreoAviso({
      nombre: nombreDePila(f.firstName || f.name),
      fotografo: nombreFotografo,
      album: a!.title,
      mensaje,
      enlaceAlbum,
      enlaceBaja: `${baseUrl()}/recordatorios/baja/${noticeId}`,
    });
    try {
      await queueEmail({
        to: f.email,
        subject: correo.asunto,
        body: correo.texto,
        htmlBody: correo.html,
        priority: 4,
        idempotencyKey: `manual_interest_notice_${b.id}_${interestId}`,
        replyTo: fotografo.email,
      });
    } catch (err) {
      console.error("[avisos-interesados] no se pudo encolar", interestId, err);
      await db.manualInterestNotice.delete({ where: { id: noticeId } }).catch(() => undefined);
      fallidos += 1;
      continue;
    }
    enviados += 1;
    cupo -= 1;
  }
  return { ok: true, enviados, omitidos, sinCupo, fallidos };
}

/** Correo del interesado detrás de un enlace de baja de aviso (o null si el enlace no es de un aviso). */
export async function correoDeAviso(db: Db, noticeId: string): Promise<string | null> {
  const n = await db.manualInterestNotice.findUnique({ where: { id: noticeId }, select: { interestId: true } });
  if (!n) return null;
  const i = await db.albumInterest.findUnique({ where: { id: n.interestId }, select: { email: true } });
  return normal(i?.email) || null;
}

/**
 * Marca como «ya compró» a los interesados que tienen un pedido pagado en el álbum con el
 * mismo correo, y les corta la serie automática. Antes nada lo marcaba: quien compraba
 * seguía recibiendo los correos de «comprá tus fotos».
 */
export async function marcarInteresadosQueCompraron(db: Db): Promise<number> {
  return db.$executeRaw`
    UPDATE "AlbumInterest" i
    SET "hasPurchased" = true, "nextEmailAt" = NULL
    WHERE i."hasPurchased" = false
      AND EXISTS (
        SELECT 1 FROM "Order" o
        WHERE o."albumId" = i."albumId"
          AND o."status" = 'PAID'
          AND o."isTest" = false
          AND lower(trim(o."buyerEmail")) = lower(trim(i."email"))
      )`;
}
