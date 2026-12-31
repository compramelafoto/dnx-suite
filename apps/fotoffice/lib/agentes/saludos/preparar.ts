import "server-only";
import { prisma } from "@repo/db";
import { diaYMinuto, sumarDias } from "../../equipo/fechas";
import { agentesVigentesEn } from "../../mi-dia/ajustes";
import { PROYECTO_ACTIVO, proyectosConMesYDia, SALIDA_QUE_SIGUE } from "../../mi-dia/sincronizar";
import { nombreDeContacto } from "../../pedidos/nombre-contacto";
import { finDeRedaccion, hayTiempoParaRedactar } from "../horario";
import type { DepsTelegramApi } from "../../telegram/api";
import { destinoDelAgente, espacioDeLosAgentes, mandarMensaje, registrarMensaje } from "../canal";
import type { DepsClaude } from "../claude";
import { clasificarEvento, fechaDelSaludo, numeroDelSaludo, PALABRA_CIRCUITO_DE_EVENTOS, type TipoSaludo } from "./clasificar";
import { mensajeDeSaludo, tecladoDeSaludo } from "./mensaje";
import type { Aprendido, DatosSaludo } from "./prompt";
import { redactorDeClaude, type Redactar } from "./redactor";

/**
 * El agente de Saludos: cada año, el día anterior (o el mismo día) al aniversario de una boda o al
 * cumpleaños de una quinceañera, prepara el saludo con Claude y se lo pasa por Telegram a quien
 * responde por Saludos (o queda en su «Mi día»). Nada sale solo: al aprobarlo se abre WhatsApp
 * con el texto (ver `resolver.ts`). Lo corre el cron de «Mi día».
 */

export const SALUDOS_POR_CORRIDA = 10;
/** Un pendiente que pasó estos días desde su fecha se descarta solo (no queda vencido para siempre). */
const DIAS_PARA_DESCARTAR = 7;
/** Tiempo para redactar todos los saludos de una corrida (el cron tiene 300 s en total). */
const TIEMPO_DE_REDACCION_MS = 120_000;
const UN_DIA_MS = 86_400_000;

export type DepsSaludos = {
  /** Por omisión, Claude (con `claude`). */
  redactar?: Redactar;
  claude?: DepsClaude;
  telegram?: DepsTelegramApi;
  /** El momento (ms) en que termina la corrida del cron, compartido por los agentes. */
  limite?: number;
};

/** Un `@db.Date` llega como medianoche UTC: su día es el de la fecha guardada. */
const diaDeColumna = (d: Date) => d.toISOString().slice(0, 10);
const finDelDia = (fecha: string) => new Date(`${fecha}T23:59:59.999-03:00`);

/** Las correcciones (`correccionesPedidas`) son una lista de textos en una columna Json. */
export function listaDeTextos(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

/** Las últimas 10 correcciones pedidas a saludos del espacio (la más nueva primero) y los últimos 3 aprobados. */
export async function aprendidoDelEspacio(workspaceId: string): Promise<Aprendido> {
  const [corregidos, aprobados] = await Promise.all([
    prisma.fotofficeSaludo.findMany({
      where: { workspaceId, correcciones: { gt: 0 } },
      select: { correccionesPedidas: true },
      orderBy: [{ creadoEn: "desc" }, { id: "desc" }],
      take: 10,
    }),
    prisma.fotofficeSaludo.findMany({
      where: { workspaceId, estado: "APROBADO" },
      select: { texto: true },
      orderBy: [{ resueltoEn: "desc" }, { id: "desc" }],
      take: 3,
    }),
  ]);
  return {
    correcciones: corregidos.flatMap((s) => listaDeTextos(s.correccionesPedidas).reverse()).slice(0, 10),
    aprobados: aprobados.map((a) => a.texto),
  };
}

/** Con qué nombre firma el estudio: el nombre comercial del espacio o, si no hay, el nombre del espacio. */
export async function nombreDelEstudio(workspaceId: string): Promise<string> {
  const [marca, espacio] = await Promise.all([
    prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { commercialName: true } }),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
  ]);
  return marca?.commercialName?.trim() || espacio?.name?.trim() || "el estudio";
}

type FilaSaludo = { workspaceId: string; proyectoId: string; clientId: string; fechaEvento: Date; anio: number; tipo: string };

