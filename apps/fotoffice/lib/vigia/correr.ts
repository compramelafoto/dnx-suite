import "server-only";
import { prisma } from "@repo/db";
import { menosCargada } from "@/lib/bandeja/bot/derivacion";
import { primerNombre } from "@/lib/bandeja/bot/eventos-con-portfolio";
import { detalleDeError } from "@/lib/bandeja/registro";
import { escapar } from "@/lib/bandeja/telegram-puro";
import { esCuentaPropia, leerAjustes, type AjustesVigia } from "./ajustes";
import { chatsEnEspera, type EnEspera } from "./datos";
import { cerrarVencidas, crearPropuesta, esperasDescartadas } from "./propuestas";
import { redactar, type Redaccion } from "./redactar";
import { avisoQueToca, enHorarioDeAvisos, type TipoAvisoChat } from "./reglas";
import { cuando } from "./tarjetas";
import { mandarAvisoAjeno, mandarAvisoPersona, mandarLista, mandarTarjetaPropia, mandarTexto, tieneTelegram, type DepsVigiaTelegram } from "./telegram";

/**
 * Una corrida del vigía (§5 del diseño 2026-12-27): mira quién espera respuesta y le avisa a una
 * persona. No asigna chats ni le escribe a ningún cliente. Cada aviso se reserva en la base antes de
 * mandarlo (la clave única frena una corrida doble) y se suelta si no salió, para reintentar.
 */

const MINUTO_MS = 60_000;
const DIA_MS = 86_400_000;
/** Más avisos que éstos para una misma persona van en una sola lista. */
export const MAXIMO_SUELTOS = 5;
/** Chats por corrida: los demás entran en la siguiente (cada uno puede llevar una consulta a Claude). */
const MAXIMO_POR_CORRIDA = 30;
const A_LA_VEZ = 4;
/** Pasado este tiempo no se le pide nada más a la IA: los avisos que faltan salen sin propuesta. */
const PLAZO_IA_MS = 90_000;
/** Una reserva sin mandar más vieja que esto es de una corrida que se cortó. */
const MINUTOS_RESERVA = 10;
export const PREFIJO_RECORDATORIO = "recordatorio:";

export type ReporteVigia = {
  avisos: number;
  cerrados: number;
  recordatorios: number;
  fallidos: number;
  /** Sólo con `soloContar`: a quién le avisaría. */
  detalle?: { chatId: string; cliente: string; tipo: TipoAvisoChat; para: string }[];
};

export type DepsCorrer = { soloContar?: boolean; redactar?: typeof redactar; telegram?: DepsVigiaTelegram; /** Para medir cuánto lleva la corrida. */ reloj?: () => number };

/** A quién avisarle de un chat sin responsable: la misma de la vez anterior o la menos cargada. */
export function elegirAvisada(candidatas: number[], abiertos: Map<number, number>, anterior: number | null): number | null {
  return anterior !== null && candidatas.includes(anterior) ? anterior : menosCargada(candidatas, abiertos);
}

type Destino = { clase: "PROPIA" | "AJENA" | "PERSONA"; /** A quién le toca el chat. */ userId: number | null };
type Pendiente = { chat: EnEspera; tipo: TipoAvisoChat; destino: Destino };
type Listo = Pendiente & { avisoId: string; redaccion: Redaccion | null; propuesta: { id: string; texto: string } | null };

const clave = (refId: string, momento: Date) => `${refId}|${momento.getTime()}`;

async function atencionDe(workspaceId: string): Promise<number[]> {
  const conexion = await prisma.fotofficeWaConexion.findUnique({ where: { workspaceId }, select: { atencionUserIds: true } });
  const ids = conexion?.atencionUserIds ?? [];
  if (ids.length === 0) return [];
  const socios = await prisma.workspaceMembership.findMany({ where: { workspaceId, userId: { in: ids } }, select: { userId: true } });
  return ids.filter((id) => socios.some((s) => s.userId === id));
}

async function nombresDe(ids: readonly (number | null)[]): Promise<Map<number, string>> {
  const unicos = [...new Set(ids.filter((id): id is number => id !== null))];
  if (unicos.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unicos } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, primerNombre(u.name) ?? "otra persona"]));
}

