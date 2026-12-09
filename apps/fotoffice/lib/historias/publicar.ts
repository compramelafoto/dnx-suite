import "server-only";
import { prisma, type Prisma } from "@repo/db";
import {
  createInstagramPublishProvider,
  decryptSecret,
  fetchPublishingLimit,
  hasQuotaFor,
  tryLoadSocialMasterKeyFromEnv,
  SocialPublisherError,
  type PublishAsset,
  type PublishResult,
  type SocialAccount,
} from "@repo/social-publisher";
import { leerAjustes } from "./ajustes";
import { urlFirmadaHistoria } from "./almacen-historias";
import { instanteART } from "./plan";
import { HANDLES_DNX } from "./proveedores";
import { galeriaConHistorias, MENSAJE_GALERIA_APAGADA, sacarPendiente } from "./sacar";

export const APLICACION = "FOTOFFICE_HISTORIAS";

/** A la 3.ª falla seguida la historia queda FALLIDA y el panel la muestra con el motivo. */
export const MAX_INTENTOS = 3;

const ART_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

export type ResultadoPublicacion = "PUBLICADA" | "FALLIDA" | "SALTEADA";

/**
 * Próximo horario de publicación (hora argentina) estrictamente posterior a `ahora`.
 * Si hoy ya no queda ninguno, es el primero de mañana.
 */
export function proximoHorario(ahora: Date, horarios: string[]): Date {
  const ordenados = [...horarios].sort();
  const fechaHoy = new Date(ahora.getTime() - ART_MS).toISOString().slice(0, 10);
  for (const h of ordenados) {
    const instante = instanteART(fechaHoy, h);
    if (instante.getTime() > ahora.getTime()) return instante;
  }
  const fechaManana = new Date(ahora.getTime() - ART_MS + DIA_MS).toISOString().slice(0, 10);
  return instanteART(fechaManana, ordenados[0] ?? "10:00");
}

class ErrorDeCuenta extends Error {}

/** Solicitudes que salen solas: programadas sin espera, o con un reintento ya vencido. */
const elegibles = (ahora: Date) => [
  { status: "SCHEDULED" as const, nextRetryAt: null },
  { status: { in: ["SCHEDULED", "FAILED"] as ("SCHEDULED" | "FAILED")[] }, nextRetryAt: { lte: ahora } },
];

/** Traduce el error del proveedor a un texto que entienda quien mira el panel. */
export function mensajeLegible(e: unknown, handle: string): string {
  if (e instanceof ErrorDeCuenta) return e.message;
  const codigo = e instanceof SocialPublisherError ? e.code : "";
  const msg = e instanceof Error ? e.message : String(e ?? "");
  const m = msg.toLowerCase();
  if (codigo === "ACCOUNT_INACTIVE" || /\b190\b|token|expired|session has been invalidated|oauth/.test(m)) {
    return `La cuenta @${handle} perdió el permiso para publicar. Reconectala en Comunicación → Historias.`;
  }
  if (/container/.test(codigo.toLowerCase() + m)) return "Instagram no pudo procesar la imagen.";
  if (/rate|limit|\b(4|17|32|613)\b|too many/.test(m) || /rate|quota/.test(codigo.toLowerCase())) {
    return "Instagram pidió esperar por exceso de publicaciones. Se reintenta más tarde.";
  }
  return `Instagram rechazó la publicación: ${msg.slice(0, 120) || "sin detalle"}`;
}

/** Cuenta de Instagram de la historia, lista para usar. Si no sirve, el mensaje dice cuál y qué hacer. */
async function resolverCuenta(
  cuenta: "ESTUDIO" | "FOTOGRAFIA",
  ajustes: { cuentaEstudioId: string | null; cuentaFotografiaId: string | null },
) {
  const handle = HANDLES_DNX[cuenta];
  const desconectada = new ErrorDeCuenta(
    `La cuenta @${handle} está desconectada. Reconectala en Comunicación → Historias.`,
  );
  const id = cuenta === "ESTUDIO" ? ajustes.cuentaEstudioId : ajustes.cuentaFotografiaId;
  if (!id) throw desconectada;
  const fila = await prisma.dnxSocialAccount.findUnique({ where: { id } });
  if (!fila || fila.status !== "ACTIVE" || !fila.tokenCiphertext || !fila.tokenNonce || !fila.tokenAuthTag) {
    throw desconectada;
  }
  const clave = tryLoadSocialMasterKeyFromEnv();
  if (!clave) throw new ErrorDeCuenta("Falta la clave para leer las credenciales de Instagram. Avisá al equipo técnico.");
  const token = decryptSecret(
    { ciphertext: fila.tokenCiphertext, nonce: fila.tokenNonce, authTag: fila.tokenAuthTag },
    clave,
  );
  return { fila, token };
}

