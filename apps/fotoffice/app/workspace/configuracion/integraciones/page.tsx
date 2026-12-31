import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireActiveWorkspace } from "@/lib/workspace";
import { canManageWorkspaceSettings } from "@/lib/workspace-settings-access";
import { resolveWorkspaceRole } from "@/lib/workspace-role";
import { getModuleDefinition } from "@/lib/modules/registry";
import { listIntegrations, GOOGLE_CONTACTS_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { listIntegrationSummaries } from "@/lib/integrations/store";
import { integrationErrorMessage, integrationOkMessage } from "@/lib/integrations/messages";
import { readIntegrationsGoogleCredentials } from "@/lib/integrations/credentials";
import { aplicarVocabulario } from "@/lib/vocabulario/plantilla";
import { loadPersonVocabulary } from "@/lib/vocabulario/load";
import { listContactSyncSettings } from "@/lib/contacts/settings";
import { DisconnectButton } from "./disconnect-button";
import { SeccionDeSmugmug } from "./smugmug-seccion";

export const dynamic = "force-dynamic";

/**
 * Las cuentas de terceros de la institución, en un solo lugar.
 *
 * Vive acá y no dentro de cada módulo porque la misma cuenta de Google sirve a Calendar
 * (Reservas), Classroom (Cursos) y Contacts (Socios). Repartir la conexión entre las
 * pantallas de cada módulo obligaría a conectar la misma cuenta tres veces y dejaría al
 * dueño sin un lugar donde ver qué le dio a la plataforma.
 *
 * Ver la enmienda a `docs/fotoffice/ARQUITECTURA-NAVEGACION.md` §4.6.
 */
export default async function IntegracionesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string; de?: string }>;
}) {
  const { user, workspace } = await requireActiveWorkspace();
  if (!workspace) redirect("/workspace");

  const params = await searchParams;
  const [role, conectadas, vocabulary, contactSync] = await Promise.all([
    resolveWorkspaceRole(user.id, workspace.id),
    listIntegrationSummaries(workspace.id),
    loadPersonVocabulary(workspace.id),
    listContactSyncSettings(workspace.id),
  ]);
  if (!canManageWorkspaceSettings(role)) redirect("/workspace/configuracion");

  const porClave = new Map(conectadas.map((c) => [c.integrationKey, c]));
  const disponibles = listIntegrations({ status: "AVAILABLE", provider: "GOOGLE" });

  // De quién es la vuelta: las rutas de SmugMug la marcan con `de=smugmug`, para no decirle a
  // alguien que canceló la conexión con Google cuando canceló otra.
  const proveedor = params.de === "smugmug" ? "SmugMug" : "Google";
  const errorMessage = integrationErrorMessage(params.error ?? null, proveedor);
  const okMessage = integrationOkMessage(params.ok ?? null);

  // Con el cliente compartido, Google bloquea los permisos de calendario salvo para
  // usuarios de prueba. Decirlo acá ahorra el rato de no entender por qué falla.
  const credenciales = readIntegrationsGoogleCredentials();

  return (
    <div className="space-y-8">
      <PageHeader
        title="Integraciones"
        description="Cuentas de servicios externos que la institución vincula a FotoOffice. Se conectan una vez y las usan todos los módulos que las necesiten."
      />

      {okMessage ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-success)]">{okMessage}</p>
      ) : null}

      {errorMessage ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {errorMessage}
        </p>
      ) : null}

      {credenciales && !credenciales.dedicated ? (
        <p className="fo-card p-4 text-sm leading-relaxed text-[var(--fo-muted)]">
          Estas integraciones están usando el mismo cliente de Google que el ingreso con
          Google del resto de la suite. Google no habilita los permisos de calendario con un
          cliente sin verificar, así que conectar puede fallar con{" "}
          <span className="whitespace-nowrap">&ldquo;Acceso bloqueado&rdquo;</span>. Se
          resuelve con un cliente propio para FotoOffice.
        </p>
      ) : null}

      <div className="space-y-4">
        {disponibles.map((integration) => {
          const conectada = porClave.get(integration.key);
          // Los catálogos son globales y dejan los marcadores sin resolver a propósito: acá
          // sí se sabe en qué institución estamos. Sin esto, el módulo del padrón aparecería
          // literalmente como "{Personas}".
          const modulos = integration.requiredByModules
            .map((key) => getModuleDefinition(key)?.label)
            .filter((label): label is string => Boolean(label))
            .map((label) => aplicarVocabulario(label, vocabulary));

          return (
            <section key={integration.key} className="fo-card space-y-4 p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1 min-w-0">
                  <h2 className="text-base font-semibold">{integration.label}</h2>
                  <p className="text-sm text-[var(--fo-muted)] leading-relaxed max-w-2xl">
                    {aplicarVocabulario(integration.description, vocabulary)}
                  </p>
                  {modulos.length > 0 ? (
                    <p className="text-xs text-[var(--fo-muted-soft)]">
                      La usa: {modulos.join(", ")}.
                    </p>
                  ) : null}
                  {integration.key === GOOGLE_CONTACTS_INTEGRATION_KEY &&
                  conectada?.status === "ACTIVE" ? (
                    <p className="text-xs text-[var(--fo-muted-soft)]">
                      {contactSync.filter((s) => s.enabled).length > 0
                        ? `Agendando: ${contactSync
                            .filter((s) => s.enabled)
                            .map((s) => getModuleDefinition(s.moduleKey)?.label ?? s.moduleKey)
                            .join(", ")}. El interruptor de cada módulo vive en su pantalla.`
                        : "Ningún módulo la está usando todavía. El interruptor vive en la pantalla de cada módulo — para el padrón, en Socios."}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col items-start gap-2 shrink-0 sm:items-end">
                  {conectada?.status === "ACTIVE" ? (
                    <>
                      <span className="text-xs font-medium text-[var(--fo-success)]">
                        Conectada
                      </span>
                      <span className="text-sm font-medium">{conectada.accountEmail}</span>
                      <span className="text-xs text-[var(--fo-muted-soft)]">
                        Desde el {conectada.connectedAt.toLocaleDateString("es-AR")}
                      </span>
                      <DisconnectButton
                        integrationKey={integration.key}
                        label={integration.label}
                        consequence="lo que depende de esta cuenta deja de sincronizar. Lo ya creado no se borra."
                      />
                    </>
                  ) : conectada?.status === "NEEDS_RECONSENT" ? (
                    <>
                      <span className="text-xs font-medium text-[var(--fo-danger)]">
                        Necesita reconexión
                      </span>
                      <span className="text-sm font-medium">{conectada.accountEmail}</span>
                      <p className="text-xs text-[var(--fo-muted)] max-w-xs sm:text-right leading-relaxed">
                        El permiso se revocó desde la cuenta de Google.
                      </p>
                      <Link
                        href={`/api/integrations/google/connect?integration=${integration.key}`}
                        prefetch={false}
                        className="fo-btn fo-btn-primary text-sm inline-flex"
                      >
                        Volver a conectar
                      </Link>
                    </>
                  ) : (
                    <Link
                      href={`/api/integrations/google/connect?integration=${integration.key}`}
                      prefetch={false}
                      className="fo-btn fo-btn-primary text-sm inline-flex"
                    >
                      Conectar
                    </Link>
                  )}
                </div>
              </div>
            </section>
          );
        })}

        <SeccionDeSmugmug workspaceId={workspace.id} />
      </div>
    </div>
  );
}