/** Qué avisos tocan ahora y a quién, sin escribir nada. */
async function queToca(ajustes: AjustesVigia, ahora: Date, soloContar: boolean): Promise<Pendiente[]> {
  const { workspaceId } = ajustes;
  // Con la ventana ya cerrada no hay aviso: esos van a «para contactar».
  const chats = await chatsEnEspera(workspaceId, ahora, { desde: new Date(ahora.getTime() - DIA_MS) });
  if (chats.length === 0) return [];
  const previos = await prisma.fotofficeVigiaAviso.findMany({
    where: { workspaceId, refId: { in: chats.map((c) => c.id) } },
    orderBy: { createdAt: "asc" },
    select: { refId: true, momento: true, tipo: true, clasificacion: true, avisadoUserId: true, enviadoEn: true, intentos: true },
  });
  // Los que no salieron por una falla de Telegram se vuelven a intentar.
  const hechos = new Set(previos.filter((a) => a.enviadoEn !== null || a.intentos === 0).map((a) => `${clave(a.refId, a.momento)}|${a.tipo}`));
  const cerrados = new Set(previos.filter((a) => a.clasificacion === "cierre").map((a) => clave(a.refId, a.momento)));
  const descartadas = await esperasDescartadas(workspaceId, chats.map((c) => c.id));
  const avisada = new Map<string, number>();
  for (const a of previos) if (a.tipo === "ESPERA" && a.avisadoUserId !== null) avisada.set(a.refId, a.avisadoUserId);

  const candidatas = await atencionDe(workspaceId);
  const abiertos = new Map<number, number>();
  const sumar = (id: number | null | undefined) => id != null && abiertos.set(id, (abiertos.get(id) ?? 0) + 1);
  for (const c of chats) sumar(c.asignadoUserId ?? avisada.get(c.id));

  const pendientes: Pendiente[] = [];
  for (const chat of chats) {
    if (!soloContar && (!ajustes.encendidoDesde || chat.desde.getTime() < ajustes.encendidoDesde.getTime())) continue;
    const tipo = avisoQueToca({ desde: chat.desde, cierre: chat.cierre, ahora });
    if (tipo !== "ESPERA" && tipo !== "CIERRE") continue;
    const k = clave(chat.id, chat.desde);
    if (hechos.has(`${k}|${tipo}`) || cerrados.has(k) || descartadas.has(clave(chat.id, chat.ultimoEntranteEn!))) continue;
    // Lo que está en Disponibles lo ve todo el equipo: sólo se avisa si está por vencer.
    if (tipo === "ESPERA" && chat.asignadoUserId === null && chat.motivoPase === "EVENTO") continue;

    let destino: Destino;
    if (esCuentaPropia(ajustes, chat.asignadoUserId)) destino = { clase: "PROPIA", userId: chat.asignadoUserId };
    else if (tipo === "CIERRE") destino = { clase: "AJENA", userId: chat.asignadoUserId };
    else {
      const userId = chat.asignadoUserId ?? elegirAvisada(candidatas, abiertos, avisada.get(chat.id) ?? null);
      if (chat.asignadoUserId === null && !avisada.has(chat.id)) sumar(userId);
      destino = { clase: userId !== null && (await tieneTelegram(workspaceId, userId)) ? "PERSONA" : "AJENA", userId };
    }
    pendientes.push({ chat, tipo, destino });
    if (!soloContar && pendientes.length >= MAXIMO_POR_CORRIDA) break;
  }
  return pendientes;
}

const esDuplicado = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

