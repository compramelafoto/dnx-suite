import "server-only";
import { prisma } from "@repo/db";
import { pesosConPunto } from "../../bandeja/bot/presentacion-xv";
import { ESTADOS_CAPTACION } from "../../circuitos/constantes";
import { nombreDePersona } from "../../consultas/duena";
import { diaDeSemana, hoyArgentina, medianocheArgentina, sumarDias } from "../../equipo/fechas";
import { escaparHtml } from "../../presupuesto-automatico/resumen";
import { alternativaPrincipal, type Alternativa } from "../../presupuestos/alternativas";
import type { DepsTelegramApi } from "../../telegram/api";
import { destinoAgentes, mandarMensaje } from "../canal";
import { enHorarioDeAvisos } from "../horario";
import { seguimientoEncendido } from "./encendido";
import { ESTADOS_SEGUIDOS, presupuestosMasRecientes } from "./preparar";

/**
 * El resumen de los lunes del agente «Seguimiento de consultas»: le llega a Daniel por Telegram con
 * lo que hizo cada vendedora la semana anterior (de lunes a domingo, hora argentina), el dinero en
 * presupuestos abiertos y cuántas consultas no tienen dueña. Lo corre el cron de «Mi día».
 */

export type FilaResumen = { nombre: string; consultas: number; seguidos: number; ganadas: number; perdidas: number };

export function tasaDeCierre(ganadas: number, perdidas: number): string {
  const cerradas = ganadas + perdidas;
  return cerradas === 0 ? "—" : `${Math.round((ganadas / cerradas) * 100)} %`;
}

/** El HTML de Telegram. `semana`: "del 28/12 al 03/01". */
export function textoDelResumen(d: { semana: string; filas: FilaResumen[]; abiertoArs: number; sinDuena: number }): string {
  const titulo = `📊 <b>Seguimiento de consultas</b> · semana ${escaparHtml(d.semana)}`;
  if (d.filas.length === 0 && d.abiertoArs === 0 && d.sinDuena === 0) return `${titulo}\n\nSemana sin movimiento.`;
  const filas = d.filas.map(
    (f) =>
      `<b>${escaparHtml(f.nombre)}</b>: consultas ${f.consultas} · seguidos ${f.seguidos} · ganadas ${f.ganadas} · perdidas ${f.perdidas} · tasa ${tasaDeCierre(f.ganadas, f.perdidas)}`,
  );
  return [
    titulo,
    "",
    ...(filas.length > 0 ? [...filas, ""] : []),
    `Dinero en presupuestos abiertos: ${pesosConPunto(d.abiertoArs)}`,
    `Consultas sin dueña: ${d.sinDuena}`,
  ].join("\n");
}

/** El total de una versión: el de la opción «más elegida» (o la primera); sin opciones, el de la versión. */
function totalDeVersion(totals: unknown): number {
  const t = (totals ?? {}) as { total?: unknown; alternativas?: (Alternativa & { totales?: { total?: unknown } })[] };
  const principal = Array.isArray(t.alternativas) ? alternativaPrincipal(t.alternativas) : null;
  const total = Number(principal ? principal.totales?.total : t.total);
  return Number.isFinite(total) ? total : 0;
}

