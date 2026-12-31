"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@repo/db";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import {
  asegurarCalendario,
  sincronizarCoberturasConGoogle,
} from "@/lib/coverages/calendario-google";
import { GOOGLE_CALENDAR_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { getIntegrationSummary } from "@/lib/integrations/store";

const PANTALLA = "/coberturas/configuracion";

/**
 * Enciende o apaga la publicación de las coberturas en el calendario de Google.
 *
 * Encenderlo sube a una cuenta de Google el horario, la dirección y los nombres de quienes van a
 * cada evento, así que lo hace solamente quien gestiona las coberturas (`requireCoveragesCoordinator`)
 * y queda registrado en la ficha de la institución quién lo hizo. **Conectar la cuenta de Google
 * sigue siendo de Configuración → Integraciones**: es la misma cuenta que usan Reservas y la
 * Agenda, y esta pantalla no la toca.
 *
 * Al encenderlo se crea el calendario (una sola vez, se reusa siempre) y se dispara la primera
 * pasada con `after()`, para que quien apretó el botón no espere a Google.
 *
 * **Apagarlo no borra nada**: los eventos ya publicados viven en la cuenta de la institución y
 * una casilla de nuestra pantalla no le borra datos a nadie. Volver a encenderlo retoma.
 */
export async function toggleGoogleCalendarAction(formData: FormData): Promise<void> {
  const { user, workspace } = await requireCoveragesCoordinator();
  const encender = String(formData.get("enabled") ?? "") === "true";

  if (encender) {
    // No se puede encender sin cuenta conectada: el interruptor quedaría encendido y sin
    // efecto, que es la peor combinación —se cree que está publicando y no.
    const cuenta = await getIntegrationSummary(workspace.id, GOOGLE_CALENDAR_INTEGRATION_KEY);
    if (cuenta?.status !== "ACTIVE") redirect(`${PANTALLA}?error=sin_cuenta_google`);

    const calendario = await asegurarCalendario(workspace.id);
    if (!calendario.ok) redirect(`${PANTALLA}?error=sin_cuenta_google`);
  }

  // aislamiento: `workspace.id` sale de `requireCoveragesCoordinator`, que ya verificó que esta
  // persona gestiona las coberturas de ESTA institución. `upsert` y no `update` porque una
  // institución que nunca tocó la configuración no tiene fila todavía.
  await prisma.coverageSettings.upsert({
    where: { workspaceId: workspace.id },
    create: { workspaceId: workspace.id, googleCalendarEnabled: encender },
    update: { googleCalendarEnabled: encender, googleCalendarSyncError: null },
    select: { id: true },
  });

  console.info("[coberturas][google] interruptor del calendario", {
    workspaceId: workspace.id,
    userId: user.id,
    encendido: encender,
  });

  if (encender) {
    // La primera pasada, sin hacer esperar a nadie. Si falla, la recoge el cron.
    after(async () => {
      await sincronizarCoberturasConGoogle(workspace.id).catch(() => undefined);
    });
  }

  revalidatePath(PANTALLA);
  redirect(`${PANTALLA}?ok=${encender ? "calendario_encendido" : "calendario_apagado"}`);
}