/** Reserva el aviso y lee la charla con Claude. Null: lo tiene otra corrida o no hace falta avisar. */
async function preparar(workspaceId: string, p: Pendiente, ahora: Date, d: DepsCorrer, conIA: boolean): Promise<Listo | "CERRADO" | null> {
  let avisoId: string;
  let reintento = false;
  try {
    const aviso = await prisma.fotofficeVigiaAviso.create({
      data: { workspaceId, refId: p.chat.id, momento: p.chat.desde, tipo: p.tipo, avisadoUserId: p.destino.userId, createdAt: ahora },
      select: { id: true },
    });
    avisoId = aviso.id;
  } catch (e) {
    if (!esDuplicado(e)) throw e;
    const id = await retomar(p);
    if (!id) return null;
    avisoId = id;
    reintento = true;
  }
  try {
    if (p.destino.clase === "PROPIA") {
      // La del aviso anterior (o de un envío que falló) sigue sirviendo si el cliente no escribió más.
      const previa = await prisma.fotofficePropuesta.findFirst({
        where: { workspaceId, chatId: p.chat.id, estado: "PENDIENTE", venceEn: { gt: ahora } },
        select: { id: true, texto: true, datos: true, esperaDesde: true },
      });
      if (previa?.texto && previa.esperaDesde?.getTime() === p.chat.ultimoEntranteEn?.getTime()) {
        const resumen = (previa.datos as { resumen?: unknown } | null)?.resumen;
        return { ...p, avisoId, propuesta: { id: previa.id, texto: previa.texto }, redaccion: { clase: "necesita_respuesta", resumen: typeof resumen === "string" ? resumen : "", respuesta: previa.texto } };
      }
    }
    if (!conIA || reintento) return { ...p, avisoId, redaccion: null, propuesta: null };
    const redaccion = await (d.redactar ?? redactar)(workspaceId, p.chat.id, { ahora });
    if (redaccion?.clase === "cierre") {
      await prisma.fotofficeVigiaAviso.update({ where: { id: avisoId }, data: { clasificacion: "cierre", avisadoUserId: null } });
      return "CERRADO";
    }
    return { ...p, avisoId, redaccion, propuesta: null };
  } catch (e) {
    await soltar([avisoId]);
    throw e;
  }
}

/** Se queda con un aviso que no salió en otra corrida. Null: lo tiene otra, o ya se mandó. */
async function retomar(p: Pendiente): Promise<string | null> {
  const donde = { refId: p.chat.id, momento: p.chat.desde, tipo: p.tipo };
  const r = await prisma.fotofficeVigiaAviso.updateMany({ where: { ...donde, enviadoEn: null, intentos: { gt: 0 } }, data: { intentos: 0, avisadoUserId: p.destino.userId } });
  if (r.count !== 1) return null;
  return (await prisma.fotofficeVigiaAviso.findFirst({ where: donde, select: { id: true } }))?.id ?? null;
}

/** No salió: queda para la corrida siguiente. */
async function reintentarDespues(ids: string[], ahora: Date): Promise<void> {
  await prisma.fotofficeVigiaAviso
    .updateMany({ where: { id: { in: ids }, enviadoEn: null }, data: { intentos: 1, createdAt: ahora } })
    .catch((e: unknown) => console.error("[vigia] no se pudo dejar un aviso para reintentar", detalleDeError(e)));
}

async function soltar(ids: string[]): Promise<void> {
  await prisma.fotofficeVigiaAviso.deleteMany({ where: { id: { in: ids }, enviadoEn: null } }).catch((e: unknown) => console.error("[vigia] no se pudo soltar un aviso", detalleDeError(e)));
}

/** Guarda la propuesta de un chat propio. Si no se puede, el aviso sale igual, sin propuesta. Null: el chat cambió mientras se redactaba. */
async function conPropuesta(workspaceId: string, l: Listo, ahora: Date): Promise<Listo | null> {
  if (l.destino.clase !== "PROPIA" || l.propuesta || !l.redaccion?.respuesta) return l;
  try {
    const { respuesta: texto, resumen } = l.redaccion;
    const r = await crearPropuesta({ workspaceId, chatId: l.chat.id, texto, userId: l.destino.userId!, origen: "VIGIA", resumen, visto: l.chat, ahora });
    if (r.ok) return { ...l, propuesta: { id: r.id, texto } };
    if (!r.cambio) return l;
    await soltar([l.avisoId]);
    return null;
  } catch (e) {
    console.error("[vigia] no se pudo guardar una propuesta", detalleDeError(e));
    return l;
  }
}

