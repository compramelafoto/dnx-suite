/**
 * Permiso de un comprador para recibir novedades y promociones de UN fotógrafo.
 * Se pide con una casilla SIN marcar en la compra (Ley 25.326, art. 27: publicidad con
 * consentimiento y derecho a darse de baja). Es la base de las campañas de correo pagas.
 * Diseño: docs/superpowers/specs/2026-12-04-clf-creditos-etapa-1-billetera-design.md (sección 9).
 */

/** Cambiar este valor cada vez que cambie el texto de la casilla. */
export const PHOTOGRAPHER_NEWS_CONSENT_TEXT_VERSION = "2026-12-04";

export function photographerNewsConsentLabel(photographerName: string | null | undefined): string {
  const name = (photographerName ?? "").trim();
  const who = name ? name : "este fotógrafo";
  return `Quiero recibir por correo novedades y promociones de ${who} (nuevos álbumes, preventas y servicios). Me puedo dar de baja cuando quiera.`;
}

export type PhotographerNewsConsentInput = {
  optIn: unknown;
  photographerId: number | null | undefined;
  email: string | null | undefined;
  userId?: number | null;
  albumId?: number | null;
  orderId?: number | null;
};

export type PhotographerNewsConsentRow = {
  photographerId: number;
  email: string;
  userId: number | null;
  source: "CHECKOUT_ALBUM";
  albumId: number | null;
  orderId: number | null;
  textVersion: string;
};

/**
 * Decide si hay que guardar el permiso. Sólo con `optIn === true` (la casilla marcada);
 * cualquier otro valor no guarda nada y tampoco borra un permiso anterior.
 */
export function buildPhotographerNewsConsent(
  input: PhotographerNewsConsentInput,
): PhotographerNewsConsentRow | null {
  if (input.optIn !== true) return null;
  const photographerId = Number(input.photographerId);
  if (!Number.isInteger(photographerId) || photographerId <= 0) return null;
  const email = (input.email ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) return null;
  const toId = (v: number | null | undefined) =>
    v != null && Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
  return {
    photographerId,
    email,
    userId: toId(input.userId),
    source: "CHECKOUT_ALBUM",
    albumId: toId(input.albumId),
    orderId: toId(input.orderId),
    textVersion: PHOTOGRAPHER_NEWS_CONSENT_TEXT_VERSION,
  };
}

type ConsentStore = {
  clfPhotographerNewsConsent: {
    upsert(args: {
      where: { photographerId_email: { photographerId: number; email: string } };
      create: PhotographerNewsConsentRow;
      update: Partial<PhotographerNewsConsentRow> & { consentedAt: Date; revokedAt: null };
    }): Promise<unknown>;
  };
};

/**
 * Guarda el permiso. Nunca lanza: si falla (por ejemplo, la tabla todavía no existe en esa base),
 * la compra sigue igual. Volver a marcar la casilla reactiva un permiso dado de baja.
 */
export async function recordPhotographerNewsConsent(
  db: ConsentStore,
  input: PhotographerNewsConsentInput,
): Promise<boolean> {
  const row = buildPhotographerNewsConsent(input);
  if (!row) return false;
  try {
    await db.clfPhotographerNewsConsent.upsert({
      where: { photographerId_email: { photographerId: row.photographerId, email: row.email } },
      create: row,
      update: {
        userId: row.userId ?? undefined,
        albumId: row.albumId,
        orderId: row.orderId,
        textVersion: row.textVersion,
        consentedAt: new Date(),
        revokedAt: null,
      },
    });
    return true;
  } catch (err) {
    console.error("[novedades-fotografo] no se pudo guardar el permiso", {
      photographerId: row.photographerId,
      orderId: row.orderId,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