/** Las cuentas del resumen de la semana `[desde, hasta)`. */
async function armar(workspaceId: string, desde: Date, hasta: Date): Promise<{ filas: FilaResumen[]; abiertoArs: number; sinDuena: number }> {
  const [duenos, consultas, seguidos, cerrados] = await Promise.all([
    prisma.workspaceMembership.findMany({ where: { workspaceId, role: "WORKSPACE_OWNER" }, select: { userId: true } }),
    prisma.fotofficeConsulta.findMany({ where: { workspaceId }, select: { leadId: true, vendedoraUserId: true } }),
    prisma.fotofficeSeguimiento.findMany({ where: { workspaceId, estado: "ENVIADA", resueltaEn: { gte: desde, lt: hasta } }, select: { duenaUserId: true } }),
    prisma.fotofficeJourney.findMany({
      where: { workspaceId, kind: "VENTA", subjectType: "CAPTACION", closedAt: { gte: desde, lt: hasta } },
      select: { subjectId: true, outcome: true },
    }),
  ]);
  const abiertos = await prisma.serviceSalesLead.findMany({
    where: { workspaceId, id: { in: consultas.map((c) => c.leadId) }, status: { in: [...ESTADOS_CAPTACION] } },
    select: { id: true },
  });
  const abierta = new Set(abiertos.map((l) => l.id));
  const duenosIds = new Set(duenos.map((d) => d.userId));
  const vendedoraDe = new Map(consultas.map((c) => [c.leadId, c.vendedoraUserId]));

  const porPersona = new Map<number, Omit<FilaResumen, "nombre">>();
  /** Null si no tiene o si es el dueño del espacio (no figura como vendedora). */
  const filaDe = (userId: number | null | undefined) => {
    if (userId === null || userId === undefined || duenosIds.has(userId)) return null;
    let fila = porPersona.get(userId);
    if (!fila) porPersona.set(userId, (fila = { consultas: 0, seguidos: 0, ganadas: 0, perdidas: 0 }));
    return fila;
  };

  let sinDuena = 0;
  for (const c of consultas) {
    if (!abierta.has(c.leadId)) continue;
    const fila = filaDe(c.vendedoraUserId);
    if (fila) fila.consultas++;
    else sinDuena++;
  }
  for (const s of seguidos) {
    const fila = filaDe(s.duenaUserId);
    if (fila) fila.seguidos++;
  }
  for (const j of cerrados) {
    if (j.outcome !== "GANADA" && j.outcome !== "PERDIDA") continue;
    const fila = filaDe(vendedoraDe.get(j.subjectId));
    if (!fila) continue;
    if (j.outcome === "GANADA") fila.ganadas++;
    else fila.perdidas++;
  }

  // Por consulta abierta manda su presupuesto más reciente, como en el agente: cuenta si sigue sin
  // aceptar, sin rechazar y sin pedido (también vencido).
  const masRecientes = [...(await presupuestosMasRecientes(workspaceId, [...abierta])).values()];
  const pedidos = await prisma.fotofficePedido.findMany({ where: { workspaceId, presupuestoId: { in: masRecientes.map((p) => p.id) } }, select: { presupuestoId: true } });
  const conPedido = new Set((pedidos as { presupuestoId: string | null }[]).map((p) => p.presupuestoId));
  const versionIds = masRecientes.flatMap((p) =>
    ESTADOS_SEGUIDOS.has(p.status) && p.acceptedVersionId === null && !conPedido.has(p.id) && p.currentVersionId ? [p.currentVersionId] : [],
  );
  const versiones = await prisma.fotofficePresupuestoVersion.findMany({
    where: { workspaceId, id: { in: versionIds } },
    select: { totals: true },
  });
  const abiertoArs = Math.round(versiones.reduce((suma, v) => suma + totalDeVersion(v.totals), 0));

  const filas = await Promise.all([...porPersona].map(async ([userId, f]) => ({ nombre: await nombreDePersona(userId), ...f })));
  filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  return { filas, abiertoArs, sinDuena };
}

/** "AAAA-MM-DD" → "dd/mm". */
const diaMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/**
 * Los lunes (día argentino), desde que abre el horario de avisos, una vez por semana. Devuelve si lo mandó en esta llamada.
 *
 * Se anota ANTES de mandar: el `messageId` provisorio (la fecha en negativo, que Telegram nunca usa)
 * choca en el índice único (chat, mensaje) si otra corrida llegó a la vez. Si el envío falla, se
 * borra la anotación y lo reintenta la corrida siguiente.
 */
export async function mandarResumenSemanal(workspaceId: string, ahora: Date, deps: { telegram?: DepsTelegramApi } = {}): Promise<boolean> {
  const lunes = hoyArgentina(ahora);
  if (diaDeSemana(lunes) !== 0) return false;
  if (!enHorarioDeAvisos(ahora)) return false;
  // Sólo con el agente encendido (su responsable vigente, Ruling 21).
  if (!(await seguimientoEncendido(workspaceId))) return false;
  const refId = `resumen-${lunes}`;
  const anotado = await prisma.fotofficeAgenteMensaje.findFirst({ where: { workspaceId, agente: "SEGUIMIENTO", refId }, select: { id: true } });
  if (anotado) return false;
  const destino = await destinoAgentes();
  if (!destino) return false;

  const desde = sumarDias(lunes, -7);
  const datos = await armar(workspaceId, medianocheArgentina(desde), medianocheArgentina(lunes));
  const texto = textoDelResumen({ semana: `del ${diaMes(desde)} al ${diaMes(sumarDias(lunes, -1))}`, ...datos });

  const clave = { chatId: destino.chatId, messageId: -Number(lunes.replaceAll("-", "")) };
  try {
    // `tipo` sólo admite PROPUESTA o VENCIDA (restricción de la base).
    await prisma.fotofficeAgenteMensaje.create({ data: { workspaceId, agente: "SEGUIMIENTO", refId, tipo: "PROPUESTA", ...clave } });
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "P2002") return false;
    throw error;
  }
  const envio = await mandarMensaje(destino.token, destino.chatId, texto, null, deps.telegram);
  if (envio.ok) return true;
  await prisma.fotofficeAgenteMensaje.deleteMany({ where: { workspaceId, agente: "SEGUIMIENTO", refId } });
  return false;
}