type SolicitudDeCola = {
  id: string;
  attemptCount: number;
  caption: string;
  assets: Prisma.JsonValue;
  metadata: Prisma.JsonValue;
};

/** Anota el intento fallido; a la 3.ª falla la historia pasa a FALLIDA, antes sigue PROGRAMADA. */
async function registrarFallo(
  historia: { id: string },
  solicitud: SolicitudDeCola,
  horarios: string[],
  ahora: Date,
  mensaje: string,
  codigo: string,
  inicio: Date,
): Promise<"FALLIDA"> {
  const intento = solicitud.attemptCount + 1;
  const definitiva = intento >= MAX_INTENTOS;
  const texto = mensaje.slice(0, 200);
  // Todo junto: si la solicitud queda FAILED sin reintento (terminal) la historia tiene que quedar
  // FALLIDA en el mismo momento; si no, algo podría republicarla a ciegas.
  await prisma.$transaction([
    prisma.dnxSocialPublishRequest.update({
      where: { id: solicitud.id },
      data: {
        status: "FAILED",
        attemptCount: intento,
        lastErrorCode: codigo,
        lastErrorMessage: texto,
        nextRetryAt: definitiva ? null : proximoHorario(ahora, horarios),
      },
    }),
    prisma.dnxSocialPublishAttempt.create({
      data: {
        publishRequestId: solicitud.id,
        attemptNumber: intento,
        startedAt: inicio,
        finishedAt: new Date(),
        ok: false,
        dryRun: false,
        errorCode: codigo,
        errorMessage: texto,
      },
    }),
    ...(definitiva
      ? [prisma.fotofficeHistoria.update({ where: { id: historia.id }, data: { estado: "FALLIDA", error: texto } })]
      : []),
  ]);
  return "FALLIDA";
}

/**
 * Publica una historia en Instagram.
 *
 * `forzar` (botón «Publicar ya» del panel) saltea el interruptor `ajustes.publicar` y la
 * fecha programada, pero NO `DNX_SOCIAL_PUBLISHER_LIVE`: si esa variable no es "true" nunca
 * se llama al proveedor y la historia queda PROGRAMADA (SALTEADA).
 * Si la galería tiene las historias apagadas, está archivada o ya no está publicada, la historia
 * no sale (ni con `forzar`): queda SACADA y su solicitud CANCELLED.
 * `ahora` sólo existe para poder probar; por defecto es la hora real.
 */
