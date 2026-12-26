/**
 * Encola el correo de bienvenida internacional (lib/international/intl-welcome-email.ts) a los
 * fotógrafos de países con Mercado Pago que se registraron hace entre 24 horas y 7 días.
 * Lo llama la tarea de cada hora. Una sola vez por fotógrafo: la clave idempotente de la cola
 * impide el duplicado aunque la tarea lo vuelva a elegir.
 */
import {
  BIENVENIDA_DEMORA_MS,
  BIENVENIDA_DESDE,
  BIENVENIDA_MAX_POR_CORRIDA,
  BIENVENIDA_VENTANA_MS,
  armarCorreoBienvenidaIntl,
  idempotenciaBienvenida,
  paisDeBienvenida,
  saludoBienvenida,
} from "./intl-welcome-email";

export type CandidatoBienvenida = {
  id: number;
  email: string;
  name: string | null;
  countryCode: string | null;
};

/** Rango de fechas de registro que corresponde mandar en esta corrida. */
export function ventanaBienvenida(now: Date): { desde: Date; hasta: Date } {
  const desdeVentana = new Date(now.getTime() - BIENVENIDA_VENTANA_MS);
  return {
    desde: desdeVentana > BIENVENIDA_DESDE ? desdeVentana : BIENVENIDA_DESDE,
    hasta: new Date(now.getTime() - BIENVENIDA_DEMORA_MS),
  };
}

export type BienvenidaDeps = {
  buscarCandidatos: (desde: Date, hasta: Date) => Promise<CandidatoBienvenida[]>;
  clavesYaEncoladas: (claves: string[]) => Promise<Set<string>>;
  tokenDeBaja: (userId: number) => Promise<string>;
  encolar: (mail: { to: string; subject: string; body: string; htmlBody: string; idempotencyKey: string }) => Promise<{ queued: boolean }>;
  baseUrl: string;
  habilitado: boolean;
  /** CLF_INTL_WOMPI_ENABLED: si está encendido, el correo a Colombia habla de Wompi. */
  wompiHabilitado?: boolean;
};

export type ResultadoBienvenida = { candidatos: number; encolados: number; fallidos: number };

export async function enviarBienvenidasIntl(
  opts: { now?: Date; dryRun?: boolean } = {},
  deps?: BienvenidaDeps,
): Promise<ResultadoBienvenida> {
  const d = deps ?? (await defaultDeps());
  const vacio = { candidatos: 0, encolados: 0, fallidos: 0 };
  if (!d.habilitado) return vacio;
  const { desde, hasta } = ventanaBienvenida(opts.now ?? new Date());
  if (hasta <= desde) return vacio;

  const usuarios = (await d.buscarCandidatos(desde, hasta)).filter(
    (u) => u.email.trim() !== "" && paisDeBienvenida(u.countryCode) != null,
  );
  const yaEncolados = await d.clavesYaEncoladas(usuarios.map((u) => idempotenciaBienvenida(u.id)));
  const pendientes = usuarios
    .filter((u) => !yaEncolados.has(idempotenciaBienvenida(u.id)))
    .slice(0, BIENVENIDA_MAX_POR_CORRIDA);
  if (opts.dryRun) return { candidatos: pendientes.length, encolados: 0, fallidos: 0 };

  let encolados = 0;
  let fallidos = 0;
  for (const u of pendientes) {
    const pais = paisDeBienvenida(u.countryCode)!;
    try {
      const token = await d.tokenDeBaja(u.id);
      const mail = armarCorreoBienvenidaIntl({
        saludo: saludoBienvenida(u.name),
        pais: pais.pais,
        moneda: pais.moneda,
        codigoPais: u.countryCode,
        wompiHabilitado: d.wompiHabilitado === true,
        bajaUrl: `${d.baseUrl}/unsubscribe?token=${encodeURIComponent(token)}`,
      });
      const res = await d.encolar({ to: u.email, ...mail, idempotencyKey: idempotenciaBienvenida(u.id) });
      if (res.queued) encolados++;
    } catch (err) {
      fallidos++;
      console.error("[intl-bienvenida] no se pudo encolar", { userId: u.id, err });
    }
  }
  return { candidatos: pendientes.length, encolados, fallidos };
}

async function defaultDeps(): Promise<BienvenidaDeps> {
  const [{ prisma }, { queueEmail }, { ensureUnsubscribeToken }, { isInternationalEnabled, isWompiEnabled }] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/email-queue"),
    import("@/lib/email-marketing/unsubscribe-token"),
    import("./flag"),
  ]);
  return {
    habilitado: isInternationalEnabled(),
    wompiHabilitado: isWompiEnabled(),
    baseUrl: "https://www.compramelafoto.com",
    buscarCandidatos: (desde, hasta) =>
      prisma.user.findMany({
        where: {
          role: { in: ["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"] },
          countryCode: { not: null },
          NOT: { countryCode: "AR" },
          createdAt: { gte: desde, lte: hasta },
          unsubscribedAt: null,
        },
        select: { id: true, email: true, name: true, countryCode: true },
        orderBy: { createdAt: "asc" },
        take: 500,
      }),
    clavesYaEncoladas: async (claves) => {
      if (claves.length === 0) return new Set();
      const rows = await prisma.emailQueue.findMany({
        where: { idempotencyKey: { in: claves } },
        select: { idempotencyKey: true },
      });
      return new Set(rows.map((r) => r.idempotencyKey).filter((k): k is string => k != null));
    },
    tokenDeBaja: ensureUnsubscribeToken,
    encolar: (mail) => queueEmail({ ...mail, priority: 6 }),
  };
}
