import "server-only";
import { prisma } from "@repo/db";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import { MAILING_TEST_TEMPLATE_KEY } from "./constants";
import { loadMailingContext } from "./context";
import { buildCustomEmail, type CustomEmailContent } from "./custom-email";
import { readyToSend } from "./message-form";
import { MESSAGE_TOPIC, linkedPostWarningFor } from "./messages";

/** «Enviarme una prueba» de una campaña: con lo último guardado y sólo a quien la pide. */
export async function sendMessageTrial(
  workspaceId: string,
  m: CustomEmailContent & { scheduledAt: Date | null },
  userId: number,
): Promise<{ ok: true; to: string; aviso: string | null } | { ok: false; error: string }> {
  const falta = readyToSend(m);
  if (falta) return { ok: false, error: `${falta} Guardá el borrador y probá de nuevo.` };
  const persona = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
  const to = persona?.email?.trim();
  if (!to) return { ok: false, error: "Tu usuario no tiene correo cargado." };
  const ctx = await loadMailingContext(workspaceId);
  if (!ctx.unsubscribe) return { ok: false, error: "Falta configuración del sistema para el enlace de baja." };
  const body = buildCustomEmail({
    brand: ctx.brand,
    content: m,
    vars: { nombre: persona?.name?.trim().split(/\s+/)[0] ?? null, institucion: ctx.brand.name },
    signature: ctx.signature,
    footer: { reason: ctx.reason, unsubscribeUrl: ctx.unsubscribe(to, MESSAGE_TOPIC).pageUrl },
  });
  const salida = await sendAndLogEmail({
    to,
    templateKey: MAILING_TEST_TEMPLATE_KEY,
    body: { ...body, subject: `[Prueba] ${body.subject}` },
    userId,
    workspaceId,
  });
  if (salida.status !== "SENT") return { ok: false, error: "No se pudo enviar la prueba. Quedó registrado para revisarlo." };
  // La prueba sale igual, pero avisando si el botón lleva a un artículo que todavía no se ve.
  const aviso = await linkedPostWarningFor(workspaceId, m, new Date(), { test: true }).catch(() => null);
  return { ok: true, to, aviso };
}
