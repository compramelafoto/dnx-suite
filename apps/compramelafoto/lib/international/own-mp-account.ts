/**
 * ¿El fotógrafo tiene Mercado Pago para cobrar? Además de la conexión de siempre (OAuth, Argentina),
 * cuenta la aplicación propia que pegó un fotógrafo de otro país en «Cobros internacionales»:
 * a él el panel le esconde el botón de la conexión de siempre, así que sin esto no podría crear
 * álbumes ni subir fotos (comprobado el 14/12/2026).
 */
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

/** Dónde se conecta Mercado Pago (pestaña de Configuración que sirve para todos los países). */
export const MP_SETTINGS_URL = "/fotografo/configuracion?tab=mercadopago";
