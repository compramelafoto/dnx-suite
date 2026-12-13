import { NextRequest, NextResponse } from "next/server";
import { runSendAlbumNotifications } from "@/lib/cron/send-album-notifications";
import { runAlbumInterestDigest } from "@/lib/cron/album-interest-digest";
import { runReencolarConfirmacionesPedido } from "@/lib/cron/reencolar-confirmaciones-pedido";
import { runControlarPacksConUnidades } from "@/lib/cron/controlar-packs-con-unidades";
import { avisarCursosPendientes } from "@/lib/preventa-canjeable/cursos-publicados";
import { assertCronAuth } from "@/lib/cron-auth";
import { runRafflesCron } from "@/lib/raffles/motor";
import { logCronMetrics } from "@/lib/cron-metrics";
import { enviarBienvenidasIntl } from "@/lib/international/intl-welcome-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/hourly
 *
 * Tareas programadas cada hora (vercel.json: `0 * * * *`):
 * - Notificaciones de álbum (solo pendientes reales, con límite por sección)
 * - Emails de interés en álbum (digest agrupado, límite batch)
 * - Comprobantes de pedido que no llegaron a la cola (pedidos pagados de los últimos 3 días)
 * - Packs de preventa sin canjear con menos unidades de las que se pagaron (aviso al admin)
 * - Aviso «ya están las fotos» de los cursos escolares que el fotógrafo marcó como subidos
 * - Sorteos entre fotógrafos: crea el del mes, cierra padrones, sortea y avisa a los ganadores
 * - Bienvenida a fotógrafos de otros países con Mercado Pago, a las 24 horas de registrarse
 *
 * Protegido: Authorization: Bearer <CRON_SECRET>
 */
export async function GET(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  const started = Date.now();
  const dryRun = req.nextUrl.searchParams.get("dry") === "1";

  const baseUrl = (process.env.APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const [albumNotifications, albumInterest, orderConfirmations, packsConUnidades, avisoPorCurso, bienvenidaIntl] = await Promise.all([
    runSendAlbumNotifications({ dryRun }),
    runAlbumInterestDigest({ dryRun }),
    runReencolarConfirmacionesPedido({ dryRun }),
    // Un control que falla no puede frenar los envíos de la hora.
    runControlarPacksConUnidades({ dryRun }).catch((err) => {
      console.error("[cron:hourly] controlar-packs-con-unidades", err);
      return null;
    }),
    avisarCursosPendientes({ baseUrl, dryRun }).catch((err) => {
      console.error("[cron:hourly] aviso-por-curso", err);
      return null;
    }),
    enviarBienvenidasIntl({ dryRun }).catch((err) => {
      console.error("[cron:hourly] bienvenida-intl", err);
      return null;
    }),
  ]);
  // Sorteos: después de lo demás y sin frenar nada si falla (p. ej. sin las tablas todavía).
  const sorteos = dryRun
    ? null
    : await runRafflesCron().catch((err) => {
        console.error("[cron:hourly] sorteos", err);
        return null;
      });
  const enviadosPorCurso = avisoPorCurso?.avisados.reduce((n, a) => n + a.enviados, 0) ?? 0;

  const jobsOk =
    (albumNotifications.total ?? 0) +
    (albumInterest.sent ?? 0) +
    orderConfirmations.reencolados +
    enviadosPorCurso +
    (bienvenidaIntl?.encolados ?? 0);
  const jobsFailed =
    (albumNotifications.failed ?? 0) +
    (albumInterest.failed ?? 0) +
    orderConfirmations.fallidos;
  const idle = jobsOk === 0 && jobsFailed === 0;

  const summary = {
    ok: true,
    dryRun,
    albumNotifications,
    albumInterest,
    orderConfirmations,
    packsConUnidades,
    avisoPorCurso,
    bienvenidaIntl,
    sorteos,
  };

  logCronMetrics({
    cron: "hourly",
    duration_ms: Date.now() - started,
    jobs_claimed:
      (albumNotifications.total ?? 0) +
      (albumInterest.interestsDue ?? 0) +
      (albumNotifications.skipped ?? 0),
    jobs_ok: jobsOk,
    jobs_failed: jobsFailed,
    images_processed: 0,
    idle,
    dry_run: dryRun,
  });

  console.log("[cron:hourly]", summary);
  return NextResponse.json(summary);
}
