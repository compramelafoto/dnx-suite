/**
 * ¿El fotógrafo tiene Mercado Pago para cobrar? Además de la conexión de siempre (OAuth, Argentina),
 * cuenta la aplicación propia que pegó un fotógrafo de otro país en «Cobros internacionales»:
 * a él el panel le esconde el botón de la conexión de siempre, así que sin esto no podría crear
 * álbumes ni subir fotos (comprobado el 14/12/2026).
 */
import { resolveCollectionAccess } from "./collection-access";

export type MpAccountDeps = {
  hasOauthToken: (userId: number) => Promise<boolean>;
  hasOwnIntlAccount: (userId: number) => Promise<boolean>;
};

async function defaultDeps(): Promise<MpAccountDeps> {
  const { prisma } = await import("@/lib/prisma");
  return {
    hasOauthToken: async (userId) => {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { mpAccessToken: true } });
      return Boolean(u?.mpAccessToken);
    },
    hasOwnIntlAccount,
  };
}

/** Cuenta propia de Mercado Pago activa (cobro internacional). No descifra nada. */
export async function hasOwnIntlAccount(userId: number): Promise<boolean> {
  const { prisma } = await import("@/lib/prisma");
  const row = await prisma.clfIntlCollectionAccount.findFirst({
    where: { userId, status: "ACTIVE", provider: "MERCADOPAGO_OWN" },
    select: { id: true },
  });
  return row != null;
}

/** Conexión de siempre o cuenta propia internacional. */
export async function photographerHasMercadoPago(userId: number, deps?: MpAccountDeps): Promise<boolean> {
  const d = deps ?? (await defaultDeps());
  if (await d.hasOauthToken(userId)) return true;
  return d.hasOwnIntlAccount(userId);
}

export type CollectDeps = MpAccountDeps & {
  hasActiveWompiAccount: (userId: number) => Promise<boolean>;
  countryCode: (userId: number) => Promise<string | null>;
  internationalEnabled: boolean;
  wompiEnabled: boolean;
};

async function defaultCollectDeps(): Promise<CollectDeps> {
  const [{ prisma }, flag] = await Promise.all([import("@/lib/prisma"), import("./flag")]);
  return {
    ...(await defaultDeps()),
    hasActiveWompiAccount: async (userId) => {
      const row = await prisma.clfIntlCollectionAccount.findFirst({
        where: { userId, status: "ACTIVE", provider: "WOMPI_OWN" },
        select: { id: true },
      });
      return row != null;
    },
    countryCode: async (userId) => {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
      return u?.countryCode ?? null;
    },
    internationalEnabled: flag.isInternationalEnabled(),
    wompiEnabled: flag.isWompiEnabled(),
  };
}

/**
 * ¿Tiene con qué cobrar? Mercado Pago (conexión de siempre o cuenta propia) o, en un país que admite
 * Wompi (Colombia) con el interruptor encendido, una cuenta Wompi activa. Argentina nunca tiene Wompi:
 * ahí da lo mismo que `photographerHasMercadoPago`.
 */
export async function photographerCanCollect(userId: number, deps?: CollectDeps): Promise<boolean> {
  const d = deps ?? (await defaultCollectDeps());
  if (await photographerHasMercadoPago(userId, d)) return true;
  return photographerCanCollectWithWompi(userId, d);
}

/**
 * Sólo la vía Wompi: flag encendido, país que lo admite y cuenta WOMPI_OWN activa. No mira el token de
 * Mercado Pago, así que sirve cuando ese token está vencido y no debe contar como «conectado».
 */
export async function photographerCanCollectWithWompi(
  userId: number,
  deps?: Pick<CollectDeps, "hasActiveWompiAccount" | "countryCode" | "internationalEnabled" | "wompiEnabled">,
): Promise<boolean> {
  const d = deps ?? (await defaultCollectDeps());
  if (!(await photographerOffersWompi(userId, d))) return false;
  return d.hasActiveWompiAccount(userId);
}

/**
 * ¿La cuenta del fotógrafo admite Wompi? Sirve para elegir el texto del aviso de «falta conectar».
 */
export async function photographerOffersWompi(userId: number, deps?: Pick<CollectDeps, "countryCode" | "internationalEnabled" | "wompiEnabled">): Promise<boolean> {
  const d = deps ?? (await defaultCollectDeps());
  if (!d.wompiEnabled) return false;
  const access = resolveCollectionAccess({
    enabled: d.internationalEnabled,
    countryCode: await d.countryCode(userId),
    wompiEnabled: d.wompiEnabled,
  });
  return access.available && access.providers.includes("WOMPI_OWN");
}

/** Aviso cuando falta conectar: con Wompi disponible nombra los dos medios; si no, el mensaje de siempre. */
export async function missingCollectionMessage(userId: number, original: string): Promise<string> {
  return (await photographerOffersWompi(userId)) ? "Conecta Mercado Pago o Wompi en Cobros internacionales." : original;
}

/** Dónde se conecta Mercado Pago (pestaña de Configuración que sirve para todos los países). */
export const MP_SETTINGS_URL = "/fotografo/configuracion?tab=mercadopago";
