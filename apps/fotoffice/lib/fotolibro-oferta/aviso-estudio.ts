import "server-only";
import { prisma } from "@repo/db";
import { escapeHtml } from "@/lib/communications/html";
import { sendTransactionalEmail, type OutboundEmail } from "@/lib/communications/send-email";
import { limpiarAsunto } from "@/lib/galerias/asunto";
import { pesosPedido } from "@/lib/pedidos/pantalla";
import { correoValido } from "@/lib/plantillas/contexto";
import { destinatarioDelPresupuesto } from "@/lib/presupuestos/avisos";
import type { FormaDePagoOferta } from "./oferta";

/**
 * Aviso interno al estudio cuando un cliente pide el fotolibro desde su galería (sólo el pedido NUEVO, nunca
 * una repetición). Mismo destinatario que los avisos de compra de la galería (`lib/galerias/avisos-compra.ts`):
 * el responsable de la galería si sigue en el equipo; si no, el dueño. Corre después de responderle al cliente
 * (`after`). Nunca lanza ni loguea datos personales.
 */

export type DatosAvisoEstudio = {
  workspaceId: string;
  pedidoId: string;
  numero: string;
  galeria: { numero: string; nombre: string; ownerUserId: number | null };
  cliente: { nombre: string | null; email: string | null; telefono: string | null };
  forma: FormaDePagoOferta;
  cuotas: number;
  total: number;
  /** Lo que tiene que transferir ahora (con el monto único, si lo hay). */
  primeraTransferencia: number | null;
};

export type DepsAvisoEstudio = { enviarInterno?: (m: OutboundEmail) => ReturnType<typeof sendTransactionalEmail>; appOrigin?: string };

export type ResultadoAvisoEstudio = "ENVIADO" | "NO_ENVIADO" | "SIN_DESTINATARIO" | "SIN_CORREO" | "ERROR";

export async function avisarEstudioPedidoOferta(d: DatosAvisoEstudio, deps: DepsAvisoEstudio = {}): Promise<ResultadoAvisoEstudio> {
  try {
    const para = await destinatarioDelPresupuesto(d.workspaceId, d.galeria.ownerUserId);
    if (para === null) return "SIN_DESTINATARIO";
    const usuario = await prisma.user.findUnique({ where: { id: para }, select: { email: true } });
    if (!correoValido(usuario?.email)) return "SIN_CORREO";
    const origen = (deps.appOrigin ?? (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "")).replace(/\/+$/, "");
    const enlace = origen ? `${origen}/pedidos/${encodeURIComponent(d.pedidoId)}` : null;
    const nombre = d.cliente.nombre || "Un cliente";
    const forma = d.forma === "UN_PAGO" ? "1 solo pago por transferencia (con descuento)" : `${d.cuotas} pagos sin recargo por transferencia`;
    const lineas = [
      "Hola:",
      "",
      `${nombre} pidió el fotolibro de la fiesta desde su galería.`,
      "",
      `Cliente: ${nombre}`,
      `Correo: ${d.cliente.email || "—"}`,
      `Teléfono: ${d.cliente.telefono || "—"}`,
      `Galería: ${d.galeria.numero} (${d.galeria.nombre})`,
      `Forma de pago: ${forma}`,
      `Total: ${pesosPedido(d.total)}`,
      `Primera transferencia: ${d.primeraTransferencia === null ? "—" : pesosPedido(d.primeraTransferencia)}`,
      `Pedido N° ${d.numero}`,
      ...(enlace ? ["", enlace] : []),
    ];
    const html = lineas.map((l) => (l === "" ? "<br>" : l === enlace ? `<p><a href="${escapeHtml(l)}">Ver el pedido en FOTOFFICE</a></p>` : `<p>${escapeHtml(l)}</p>`)).join("");
    const enviar = deps.enviarInterno ?? ((m: OutboundEmail) => sendTransactionalEmail(m));
    const r = await enviar({ to: usuario!.email!, subject: limpiarAsunto(`Nuevo pedido de fotolibro: ${nombre}`), html, text: lineas.join("\n") });
    if (r.status !== "SENT") console.error("[fotolibro-oferta] el aviso al estudio no salió", { status: r.status });
    return r.status === "SENT" ? "ENVIADO" : "NO_ENVIADO";
  } catch (e) {
    console.error("[fotolibro-oferta] falló el aviso al estudio", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    return "ERROR";
  }
}
