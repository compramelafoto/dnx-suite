import { PageHeader } from "@/components/page-header";
import { GoogleCalendarCard } from "@/components/coberturas/google-calendar-card";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import { loadSettings } from "@/lib/coverages/repository";
import { GOOGLE_CALENDAR_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { getIntegrationSummary } from "@/lib/integrations/store";
import { SettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";

/**
 * Encender la publicación en Google crea el calendario y dispara la primera pasada, que corre
 * con `after()` pero hereda el tope de esta pantalla.
 */
export const maxDuration = 300;

// Mensajes de `toggleGoogleCalendarAction` (calendario-actions.ts). Igual criterio que en
// Padrón: la acción redirige con una clave y la pantalla la traduce, así el texto vive de este
// lado y no viaja en la dirección.
const CALENDARIO_ERRORES: Record<string, string> = {
  sin_cuenta_google:
    "Primero hay que conectar la cuenta de Google de la institución en Configuración → Integraciones.",
};

const CALENDARIO_OK: Record<string, string> = {
  calendario_encendido:
    "Listo. Las coberturas se van a empezar a publicar en el calendario de la institución.",
  calendario_apagado:
    "Listo. Se dejó de publicar en Google. Lo que ya estaba publicado no se borró.",
};

function uno(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ConfiguracionCoberturasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspace } = await requireCoveragesCoordinator();
  const sp = await searchParams;
  const error = uno(sp.error);
  const ok = uno(sp.ok);
  const calendarioError = error ? (CALENDARIO_ERRORES[error] ?? null) : null;
  const calendarioOk = ok ? (CALENDARIO_OK[ok] ?? null) : null;

  const [settings, cuentaGoogle] = await Promise.all([
    loadSettings(workspace.id),
    getIntegrationSummary(workspace.id, GOOGLE_CALENDAR_INTEGRATION_KEY),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cómo funciona el módulo acá"
        description="Las palabras, los plazos y quién decide. Son de esta organización, no del sistema."
      />

      {calendarioOk ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-success)]">{calendarioOk}</p>
      ) : null}

      {calendarioError ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {calendarioError}
        </p>
      ) : null}

      <GoogleCalendarCard
        enabled={settings.googleCalendarEnabled}
        cuenta={
          cuentaGoogle ? { email: cuentaGoogle.accountEmail, status: cuentaGoogle.status } : null
        }
        ultimaPasada={settings.googleCalendarSyncAt}
        aviso={settings.googleCalendarSyncError}
      />

      <SettingsForm settings={settings} />
    </div>
  );
}
