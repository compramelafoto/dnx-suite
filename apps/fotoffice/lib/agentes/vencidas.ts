import "server-only";
import { prisma } from "@repo/db";
import { diaYMinuto, horaLegible } from "../equipo/fechas";
import { aprobacionesVencidas } from "../mi-dia/aprobaciones";
import type { ItemAprobacion } from "../mi-dia/vista";
import type { DepsTelegramApi, TecladoTelegram } from "../telegram/api";
import { destinoAgentes, mandarMensaje, registrarMensaje } from "./canal";
import { tecladoDeCobranza } from "./cobranzas/mensaje";
import { espacioDeLosAgentes } from "./espacio";
import { enHorarioDeAvisos } from "./horario";
import { escaparHtml, tecladoDePropuesta } from "./periodista/mensaje";
import { tecladoDeSaludo } from "./saludos/mensaje";
import { tecladoDeSeguimiento } from "./seguimiento/mensaje";
import { refCompra, tecladoDeCompra } from "./stock/mensaje";
import { pasarVencidaADaniel } from "./stock/resolver";
import { refHilo, refModelo, tecladoModelo, tecladoRespuesta } from "./vendedor/botones";

/**
 * Lo que se venció sin aprobar le llega a Daniel, una sola vez, con los mismos botones que tenía
 * la responsable (o la dueña de la consulta, en Seguimiento). Lo de un agente sin responsable no se avisa: ya le había llegado a él.
 * Para no mandar una ráfaga: sólo lo vencido en las últimas 24 horas (lo más viejo queda en su
 * «Mi día»), hasta 5 por corrida y nunca de noche. Lo corre el cron de «Mi día».
 * La propuesta de compra (Stock) es distinta: lo vencido en manos de Sabi pasa a Daniel tal cual
 * (`PENDIENTE_DANIEL`) y le llega la lista con «Aprobar» y «Descartar».
 */

const VENTANA_MS = 24 * 3_600_000;
export const AVISOS_POR_CORRIDA = 5;

/** Con qué `refId` se anota (el mismo de la propuesta) y qué botones lleva. */
function deQuienEs(item: ItemAprobacion): { refId: string; teclado: TecladoTelegram } {
  switch (item.tipo) {
    case "NOTA":
      return { refId: item.id, teclado: tecladoDePropuesta(item.id) };
    case "MODELO":
      return { refId: refModelo(item.id), teclado: tecladoModelo(item.id) };
    case "RESPUESTA":
      return { refId: refHilo(item.id), teclado: tecladoRespuesta(item.id, { conPropuesta: item.contenido !== null }) };
    case "SALUDO":
      return { refId: item.id, teclado: tecladoDeSaludo(item.id) };
    case "COBRANZA":
      return { refId: item.id, teclado: tecladoDeCobranza(item.id, item.paso ?? 1, { copiar: item.copiar !== undefined }) };
    case "SEGUIMIENTO":
      return { refId: item.id, teclado: tecladoDeSeguimiento(item.id, item.paso ?? 1, { vencido: item.presupuestoVencido ?? false, via: item.via ?? "TEXTO" }) };
    case "COMPRA":
      return { refId: refCompra(item.id), teclado: tecladoDeCompra(item.id) };
  }
}

/** «26/12 a las 14:00», en hora argentina. */
function cuando(instante: string): string {
  const { fecha, minuto } = diaYMinuto(new Date(instante));
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)} a las ${horaLegible(minuto)}`;
}

export async function avisarVencidas(workspaceId: string, ahora: Date, deps: { telegram?: DepsTelegramApi } = {}): Promise<{ avisadas: number }> {
  const total = { avisadas: 0 };
  // El bot de agentes vive en el espacio de los agentes: lo de otro espacio queda en su «Mi día».
  if (workspaceId !== espacioDeLosAgentes()) return total;
  // Se avisa de 8:00 a 20:59, hora argentina.
  if (!enHorarioDeAvisos(ahora)) return total;
  const vencidas = (await aprobacionesVencidas(workspaceId, ahora)).filter((i) => new Date(i.venceEn).getTime() > ahora.getTime() - VENTANA_MS);
  if (vencidas.length === 0) return total;
  const destino = await destinoAgentes();
  if (!destino) return total;

  for (const item of vencidas) {
    if (total.avisadas >= AVISOS_POR_CORRIDA) break;
    // Stock: la compra que Sabi no revisó a tiempo pasa a Daniel (una sola vez: después ya no está en sus manos).
    if (item.tipo === "COMPRA") {
      const r = await pasarVencidaADaniel(workspaceId, item.id, ahora, deps);
      if (r.avisada) total.avisadas++;
      continue;
    }
    const { refId, teclado } = deQuienEs(item);
    // Un aviso anterior a lo que hoy espera (un hilo que volvió a esperar) no cuenta.
    const yaAvisada = await prisma.fotofficeAgenteMensaje.findFirst({
      where: { agente: item.agente, refId, tipo: "VENCIDA", creadoEn: { gt: new Date(item.creadaEn) } },
      select: { id: true },
    });
    if (yaAvisada) continue;
    const texto = `⏰ Se venció sin aprobar: ${escaparHtml(item.titulo)} (de ${escaparHtml(item.responsableNombre!)}, vencía el ${cuando(item.venceEn)}).`;
    const m = await mandarMensaje(destino.token, destino.chatId, texto, teclado, deps.telegram);
    // Sin anotar nada, la corrida siguiente lo vuelve a intentar.
    if (!m.ok) {
      console.error("[agentes] Telegram no aceptó el aviso de algo vencido", { agente: item.agente, codigo: m.codigo });
      continue;
    }
    await registrarMensaje({ workspaceId, agente: item.agente, refId, chatId: destino.chatId, messageId: Number(m.resultado.messageId), tipo: "VENCIDA" });
    total.avisadas++;
  }
  return total;
}
