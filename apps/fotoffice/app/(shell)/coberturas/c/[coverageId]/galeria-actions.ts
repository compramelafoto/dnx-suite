"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@repo/db";
import { COVERAGE_EMAIL_KEYS } from "@/lib/communications/constants";
import { loadWorkspaceEmailContext } from "@/lib/communications/load-workspace-signature";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import {
  anularAccesoDeOng,
  darAccesoAOng,
  enlaceDeOng,
  marcarEnlaceMandado,
  regenerarEnlaceDeOng,
  whatsappDeOng,
} from "@/lib/coverages/galeria-acceso";
import {
  ctxDeAcceso,
  datosDeEventoDeEntrega,
} from "@/lib/coverages/galeria-acceso-server";
import { buildGalleryAccessEmail } from "@/lib/coverages/emails";
import { rutasARevalidar } from "@/lib/coverages/galeria-panel-vista";
import {
  aplicarTamanoDeDescarga,
  esTamanoDeDescarga,
  type ResultadoDeTamano,
} from "@/lib/coverages/galeria-tamano";

/**
 * Las acciones del gestor sobre una galería.
 *
 * Son cáscaras a propósito: **la sesión se pide acá y las reglas viven en
 * `lib/coverages/galeria-tamano.ts`**, con sus dependencias inyectadas. Así ninguna regla depende
 * de lo que mande el navegador —el `publico` lo decide `requireCoveragesCoordinator()`, no un
 * campo del formulario— y las reglas se prueban sin base ni sesión.
 *
 * `requireCoveragesCoordinator()` ya corta a quien no coordina; el permiso se vuelve a mirar
 * adentro con el estado real de la entrega, que es lo que decide en los casos de borde.
 */
export type GaleriaState = { error: string | null; ok: string | null; url?: string | null };

/** La cobertura cuya ficha hay que refrescar. La mandan los formularios en un campo oculto. */
function coverageIdDe(formData: FormData): string | null {
  return String(formData.get("coverageId") ?? "").trim() || null;
}

function refrescarCobertura(coverageId: string | null): void {
  for (const ruta of rutasARevalidar(coverageId)) revalidatePath(ruta);
}

export async function elegirTamanoDeDescargaAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();
  const tamano = String(formData.get("tamano") ?? "").trim();

  if (!deliverableId || !esTamanoDeDescarga(tamano)) {
    return { error: "Faltan datos para guardar el tamaño.", ok: null };
  }

  const r = await elegirTamanoDeDescarga(deliverableId, tamano, coverageIdDe(formData));
  if (!r.ok) return { error: r.error, ok: null };

  return {
    error: null,
    ok: tamano === "ORIGINAL" ? "Se ofrece el archivo original." : "Se ofrece la versión liviana.",
  };
}

/** La misma cosa, para llamarla desde el servidor sin formulario. */
export async function elegirTamanoDeDescarga(
  deliverableId: string,
  tamano: "ORIGINAL" | "LIVIANA",
  coverageId: string | null = null,
): Promise<ResultadoDeTamano> {
  const { workspace } = await requireCoveragesCoordinator();

  const r = await aplicarTamanoDeDescarga(
    { deliverableId, workspaceId: workspace.id, publico: "GESTOR", tamano },
    {
      leerEntrega: async ({ deliverableId: id, workspaceId }) =>
        prisma.coverageDeliverable.findFirst({
          where: { id, coverage: { workspaceId } },
          select: { status: true },
        }),
      guardar: async ({ deliverableId: id, workspaceId, tamano: elegido }) => {
        const { count } = await prisma.coverageDeliverable.updateMany({
          where: { id, coverage: { workspaceId } },
          data: { downloadSize: elegido },
        });
        return count;
      },
    },
  );

  if (r.ok) refrescarCobertura(coverageId);
  return r;
}

// --- El acceso de la organización ----------------------------------------------------------------

/** Dar acceso: crea el enlace con clave a nombre de quien lo va a recibir. */
export async function darAccesoAOngAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const { workspace } = await requireCoveragesCoordinator();
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();

  const r = await darAccesoAOng(ctxDeAcceso(workspace.id), {
    deliverableId,
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? "") || null,
    phone: String(formData.get("phone") ?? "") || null,
  });
  if (!r.ok) return { error: r.error, ok: null };

  refrescarCobertura(coverageIdDe(formData));
  return { error: null, ok: "Listo. Ya podés copiarle el enlace o mandárselo." };
}

/** Copiar el enlace: se vuelve a derivar, no estaba guardado. */
export async function enlaceDeOngAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const { workspace } = await requireCoveragesCoordinator();
  const accessId = String(formData.get("accessId") ?? "").trim();

  const r = await enlaceDeOng(ctxDeAcceso(workspace.id), accessId);
  if (!r.ok) return { error: r.error, ok: null };
  return { error: null, ok: "Este es el enlace:", url: r.url };
}

/**
 * El enlace de WhatsApp, con el texto ya escrito.
 *
 * Mandarlo **cierra la entrega**: el gestor abre WhatsApp desde acá, y para el circuito de la
 * cobertura eso es la entrega hecha.
 */
