import "server-only";
import { prisma } from "@repo/db";
import { loadWorkspaceSender } from "@/lib/communications/load-workspace-sender";
import { sendTransactionalEmail, type OutboundEmail, type SendOutcome } from "@/lib/communications/send-email";
import { correoValido } from "@/lib/plantillas/contexto";
import { claveSegunEvento, correoDelCuestionario } from "./al-firmar-puro";
import { asegurarCuestionariosDeFabrica, crearEnvio } from "./cuestionarios-servidor";

/**
 * Cuando un contrato queda firmado por todos, al cliente le llega solo por correo el cuestionario de su
 * evento (XV o boda, según el nombre del pedido). Se llama con `after()` desde la firma: nunca lanza y
 * nunca deshace nada. Sólo registra códigos, nunca nombres ni direcciones.
 *
 * No se manda si: el pedido no es un XV ni una boda, el estudio desactivó ese cuestionario, el cliente
 * ya tiene uno de ese tipo (mandado a mano o respondido) o no tiene correo. En esos casos se sigue
 * mandando a mano desde la ficha, como siempre.
 */

export type ResultadoAlFirmar =
  | "ENVIADO"
  | "NO_FIRMADO"
  | "NO_ES_EVENTO"
  | "SIN_CUESTIONARIO"
  | "YA_TIENE"
  | "SIN_CORREO"
  | "NO_SALIO"
  | "ERROR";

type Deps = { enviar?: (m: OutboundEmail) => Promise<SendOutcome> };

export async function enviarCuestionarioAlFirmar(contratoId: string, deps: Deps = {}): Promise<ResultadoAlFirmar> {
  const r = await intentar(contratoId, deps).catch((e: unknown) => {
    console.error("[fotoffice][cuestionarios] al firmar falló", { error: e instanceof Error ? e.name : "desconocido" });
    return "ERROR" as const;
  });
  if (r !== "ENVIADO") console.info("[fotoffice][cuestionarios] al firmar", { resultado: r });
  return r;
}

async function intentar(contratoId: string, deps: Deps): Promise<ResultadoAlFirmar> {
  const contrato = await prisma.fotofficeContrato.findUnique({
    where: { id: contratoId },
    select: { workspaceId: true, pedidoId: true, clientId: true, status: true },
  });
  if (!contrato || contrato.status !== "FIRMADO") return "NO_FIRMADO";
  const { workspaceId, clientId } = contrato;

  const pedido = await prisma.fotofficePedido.findFirst({ where: { id: contrato.pedidoId, workspaceId }, select: { eventLabel: true } });
  const clave = claveSegunEvento(pedido?.eventLabel);
  if (!clave) return "NO_ES_EVENTO";

  await asegurarCuestionariosDeFabrica(workspaceId);
  const cuestionario = await prisma.fotofficeCuestionario.findFirst({ where: { workspaceId, clave, activo: true }, select: { id: true } });
  if (!cuestionario) return "SIN_CUESTIONARIO";

  const yaTiene = await prisma.fotofficeCuestionarioEnvio.count({ where: { workspaceId, clientId, cuestionarioId: cuestionario.id } });
  if (yaTiene > 0) return "YA_TIENE";

  const cliente = await prisma.client.findFirst({ where: { id: clientId, workspaceId }, select: { firstName: true, businessName: true, email: true } });
  const email = cliente?.email?.trim();
  if (!cliente || !correoValido(email)) return "SIN_CORREO";

  const envio = await crearEnvio({ workspaceId, clientId, cuestionarioId: cuestionario.id, userId: null });
  if (!envio.ok) return "ERROR";

  const [branding, sender, workspace] = await Promise.all([
    prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { commercialName: true, whatsapp: true, phone: true, logoUrl: true } }),
    loadWorkspaceSender(workspaceId),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
  ]);
  const estudio = branding?.commercialName?.trim() || workspace?.name || "el estudio";
  const contacto = branding?.whatsapp ? `WhatsApp ${branding.whatsapp}` : branding?.phone ? `teléfono ${branding.phone}` : null;
  const nombre = cliente.firstName?.trim().split(/\s+/)[0] || cliente.businessName?.trim() || "";
  const correo = correoDelCuestionario({ estudio, nombre, clave, url: envio.enlace, contacto, logoUrl: branding?.logoUrl ?? null });

  const enviar = deps.enviar ?? ((m) => sendTransactionalEmail(m));
  const salida = await enviar({ to: email, ...correo, sender, idempotencyKey: `cuestionario-al-firmar:${envio.envioId}` });
  return salida.status === "SENT" ? "ENVIADO" : "NO_SALIO";
}