async function mandarUno(workspaceId: string, l: Listo, ahora: Date, nombres: Map<number, string>, d: DepsVigiaTelegram): Promise<boolean> {
  const respuesta = l.propuesta?.texto ?? (l.destino.clase === "PROPIA" ? null : (l.redaccion?.respuesta ?? null));
  const datos = {
    chatId: l.chat.id, nombre: l.chat.nombre, desde: l.chat.desde, cierre: l.chat.cierre, ahora, resumen: l.redaccion?.resumen || null, propuesta: respuesta, tipo: l.tipo,
  };
  if (l.destino.clase === "PROPIA") return mandarTarjetaPropia(workspaceId, { ...datos, propuestaId: l.propuesta?.id ?? null }, d);
  // Si a esa persona no le llega (p. ej. bloqueó el bot), sigue de largo y le llega a Daniel.
  if (l.destino.clase === "PERSONA" && (await mandarAvisoPersona(workspaceId, l.destino.userId!, datos, d).catch(() => false))) return true;
  const responsable = l.destino.userId === null ? null : (nombres.get(l.destino.userId) ?? null);
  return mandarAvisoAjeno(workspaceId, { ...datos, responsable, motivo: l.tipo === "CIERRE" ? "CIERRE" : "SIN_TELEGRAM" }, d);
}

/** Los recordatorios de Daniel que ya vencieron: un aviso cada uno. */
async function avisarRecordatorios(ajustes: AjustesVigia, ahora: Date, reporte: ReporteVigia, d: DepsVigiaTelegram): Promise<void> {
  if (!enHorarioDeAvisos(ahora) || !ajustes.encendidoDesde) return;
  const { workspaceId } = ajustes;
  const tareas = await prisma.fotofficeTask.findMany({
    where: {
      workspaceId, assigneeUserId: { in: ajustes.cuentasPropias }, doneAt: null, noAplicaAt: null,
      origenKey: { startsWith: PREFIJO_RECORDATORIO }, dueAt: { lte: ahora, gte: ajustes.encendidoDesde },
    },
    orderBy: { dueAt: "asc" },
    select: { id: true, title: true, dueAt: true },
  });
  if (tareas.length === 0) return;
  const hechos = await prisma.fotofficeVigiaAviso.findMany({ where: { workspaceId, tipo: "RECORDATORIO", refId: { in: tareas.map((t) => t.id) } }, select: { refId: true, momento: true } });
  const ya = new Set(hechos.map((h) => clave(h.refId, h.momento)));
  for (const t of tareas) {
    if (ya.has(clave(t.id, t.dueAt!))) continue;
    try {
      const aviso = await prisma.fotofficeVigiaAviso.create({
        data: { workspaceId, refId: t.id, momento: t.dueAt!, tipo: "RECORDATORIO", avisadoUserId: ajustes.cuentasPropias[0] ?? null, createdAt: ahora }, select: { id: true },
      });
      if (await mandarTexto(workspaceId, null, `🔔 <b>Recordatorio</b>\n${escapar(t.title)}`, d).catch(() => false)) {
        await prisma.fotofficeVigiaAviso.update({ where: { id: aviso.id }, data: { enviadoEn: ahora } });
        reporte.recordatorios++;
      } else {
        await soltar([aviso.id]);
        reporte.fallidos++;
      }
    } catch (e) {
      if (esDuplicado(e)) continue;
      reporte.fallidos++;
      console.error("[vigia] falló un recordatorio", detalleDeError(e));
    }
  }
}