/** Lo que hace falta para escribir y mostrar un saludo ya guardado. */
export async function datosDelSaludo(s: FilaSaludo): Promise<DatosSaludo> {
  const [cliente, proyecto] = await Promise.all([
    prisma.client.findFirst({ where: { id: s.clientId, workspaceId: s.workspaceId }, select: { firstName: true, lastName: true, businessName: true } }),
    prisma.fotofficeProyecto.findFirst({ where: { id: s.proyectoId, workspaceId: s.workspaceId }, select: { name: true } }),
  ]);
  const tipo: TipoSaludo = s.tipo === "BODA" ? "BODA" : "XV";
  const fechaEvento = diaDeColumna(s.fechaEvento);
  return {
    tipo,
    numero: numeroDelSaludo(tipo, fechaEvento, s.anio),
    nombre: nombreDeContacto(cliente),
    trabajo: proyecto?.name ?? "",
    fecha: fechaDelSaludo(fechaEvento, s.anio),
  };
}

/**
 * A qué chat de Telegram va un saludo. El bot de agentes y los Telegram del equipo viven en el
 * espacio de los agentes (DNX Estudio): los saludos de otro espacio quedan sólo en su «Mi día».
 */
export async function destinoDeSaludos(workspaceId: string): Promise<{ token: string; chatId: string } | null> {
  return workspaceId === espacioDeLosAgentes() ? destinoDelAgente("SALUDOS") : null;
}

/** Manda el saludo con sus botones y lo anota (para entender después el botón o la respuesta). */
export async function mandarSaludo(
  s: { id: string; workspaceId: string; texto: string; correcciones: number },
  datos: DatosSaludo,
  destino: { token: string; chatId: string } | null,
  telegram: DepsTelegramApi = {},
): Promise<void> {
  if (!destino) return; // sin Telegram vinculado: queda sólo en «Mi día»
  const html = mensajeDeSaludo({ ...datos, texto: s.texto, version: s.correcciones });
  const m = await mandarMensaje(destino.token, destino.chatId, html, tecladoDeSaludo(s.id), telegram);
  if (!m.ok) {
    console.error("[saludos] Telegram no aceptó el saludo", { codigo: m.codigo });
    return;
  }
  await registrarMensaje({ workspaceId: s.workspaceId, agente: "SALUDOS", refId: s.id, chatId: destino.chatId, messageId: Number(m.resultado.messageId), tipo: "PROPUESTA" });
}

/**
 * Pasa a DESCARTADO los pendientes que ya pasaron 7 días de su fecha. `venceEn` es el fin del día
 * del saludo: el día 7 empieza 6 días y 1 ms después (Argentina no cambia la hora).
 */
async function descartarViejos(workspaceId: string, ahora: Date): Promise<void> {
  await prisma.fotofficeSaludo.updateMany({
    where: { workspaceId, estado: "PENDIENTE", venceEn: { lt: new Date(ahora.getTime() - (DIAS_PARA_DESCARTAR - 1) * UN_DIA_MS) } },
    data: { estado: "DESCARTADO", resueltoEn: ahora },
  });
}

type Candidato = { proyectoId: string; clientId: string; fechaEvento: string; anio: number; tipo: TipoSaludo; trabajo: string; fecha: string };

/**
 * Los trabajos de los circuitos de eventos cuyo saludo de este año cae hoy o mañana (día
 * argentino), de años anteriores, reconocidos por su nombre y todavía sin saludo. Foto y video del
 * mismo evento (mismo cliente y fecha) cuentan como uno. Con el mismo criterio que las tareas
 * anuales (`sincronizar.ts`): el trabajo puede estar cerrado si terminó bien, pero uno cancelado,
 * suspendido o «para revisar» no se saluda.
 */
