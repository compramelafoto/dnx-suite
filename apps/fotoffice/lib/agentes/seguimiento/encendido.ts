import "server-only";
import { prisma } from "@repo/db";
import { DIAS_SIN_TOMAR, tomasActivas } from "../../consultas/disponibles";
import { duenaDe, puedeSerDuena } from "../../consultas/duena";
import { responsableVigente } from "../canal";
import { DIAS_HACIA_ATRAS } from "./escalera";

const UN_DIA_MS = 86_400_000;

/**
 * ¿Está encendido el agente de Seguimiento en este espacio? Se enciende con su fila de responsable
 * (Ruling 21), no con el interruptor general de los agentes: sin responsable de SEGUIMIENTO vigente
 * no propone, no saltea los correos automáticos, no manda el resumen ni le pasa chats a la dueña.
 */
export async function seguimientoEncendido(workspaceId: string): Promise<boolean> {
  return (await responsableVigente(workspaceId, "SEGUIMIENTO")) !== null;
}

/**
 * ¿La seguiría el agente? Mismo criterio que `prepararSeguimientos` para decidir quién la mira:
 * agente encendido, consulta de los últimos 90 días y con una dueña que todavía puede serlo o, sin
 * dueña, con `DIAS_SIN_TOMAR` días o más y sin venta tomada en la Bandeja (seguimiento sin dueña).
 * Lo usan los correos automáticos para no duplicar el seguimiento (y no dejar huérfana la consulta).
 */
export async function agenteSigueLaConsulta(workspaceId: string, leadId: string, ahora: Date): Promise<boolean> {
  if (!(await seguimientoEncendido(workspaceId))) return false;
  const c = await prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { createdAt: true, clientId: true } });
  if (!c || c.createdAt.getTime() < ahora.getTime() - DIAS_HACIA_ATRAS * UN_DIA_MS) return false;
  const duena = await duenaDe(prisma, workspaceId, leadId);
  if (duena !== null) return puedeSerDuena(workspaceId, duena);
  if (c.createdAt.getTime() > ahora.getTime() - DIAS_SIN_TOMAR * UN_DIA_MS) return false;
  return (await tomasActivas(prisma, workspaceId, [c.clientId])).length === 0;
}