export async function correrVigia(workspaceId: string, ahora: Date, d: DepsCorrer = {}): Promise<ReporteVigia> {
  const reporte: ReporteVigia = { avisos: 0, cerrados: 0, recordatorios: 0, fallidos: 0 };
  const ajustes = await leerAjustes(workspaceId);
  if (!ajustes || (!ajustes.encendido && !d.soloContar)) return reporte;

  if (d.soloContar) {
    const pendientes = await queToca(ajustes, ahora, true);
    const nombres = await nombresDe(pendientes.map((p) => p.destino.userId));
    reporte.avisos = pendientes.length;
    reporte.detalle = pendientes.map((p) => {
      const nombre = p.destino.userId === null ? "nadie" : (nombres.get(p.destino.userId) ?? "otra persona");
      const para = p.destino.clase === "PERSONA" ? nombre : p.destino.clase === "PROPIA" ? "Daniel" : `Daniel (le toca a ${nombre})`;
      return { chatId: p.chat.id, cliente: p.chat.nombre, tipo: p.tipo, para };
    });
    return reporte;
  }

  const telegram = d.telegram ?? {};
  await cerrarVencidas(workspaceId, ahora);
  await prisma.fotofficeVigiaAviso.deleteMany({
    where: { workspaceId, enviadoEn: null, clasificacion: null, createdAt: { lt: new Date(ahora.getTime() - MINUTOS_RESERVA * MINUTO_MS) } },
  });

  const pendientes = await queToca(ajustes, ahora, false);
  const listos: Listo[] = [];
  const reloj = d.reloj ?? Date.now;
  const limite = reloj() + PLAZO_IA_MS;
  for (let i = 0; i < pendientes.length; i += A_LA_VEZ) {
    const conIA = reloj() < limite;
    const tanda = await Promise.allSettled(pendientes.slice(i, i + A_LA_VEZ).map((p) => preparar(workspaceId, p, ahora, d, conIA)));
    for (const r of tanda) {
      if (r.status === "rejected") {
        reporte.fallidos++;
        console.error("[vigia] no se pudo preparar un aviso", detalleDeError(r.reason));
      } else if (r.value === "CERRADO") reporte.cerrados++;
      else if (r.value) {
        const listo = await conPropuesta(workspaceId, r.value, ahora);
        if (listo) listos.push(listo);
      }
    }
  }

  const nombres = await nombresDe(listos.map((l) => l.destino.userId));
  /** Quién lo recibe: una persona del equipo, o Daniel (null). */
  const grupos = new Map<number | null, Listo[]>();
  for (const l of listos) {
    const quien = l.destino.clase === "PERSONA" ? l.destino.userId : null;
    grupos.set(quien, [...(grupos.get(quien) ?? []), l]);
  }
  const terminar = async (grupo: Listo[], mandar: () => Promise<boolean>) => {
    const ids = grupo.map((l) => l.avisoId);
    const salio = await mandar().catch((e: unknown) => {
      console.error("[vigia] no se pudo mandar un aviso", detalleDeError(e));
      return false;
    });
    if (!salio) {
      await reintentarDespues(ids, ahora);
      reporte.fallidos += grupo.length;
      return;
    }
    reporte.avisos += grupo.length;
    for (const l of grupo) {
      await prisma.fotofficeVigiaAviso
        .update({ where: { id: l.avisoId }, data: { enviadoEn: ahora, clasificacion: l.redaccion?.clase ?? null } })
        .catch((e: unknown) => console.error("[vigia] no se pudo anotar un aviso", detalleDeError(e)));
    }
  };
  for (const [quien, grupo] of grupos) {
    if (grupo.length > MAXIMO_SUELTOS) {
      const items = grupo.map((l) => ({
        chatId: l.chat.id, nombre: l.chat.nombre, desde: l.chat.desde,
        detalle: l.tipo === "CIERRE" && l.chat.cierre ? `cierra ${cuando(l.chat.cierre, ahora)}` : l.redaccion?.resumen || null,
      }));
      await terminar(grupo, async () => {
        if (await mandarLista(workspaceId, quien, items, ahora, telegram).catch(() => false)) return true;
        if (quien === null) return false;
        const deQuien = `le toca a ${nombres.get(quien) ?? "otra persona"}`;
        return mandarLista(workspaceId, null, items.map((x) => ({ ...x, detalle: x.detalle ? `${deQuien}: ${x.detalle}` : deQuien })), ahora, telegram);
      });
    } else {
      for (const l of grupo) await terminar([l], () => mandarUno(workspaceId, l, ahora, nombres, telegram));
    }
  }

  await avisarRecordatorios(ajustes, ahora, reporte, telegram);
  return reporte;
}