async function buscarCandidatos(workspaceId: string, hoy: string): Promise<Candidato[]> {
  const dias = [hoy, sumarDias(hoy, 1)];
  const mesesDias = dias.map((d) => d.slice(5));
  // Un evento del 29/02 se saluda el 28/02 de los años comunes.
  if (mesesDias.includes("02-28") && !mesesDias.includes("02-29")) mesesDias.push("02-29");
  const ids = await proyectosConMesYDia(workspaceId, mesesDias);
  if (ids.length === 0) return [];
  const proyectos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, id: { in: ids }, eventDate: { not: null }, ...PROYECTO_ACTIVO, circuit: { name: { contains: PALABRA_CIRCUITO_DE_EVENTOS, mode: "insensitive" } } },
    select: { id: true, name: true, clientId: true, eventDate: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (proyectos.length === 0) return [];
  const recorridos = await prisma.fotofficeJourney.findMany({
    where: {
      workspaceId, kind: "TRABAJO", subjectType: "PROYECTO", subjectId: { in: proyectos.map((p) => p.id) },
      OR: [{ closedAt: null }, { outcome: SALIDA_QUE_SIGUE }],
    },
    select: { subjectId: true },
  });
  const vigentes = new Set(recorridos.map((r) => r.subjectId));

  const anios = [...new Set(dias.map((d) => Number(d.slice(0, 4))))];
  const porClave = new Map<string, Candidato>();
  for (const p of proyectos) {
    if (!vigentes.has(p.id)) continue;
    const tipo = clasificarEvento(p.name);
    if (!tipo || !p.eventDate) continue;
    const fechaEvento = diaDeColumna(p.eventDate);
    for (const anio of anios) {
      if (anio <= Number(fechaEvento.slice(0, 4))) continue;
      const fecha = fechaDelSaludo(fechaEvento, anio);
      if (!dias.includes(fecha)) continue;
      const clave = `${p.clientId}|${fechaEvento}|${anio}`;
      if (!porClave.has(clave)) porClave.set(clave, { proyectoId: p.id, clientId: p.clientId, fechaEvento, anio, tipo, trabajo: p.name, fecha });
    }
  }
  if (porClave.size === 0) return [];

  const existentes = await prisma.fotofficeSaludo.findMany({
    where: { workspaceId, anio: { in: anios }, clientId: { in: [...new Set([...porClave.values()].map((c) => c.clientId))] } },
    select: { clientId: true, fechaEvento: true, anio: true },
  });
  for (const e of existentes) porClave.delete(`${e.clientId}|${diaDeColumna(e.fechaEvento)}|${e.anio}`);
  return [...porClave.values()].slice(0, SALUDOS_POR_CORRIDA);
}

export async function prepararSaludos(workspaceId: string, ahora: Date, deps: DepsSaludos = {}): Promise<{ preparados: number; fallidos: number }> {
  const total = { preparados: 0, fallidos: 0 };
  if (!(await agentesVigentesEn(workspaceId))) return total;
  await descartarViejos(workspaceId, ahora);

  const candidatos = await buscarCandidatos(workspaceId, diaYMinuto(ahora).fecha);
  if (candidatos.length === 0) return total;

  const clientes = await prisma.client.findMany({
    where: { workspaceId, id: { in: [...new Set(candidatos.map((c) => c.clientId))] } },
    select: { id: true, firstName: true, lastName: true, businessName: true },
  });
  const nombreDe = new Map(clientes.map((c) => [c.id, nombreDeContacto(c)]));
  const [aprendido, estudio] = await Promise.all([aprendidoDelEspacio(workspaceId), nombreDelEstudio(workspaceId)]);
  const redactar = deps.redactar ?? redactorDeClaude(deps.claude);
  const reloj = deps.claude?.ahora ?? Date.now;
  const hasta = finDeRedaccion(deps.limite, reloj(), TIEMPO_DE_REDACCION_MS);
  const destino = await destinoDeSaludos(workspaceId);

  for (const c of candidatos) {
    const datos: DatosSaludo = { tipo: c.tipo, numero: numeroDelSaludo(c.tipo, c.fechaEvento, c.anio), nombre: nombreDe.get(c.clientId) ?? nombreDeContacto(null), trabajo: c.trabajo, fecha: c.fecha };
    // Sin tiempo, los que faltan quedan para la corrida siguiente.
    if (!hayTiempoParaRedactar(deps.limite, reloj())) break;
    const r = await redactar({ estudio, datos, aprendido }, hasta);
    // Si Claude falla no se guarda nada: la corrida siguiente lo vuelve a intentar.
    if (!r.ok) {
      total.fallidos++;
      console.error("[saludos] Claude no pudo escribir un saludo", { motivo: r.motivo });
      continue;
    }
    let saludo: { id: string };
    try {
      saludo = await prisma.fotofficeSaludo.create({
        data: {
          workspaceId, proyectoId: c.proyectoId, clientId: c.clientId, fechaEvento: new Date(`${c.fechaEvento}T00:00:00.000Z`), anio: c.anio,
          tipo: c.tipo, texto: r.texto, venceEn: finDelDia(c.fecha),
        },
        select: { id: true },
      });
    } catch (e) {
      // Otra corrida lo guardó mientras tanto: ya está.
      if ((e as { code?: unknown } | null)?.code === "P2002") continue;
      total.fallidos++;
      console.error("[saludos] no se pudo guardar un saludo", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
      continue;
    }
    await mandarSaludo({ id: saludo.id, workspaceId, texto: r.texto, correcciones: 0 }, datos, destino, deps.telegram);
    total.preparados++;
  }
  return total;
}
