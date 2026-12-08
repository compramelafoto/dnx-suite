import "server-only";
import { prisma, type Prisma } from "@repo/db";
import {
  createInstagramPublishProvider,
  decryptSecret,
  fetchPublishingLimit,
  hasQuotaFor,
  tryLoadSocialMasterKeyFromEnv,
  type PublishAsset,
  type SocialAccount,
} from "@repo/social-publisher";
import { leerAjustes } from "./ajustes";
import { urlFirmadaHistoria } from "./almacen-historias";
import { instanteART } from "./plan";
import { HANDLES_DNX } from "./proveedores";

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
  await prisma.dnxSocialPublishRequest.update({
    where: { id: solicitud.id },
    data: {
      status: "FAILED",
      attemptCount: intento,
      lastErrorCode: codigo,
      lastErrorMessage: texto,
      nextRetryAt: definitiva ? null : proximoHorario(ahora, horarios),
    },
  });
  await prisma.dnxSocialPublishAttempt.create({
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
  });
  if (definitiva) {
    await prisma.fotofficeHistoria.update({ where: { id: historia.id }, data: { estado: "FALLIDA", error: texto } });
  }
  return "FALLIDA";
}

/**
 * Publica una historia en Instagram.
 *
 * `forzar` (botón «Publicar ya» del panel) saltea el interruptor `ajustes.publicar` y la
 * fecha programada, pero NO `DNX_SOCIAL_PUBLISHER_LIVE`: si esa variable no es "true" nunca
 * se llama al proveedor y la historia queda PROGRAMADA (SALTEADA).
 * `ahora` sólo existe para poder probar; por defecto es la hora real.
 */
export async function publicarUna(
  historiaId: string,
  opciones: { forzar?: boolean; ahora?: Date } = {},
): Promise<ResultadoPublicacion> {
  const forzar = opciones.forzar === true;
  const ahora = opciones.ahora ?? new Date();

  const historia = await prisma.fotofficeHistoria.findUnique({ where: { id: historiaId } });
  if (!historia || historia.estado !== "PROGRAMADA" || !historia.archivoKey || !historia.publishRequestId) {
    return "SALTEADA";
  }
  if (!forzar && historia.scheduleAt.getTime() > ahora.getTime()) return "SALTEADA";

  const ajustes = await leerAjustes(historia.workspaceId);
  if (!ajustes || (!ajustes.publicar && !forzar)) return "SALTEADA";
  if (process.env.DNX_SOCIAL_PUBLISHER_LIVE !== "true") return "SALTEADA";

  const solicitud = await prisma.dnxSocialPublishRequest.findUnique({ where: { id: historia.publishRequestId } });
  if (!solicitud || (solicitud.status !== "SCHEDULED" && solicitud.status !== "FAILED")) return "SALTEADA";
  if (!forzar && solicitud.status === "FAILED" && (!solicitud.nextRetryAt || solicitud.nextRetryAt > ahora)) {
    return "SALTEADA";
  }

  const inicio = new Date();
  const falla = (mensaje: string, codigo: string) =>
    registrarFallo(historia, solicitud, ajustes.horarios, ahora, mensaje, codigo, inicio);

  let cuenta: Awaited<ReturnType<typeof resolverCuenta>>;
  try {
    cuenta = await resolverCuenta(historia.cuenta as "ESTUDIO" | "FOTOGRAFIA", ajustes);
  } catch (e) {
    return falla(e instanceof Error ? e.message : "No se pudo usar la cuenta de Instagram.", "ACCOUNT_UNAVAILABLE");
  }

  // Sin cupo no es un fallo: se espera al próximo horario sin gastar un intento.
  const limite = await fetchPublishingLimit(cuenta.fila.externalAccountId, cuenta.token).catch(() => null);
  if (!hasQuotaFor(limite, 1)) {
    await prisma.dnxSocialPublishRequest.update({
      where: { id: solicitud.id },
      data: { nextRetryAt: proximoHorario(ahora, ajustes.horarios) },
    });
    return "SALTEADA";
  }

  try {
    // La URL se firma recién ahora: una historia reintentada horas después necesita una
    // vigente. Nunca se guarda en la base (en `assets` queda publicUrl "").
    const publicUrl = await urlFirmadaHistoria(historia.archivoKey);
    const guardados = Array.isArray(solicitud.assets) ? (solicitud.assets as unknown as PublishAsset[]) : [];
    const base = guardados[0] ?? { assetId: `${historia.id}-0`, kind: "IMAGE", mimeType: "image/jpeg", sortOrder: 0 };
    const assets = [{ ...base, publicUrl }] as PublishAsset[];
    const meta = (solicitud.metadata ?? {}) as { userTags?: unknown };
    const userTags = Array.isArray(meta.userTags) ? (meta.userTags as string[]) : [];

    await prisma.dnxSocialPublishRequest.update({ where: { id: solicitud.id }, data: { status: "PUBLISHING" } });
    const resultado = await createInstagramPublishProvider().publish({
      account: { ...cuenta.fila } as unknown as SocialAccount,
      accessToken: cuenta.token,
      caption: solicitud.caption,
      assets,
      format: "STORY",
      userTags,
      dryRun: false,
    });
    if (!resultado.ok) throw new Error(resultado.errorMessage ?? resultado.errorCode ?? "PUBLISH_FAILED");

    const publicadaEn = new Date();
    const crudo = (resultado.providerRawSanitized ?? {}) as { droppedUserTags?: unknown };
    const caidas = Array.isArray(crudo.droppedUserTags) ? (crudo.droppedUserTags as string[]) : [];
    const intento = solicitud.attemptCount + 1;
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
        // Etiquetas que Meta rechazó: el panel muestra a quién no se pudo etiquetar.
        ...(caidas.length > 0
          ? { metadata: { ...(solicitud.metadata as Record<string, unknown>), droppedUserTags: caidas } as Prisma.InputJsonValue }
          : {}),
      },
    });
    await prisma.dnxSocialPublishAttempt.create({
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
    });
    await prisma.fotofficeHistoria.update({ where: { id: historia.id }, data: { estado: "PUBLICADA", error: null } });
    return "PUBLICADA";
  } catch (e) {
    return falla(e instanceof Error ? e.message : "Falló la publicación en Instagram.", "PUBLISH_FAILED");
  }
}

/** Publica las historias PROGRAMADAS ya vencidas, por orden de hora, hasta `limite`. */
export async function publicarVencidas(
  ahora: Date = new Date(),
  limite = 20,
): Promise<{ publicadas: number; fallidas: number; salteadas: number }> {
  const vencidas = await prisma.fotofficeHistoria.findMany({
    where: { estado: "PROGRAMADA", scheduleAt: { lte: ahora } },
    orderBy: { scheduleAt: "asc" },
    take: limite,
    select: { id: true },
  });
  const cuenta = { publicadas: 0, fallidas: 0, salteadas: 0 };
  for (const { id } of vencidas) {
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