export async function publicarUna(
  historiaId: string,
  opciones: { forzar?: boolean; ahora?: Date } = {},
): Promise<ResultadoPublicacion> {
  const forzar = opciones.forzar === true;
  const ahora = opciones.ahora ?? new Date();

  const historia = await prisma.fotofficeHistoria.findUnique({
    where: { id: historiaId },
    include: { galeria: { select: { historiasActivas: true, status: true, archivedAt: true } } },
  });
  if (!historia || historia.estado !== "PROGRAMADA" || !historia.archivoKey || !historia.publishRequestId) {
    return "SALTEADA";
  }
  if (!galeriaConHistorias(historia.galeria)) {
    await sacarPendiente(historia, MENSAJE_GALERIA_APAGADA);
    return "SALTEADA";
  }
  if (!forzar && historia.scheduleAt.getTime() > ahora.getTime()) return "SALTEADA";

  const ajustes = await leerAjustes(historia.workspaceId);
  if (!ajustes || (!ajustes.publicar && !forzar)) return "SALTEADA";
  if (process.env.DNX_SOCIAL_PUBLISHER_LIVE !== "true") return "SALTEADA";

  const solicitud = await prisma.dnxSocialPublishRequest.findUnique({ where: { id: historia.publishRequestId } });
  if (!solicitud || (solicitud.status !== "SCHEDULED" && solicitud.status !== "FAILED")) return "SALTEADA";

  // Reclamo atómico: sólo uno (cron, «Publicar ya» o una entrega duplicada) pasa a PUBLISHING.
  // Se hace antes de firmar la URL o llamar a Meta; el que no lo logra se retira.
  const estadoPrevio = solicitud.status;
  const reclamo = await prisma.dnxSocialPublishRequest.updateMany({
    where: {
      id: solicitud.id,
      status: { in: ["SCHEDULED", "FAILED"] },
      // FAILED sin nextRetryAt es terminal: sólo «Publicar ya» o «Reintentar» (forzar) la vuelven a sacar.
      ...(forzar ? {} : { OR: elegibles(ahora) }),
    },
    data: { status: "PUBLISHING", updatedAt: ahora },
  });
  if (reclamo.count !== 1) return "SALTEADA";

  const inicio = new Date();
  const falla = (mensaje: string, codigo: string) =>
    registrarFallo(historia, solicitud, ajustes.horarios, ahora, mensaje, codigo, inicio);

  let cuenta: Awaited<ReturnType<typeof resolverCuenta>>;
  try {
    cuenta = await resolverCuenta(historia.cuenta as "ESTUDIO" | "FOTOGRAFIA", ajustes);
  } catch (e) {
    const handle = HANDLES_DNX[historia.cuenta as "ESTUDIO" | "FOTOGRAFIA"];
    return falla(
      e instanceof ErrorDeCuenta ? e.message : `No se pudo usar la cuenta @${handle}: ${e instanceof Error ? e.message.slice(0, 120) : "error desconocido"}`,
      "ACCOUNT_UNAVAILABLE",
    );
  }

  // Sin cupo no es un fallo: se devuelve a la cola hasta el próximo horario, sin gastar un intento.
  const limite = await fetchPublishingLimit(cuenta.fila.externalAccountId, cuenta.token).catch(() => null);
  if (!hasQuotaFor(limite, 1)) {
    await prisma.dnxSocialPublishRequest.update({
      where: { id: solicitud.id },
      data: { status: estadoPrevio, nextRetryAt: proximoHorario(ahora, ajustes.horarios) },
    });
    return "SALTEADA";
  }

  let resultado: PublishResult;
  try {
    // La URL se firma recién ahora: una historia reintentada horas después necesita una
    // vigente. Nunca se guarda en la base (en `assets` queda publicUrl "").
    const publicUrl = await urlFirmadaHistoria(historia.archivoKey);
    const guardados = Array.isArray(solicitud.assets) ? (solicitud.assets as unknown as PublishAsset[]) : [];
    const base = guardados[0] ?? { assetId: `${historia.id}-0`, kind: "IMAGE", mimeType: "image/jpeg", sortOrder: 0 };
    const assets = [{ ...base, publicUrl }] as PublishAsset[];
    const meta = (solicitud.metadata ?? {}) as { userTags?: unknown };
    const userTags = Array.isArray(meta.userTags) ? (meta.userTags as string[]) : [];
    const f = cuenta.fila;
    // Sólo los campos que el proveedor necesita: la fila trae el token cifrado.
    const account: SocialAccount = {
      id: f.id,
      platform: f.platform,
      ownerUserId: f.ownerUserId,
      externalAccountId: f.externalAccountId,
      businessId: f.businessId,
      username: f.username,
      displayName: f.displayName,
      scopes: f.scopes,
      status: f.status,
      expiresAt: f.expiresAt,
      lastValidatedAt: f.lastValidatedAt,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
    } as SocialAccount;
    resultado = await createInstagramPublishProvider().publish({
      account,
      accessToken: cuenta.token,
      caption: solicitud.caption,
      assets,
      format: "STORY",
      userTags,
      dryRun: false,
    });
    if (!resultado.ok) throw new SocialPublisherError(resultado.errorCode ?? "PUBLISH_FAILED", resultado.errorMessage ?? "");
  } catch (e) {
    const codigo = e instanceof SocialPublisherError ? e.code : "PUBLISH_FAILED";
    return falla(mensajeLegible(e, HANDLES_DNX[historia.cuenta as "ESTUDIO" | "FOTOGRAFIA"]), codigo);
  }

  // Meta ya publicó. Desde acá NADA puede ir a registrarFallo: reintentar publicaría dos veces.
  // Primero se marca la solicitud como PUBLISHED, sola; lo demás es informativo y se anota si falla.
  const publicadaEn = new Date();
  const intento = solicitud.attemptCount + 1;
  try {
    await prisma.dnxSocialPublishRequest.update({
      where: { id: solicitud.id },
      data: {
        status: "PUBLISHED",
        attemptCount: intento,
        publishedAt: publicadaEn,
        externalMediaId: resultado.externalMediaId ?? null,
        externalPostId: resultado.externalPostId ?? null,
        permalink: resultado.permalink ?? null,
        lastErrorCode: null,
        lastErrorMessage: null,
        nextRetryAt: null,
      },
    });
  } catch (e) {
    console.error(`[historias] publicada en Instagram pero no se pudo guardar (solicitud ${solicitud.id})`, e);
  }
  const crudo = (resultado.providerRawSanitized ?? {}) as { droppedUserTags?: unknown };
  const caidas = Array.isArray(crudo.droppedUserTags) ? (crudo.droppedUserTags as string[]) : [];
  const pasos: Array<() => Promise<unknown>> = [
    () =>
      prisma.fotofficeHistoria.update({ where: { id: historia.id }, data: { estado: "PUBLICADA", error: null } }),
    () =>
      prisma.dnxSocialPublishAttempt.create({
        data: {
          publishRequestId: solicitud.id,
          attemptNumber: intento,
          startedAt: inicio,
          finishedAt: publicadaEn,
          ok: true,
          dryRun: false,
          durationMs: publicadaEn.getTime() - inicio.getTime(),
          providerRaw: (resultado.providerRawSanitized ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      }),
  ];
  if (caidas.length > 0) {
    // Etiquetas que Meta rechazó: el panel muestra a quién no se pudo etiquetar.
    pasos.push(() =>
      prisma.dnxSocialPublishRequest.update({
        where: { id: solicitud.id },
        data: {
          metadata: {
            ...((solicitud.metadata ?? {}) as Record<string, unknown>),
            droppedUserTags: caidas,
          } as Prisma.InputJsonValue,
        },
      }),
    );
  }
  for (const paso of pasos) {
    try {
      await paso();
    } catch (e) {
      console.error(`[historias] historia ${historia.id} ya publicada: falló un registro posterior`, e);
    }
  }
  return "PUBLICADA";
}

/** Una solicitud en PUBLISHING más de este tiempo se considera cortada a la mitad. */
export const MINUTOS_PUBLISHING_COLGADA = 15;
export const MENSAJE_CORTADA =
  "Se cortó mientras se publicaba. Revisá en Instagram si salió antes de reintentar.";
/** El cron dura como máximo 300 s: no se arranca otra historia pasados estos milisegundos. */
export const PRESUPUESTO_MS = 200_000;

/**
 * Las solicitudes que quedaron en PUBLISHING (el proceso murió después de llamar a Meta, tal vez
 * ya publicada) pasan a FALLIDA sin reintento automático, para no publicar dos veces a ciegas.
 * Daniel decide con «Reintentar» (historial), después de revisar Instagram.
 */
async function liberarColgadas(ahora: Date): Promise<void> {
  const corte = new Date(ahora.getTime() - MINUTOS_PUBLISHING_COLGADA * 60_000);
  const colgadas = await prisma.dnxSocialPublishRequest.findMany({
    where: { application: APLICACION, status: "PUBLISHING", updatedAt: { lt: corte } },
    select: { id: true },
  });
  for (const { id } of colgadas) {
    try {
      // Juntas: FAILED sin reintento es terminal sólo si la historia queda FALLIDA a la vez.
      await prisma.$transaction([
        prisma.dnxSocialPublishRequest.update({
          where: { id },
          data: { status: "FAILED", lastErrorCode: "INTERRUPTED", lastErrorMessage: MENSAJE_CORTADA, nextRetryAt: null },
        }),
        prisma.fotofficeHistoria.updateMany({
          where: { publishRequestId: id, estado: "PROGRAMADA" },
          data: { estado: "FALLIDA", error: MENSAJE_CORTADA },
        }),
      ]);
    } catch (e) {
      console.error(`[historias] no se pudo liberar la solicitud colgada ${id}`, e);
    }
  }
}

/** Publica las historias PROGRAMADAS ya vencidas, por orden de hora, hasta `limite`. */
export async function publicarVencidas(
  ahora: Date = new Date(),
  limite = 20,
  presupuestoMs = PRESUPUESTO_MS,
): Promise<{ publicadas: number; fallidas: number; salteadas: number }> {
  const arranque = Date.now();
  const cuenta = { publicadas: 0, fallidas: 0, salteadas: 0 };
  try {
    await liberarColgadas(ahora);
  } catch (e) {
    console.error("[historias] no se pudieron revisar las solicitudes colgadas", e);
  }

  // Primero las historias que ya les toca, después sus solicitudes en condiciones de salir:
  // las que esperan un reintento, ya fallaron del todo o están publicando no ocupan lugar en el `take`.
  const alHorario = await prisma.fotofficeHistoria.findMany({
    where: { estado: "PROGRAMADA", scheduleAt: { lte: ahora }, publishRequestId: { not: null } },
    orderBy: { scheduleAt: "asc" },
    select: { id: true, publishRequestId: true },
  });
  const listas = await prisma.dnxSocialPublishRequest.findMany({
    where: {
      application: APLICACION,
      id: { in: alHorario.map((h) => h.publishRequestId as string) },
      OR: elegibles(ahora),
    },
    select: { id: true },
  });
  const salen = new Set(listas.map((r) => r.id));
  const vencidas = alHorario.filter((h) => salen.has(h.publishRequestId as string)).slice(0, limite);
  for (const { id } of vencidas) {
    if (Date.now() - arranque > presupuestoMs) break;
    try {
      const r = await publicarUna(id, { ahora });
      if (r === "PUBLICADA") cuenta.publicadas++;
      else if (r === "FALLIDA") cuenta.fallidas++;
      else cuenta.salteadas++;
    } catch (e) {
      // Un error inesperado en una historia (p. ej. la base) no frena a las demás.
      console.error(`[historias] no se pudo procesar la historia ${id}`, e);
      cuenta.fallidas++;
    }
  }
  return cuenta;
}