export async function whatsappDeOngAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const { workspace } = await requireCoveragesCoordinator();
  const accessId = String(formData.get("accessId") ?? "").trim();
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();

  const datos = await datosDeEventoDeEntrega({ deliverableId, workspaceId: workspace.id });
  if (!datos) return { error: "Esa entrega no se encontró.", ok: null };

  const ctx = ctxDeAcceso(workspace.id);
  const r = await whatsappDeOng(ctx, accessId, datos);
  if (!r.ok) return { error: r.error, ok: null };

  await marcarEnlaceMandado(ctx, accessId);
  refrescarCobertura(coverageIdDe(formData));
  return { error: null, ok: "Abrí WhatsApp con este enlace:", url: r.url };
}

/** Mandar el enlace por correo. También cierra la entrega. */
export async function mandarEnlaceDeOngPorCorreoAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const { workspace } = await requireCoveragesCoordinator();
  const accessId = String(formData.get("accessId") ?? "").trim();
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();

  const r = await mandarEnlaceDeOngPorCorreo(workspace.id, accessId, deliverableId);
  if (!r.ok) return { error: r.error, ok: null };

  refrescarCobertura(coverageIdDe(formData));
  return { error: null, ok: `Mandado a ${r.destinatario}.` };
}

/**
 * Manda el correo con el enlace y cierra la entrega.
 *
 * El correo sale con una clave propia en `SentEmailLog` (`GALLERY_ACCESS`), que es lo que después
 * contesta «¿ya le mandamos las fotos?». Si el envío falla, la entrega **no** se cierra: cerrarla
 * diría que se entregó algo que no salió.
 */
async function mandarEnlaceDeOngPorCorreo(
  workspaceId: string,
  accessId: string,
  deliverableId: string,
): Promise<{ ok: true; destinatario: string } | { ok: false; error: string }> {
  const ctx = ctxDeAcceso(workspaceId);

  const acceso = await prisma.coverageGalleryAccess.findFirst({
    where: { id: accessId, workspaceId },
    select: { name: true, email: true },
  });
  if (!acceso) return { ok: false, error: "Ese acceso no se encontró." };
  if (!acceso.email) {
    return {
      ok: false,
      error:
        "Ese acceso no tiene correo guardado. Copiá el enlace y mandáselo, o dale un acceso nuevo con su correo.",
    };
  }

  const [enlace, datos] = await Promise.all([
    enlaceDeOng(ctx, accessId),
    datosDeEventoDeEntrega({ deliverableId, workspaceId }),
  ]);
  if (!enlace.ok) return { ok: false, error: enlace.error };
  if (!datos) return { ok: false, error: "Esa entrega no se encontró." };

  const context = await loadWorkspaceEmailContext(workspaceId);
  const envio = await sendAndLogEmail({
    to: acceso.email,
    templateKey: COVERAGE_EMAIL_KEYS.GALLERY_ACCESS,
    body: buildGalleryAccessEmail({
      context,
      eventTitle: datos.evento,
      contactName: acceso.name,
      url: enlace.url,
    }),
    workspaceId,
  });
  if (envio.status !== "SENT") {
    return {
      ok: false,
      error: "El correo no salió. Probá de nuevo, o copiá el enlace y mandáselo por otro medio.",
    };
  }

  await marcarEnlaceMandado(ctx, accessId);
  return { ok: true, destinatario: acceso.email };
}

/** Generar un enlace nuevo: el anterior deja de andar en el mismo instante. */
export async function regenerarEnlaceDeOngAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const { workspace } = await requireCoveragesCoordinator();
  const accessId = String(formData.get("accessId") ?? "").trim();

  const r = await regenerarEnlaceDeOng(ctxDeAcceso(workspace.id), accessId);
  if (!r.ok) return { error: r.error, ok: null };

  refrescarCobertura(coverageIdDe(formData));
  return {
    error: null,
    ok: "Enlace nuevo. El anterior ya no funciona, así que hay que mandarle este:",
    url: r.url,
  };
}

/** Anular el acceso. Pide confirmación escrita en la pantalla. */
export async function anularAccesoDeOngAction(
  _prev: GaleriaState | undefined,
  formData: FormData,
): Promise<GaleriaState> {
  const { workspace } = await requireCoveragesCoordinator();
  const accessId = String(formData.get("accessId") ?? "").trim();
  const confirmacion = String(formData.get("confirmacion") ?? "")
    .trim()
    .toLowerCase();

  if (confirmacion !== "anular") {
    return { error: "Para anular el acceso, escribí «anular» y volvé a apretar.", ok: null };
  }

  const r = await anularAccesoDeOng(ctxDeAcceso(workspace.id), accessId);
  if (!r.ok) return { error: r.error, ok: null };

  refrescarCobertura(coverageIdDe(formData));
  return {
    error: null,
    ok: "Acceso anulado. El enlace ya no abre nada; lo que ya se descargó sigue registrado.",
  };
}
