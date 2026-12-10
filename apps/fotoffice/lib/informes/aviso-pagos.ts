import "server-only";
import { prisma } from "@repo/db";
import { escapeHtml } from "@/lib/communications/html";
import { sendTransactionalEmail, type OutboundEmail } from "@/lib/communications/send-email";
import { hoyEnBuenosAires } from "@/lib/listado/periodos";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";
import { fechaParaBase } from "@/lib/pedidos/plan";
import { correoValido } from "@/lib/plantillas/contexto";
import { textoAvisoPagos } from "./aviso-pagos-texto";
import { REPORTS_MODULE_KEY } from "./constantes";
import { pagosParaAvisar } from "./cronograma";
import { leerCobrosPendientes, leerPagosPendientes } from "./cronograma-datos";
import { sumarDias } from "./fechas";
import { DIAS_PENDIENTES_RECIENTES } from "./por-evento";

/**
 * Aviso diario de pagos (Finanzas, etapa B): a las 8 de Buenos Aires, un correo al dueño y a los
 * administradores de cada organización con Finanzas encendido, con los pagos que vencen hoy y en
 * los próximos 3 días (y los atrasados del último mes, los lunes). Correo interno con el remitente
 * de FOTOFFICE. Nunca lanza por una organización y el registro sólo guarda códigos.
 */

export const DIAS_PROXIMOS_AVISO = 3;
export const DIAS_ATRASADOS_AVISO = 30;

export type DepsAvisoPagos = {
  enviar?: (m: OutboundEmail) => Promise<{ status: string }>;
  appOrigin?: string;
  moduloEncendido?: (workspaceId: string) => Promise<boolean>;
  hoy?: string;
};

export type ReporteAvisoPagos = { organizaciones: number; enviados: number; fallidos: number };

function registrarFalla(error: unknown): void {
  const e = error as { name?: string; code?: string } | null;
  console.error("[informes][aviso-pagos] falló una organización", { error: e?.name ?? "desconocido", codigo: e?.code ?? null });
}

function armarCorreo(lineas: string[], enlace: string | null): { html: string; text: string } {
  const todo = ["Hola:", "", ...lineas];
  const html =
    todo.map((l) => (l === "" ? "<br>" : `<p>${escapeHtml(l)}</p>`)).join("") +
    (enlace ? `<p><a href="${escapeHtml(enlace)}">Ver el cronograma en FOTOFFICE</a></p>` : "");
  return { html, text: [...todo, ...(enlace ? ["", enlace] : [])].join("\n") };
}

export async function enviarAvisosDePagos(deps: DepsAvisoPagos = {}): Promise<ReporteAvisoPagos> {
  const hoy = deps.hoy ?? hoyEnBuenosAires();
  const hasta = sumarDias(hoy, DIAS_PROXIMOS_AVISO);
  const desdeAtrasados = sumarDias(hoy, -DIAS_ATRASADOS_AVISO);
  // Sólo las organizaciones con algo que vence en la ventana (atrasados del último mes incluidos).
  const grupos = await prisma.fotofficeCuentaPagar.groupBy({
    by: ["workspaceId"],
    where: { paidAt: null, dueDate: { gte: fechaParaBase(desdeAtrasados), lte: fechaParaBase(hasta) } },
  });
  const encendido = deps.moduloEncendido ?? ((ws: string) => isModuleEnabledForWorkspace(ws, REPORTS_MODULE_KEY));
  const enviar = deps.enviar ?? ((m: OutboundEmail) => sendTransactionalEmail(m));
  const origen = (deps.appOrigin ?? (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "")).replace(/\/+$/, "");
  let enviados = 0;
  let fallidos = 0;
  let organizaciones = 0;
  for (const { workspaceId } of grupos) {
    try {
      if (!(await encendido(workspaceId))) continue;
      organizaciones++;
      const { pagos } = await leerPagosPendientes(workspaceId, hasta);
      const delDia = pagosParaAvisar(pagos, hoy, DIAS_PROXIMOS_AVISO);
      delDia.atrasados = delDia.atrasados.filter((p) => p.fecha !== null && p.fecha >= desdeAtrasados);
      const { cobros } = await leerCobrosPendientes(workspaceId, hoy, sumarDias(hoy, -1));
      const limite = sumarDias(hoy, -DIAS_PENDIENTES_RECIENTES);
      const cobrosVencidos = desdeCentavos(cobros.filter((c) => c.fecha >= limite).reduce((a, c) => a + aCentavos(c.importe), 0));
      const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } });
      const t = textoAvisoPagos({ ...delDia, cobrosVencidos, organizacion: ws?.name ?? "FOTOFFICE" }, hoy);
      if (!t) continue;
      const miembros = await prisma.workspaceMembership.findMany({
        where: { workspaceId, role: { in: ["WORKSPACE_OWNER", "WORKSPACE_ADMIN"] } },
        select: { user: { select: { email: true } } },
      });
      const correos = [...new Set(miembros.map((m) => m.user?.email?.trim().toLowerCase()).filter((e): e is string => correoValido(e)))];
      const correo = armarCorreo(t.lineas, origen ? `${origen}/informes/cronograma` : null);
      for (const to of correos) {
        const r = await enviar({ to, subject: t.asunto, html: correo.html, text: correo.text });
        if (r.status === "SENT") enviados++;
        else fallidos++;
      }
    } catch (e) {
      fallidos++;
      registrarFalla(e);
    }
  }
  return { organizaciones, enviados, fallidos };
}
