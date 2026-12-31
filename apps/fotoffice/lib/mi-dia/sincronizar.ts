import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { clasificarEvento, PALABRA_CIRCUITO_DE_EVENTOS } from "../agentes/saludos/clasificar";
import { SALIDAS } from "../circuitos/constantes";
import { diaYMinuto, sumarDias } from "../equipo/fechas";
import { debeCrearse, fechaAnclada, ocurrenciaSemanal, origenKey, type Ancla } from "./plazos";
import { responsableDe, type Rol } from "./roles";

/**
 * Crea solas las tareas de «Mi día» que no nacen al entrar a una etapa: las ancladas a la fecha
 * del evento, a la creación del trabajo, a un hecho del recorrido o al aniversario, y las tareas
 * fijas semanales. Reubica las ancladas al evento que siguen abiertas si la fecha cambió.
 *
 * Idempotente: cada tarea lleva su `origenKey`, única por espacio (índice parcial en el SQL), y se
 * crea con `createMany({ skipDuplicates: true })`. La corre el cron cada 15 minutos.
 */

type Tx = Prisma.TransactionClient;

/** Un trabajo cerrado sigue recibiendo sus tareas (reseña, ofrecimiento) durante este tiempo. */
const DIAS_DE_CERRADO = 400;
/** Los aniversarios se buscan en la semana que empieza hoy (como `fechaAnclada`). */
const DIAS_DE_AVISO_ANUAL = 7;
const UN_DIA_MS = 86_400_000;

type Modelo = {
  id: string;
  stageId: string;
  circuitId: string;
  title: string;
  days: number;
  required: boolean;
  ancla: Ancla;
  hecho: string | null;
  rol: Rol | null;
  rolUserId: number | null;
  rolParticipanteId: string | null;
  claveCompartida: string | null;
};

type Recorrido = { id: string; circuitId: string; subjectId: string; ownerUserId: number | null; createdAt: Date };

type Comunes = {
  workspaceId: string;
  hoy: string;
  encendidoDesde: string;
  respaldoUserId: number | null;
  rolesEquipo: ReadonlyMap<"POSTVENTA" | "ESTUDIO", number>;
  /** Con los agentes encendidos, los aniversarios de XV y bodas de eventos los prepara el agente de Saludos. */
  saludosPorAgente: boolean;
};

type DatosDelTrabajo = {
  /** El nombre del trabajo (de él sale si es un XV o una boda). */
  nombre: string;
  eventDate: string | null;
  pedidoId: string | null;
  vendedorUserId: number | null;
  puntoResponsableUserId: number | null;
  participantes: { userId: number | null; roleId: string | null }[];
  /** El primer momento (día argentino) de cada hecho del recorrido. */
  hechos: Map<string, string>;
  /** El día (argentino) de la primera cita no anulada del trabajo, para las tareas CITA. */
  citaEn: string | null;
};

/** Un trabajo cerrado sólo sigue recibiendo tareas (y saludos) si terminó bien: cancelado no recibe nada. */
export const SALIDA_QUE_SIGUE = SALIDAS.TRABAJO.exito;
/** Los proyectos suspendidos o «para revisar» no reciben tareas (ni saludos). */
export const PROYECTO_ACTIVO = { suspendedAt: null, revisarDesde: null } as const;

/** Un `@db.Date` llega como medianoche UTC: su día es el de la fecha guardada. */
const diaDeColumna = (d: Date) => d.toISOString().slice(0, 10);
const finDelDia = (fecha: string) => new Date(`${fecha}T23:59:59.999-03:00`);

export async function sincronizarTareas(workspaceId: string, ahora: Date): Promise<{ creadas: number; movidas: number }> {
  const ajustes = await prisma.fotofficeMiDiaAjustes.findUnique({
    where: { workspaceId },
    select: { encendido: true, encendidoDesde: true, respaldoUserId: true, agentesEncendido: true },
  });
  if (!ajustes?.encendido || !ajustes.encendidoDesde) return { creadas: 0, movidas: 0 };

  const roles = await prisma.fotofficeRolEquipo.findMany({ where: { workspaceId }, select: { rol: true, userId: true } });
  const comunes: Comunes = {
    workspaceId,
    hoy: diaYMinuto(ahora).fecha,
    encendidoDesde: diaDeColumna(ajustes.encendidoDesde),
    respaldoUserId: ajustes.respaldoUserId,
    rolesEquipo: new Map(roles.filter((r) => r.rol === "POSTVENTA" || r.rol === "ESTUDIO").map((r) => [r.rol as "POSTVENTA" | "ESTUDIO", r.userId])),
    saludosPorAgente: ajustes.agentesEncendido,
  };

  const total = { creadas: 0, movidas: 0 };
  const deTrabajos = await sincronizarTrabajos(comunes, ahora);
  total.creadas += deTrabajos.creadas;
  total.movidas += deTrabajos.movidas;
  total.creadas += await crearTareasFijas(comunes, ahora);
  return total;
}

async function cargarModelos(workspaceId: string): Promise<Modelo[]> {
  const etapas = await prisma.fotofficeStage.findMany({
    where: { archivedAt: null, circuit: { workspaceId, kind: "TRABAJO" } },
    select: { id: true, circuitId: true },
  });
  if (etapas.length === 0) return [];
  const circuitoDe = new Map(etapas.map((e) => [e.id, e.circuitId]));
  const filas = await prisma.fotofficeStageTaskTemplate.findMany({
    where: { stageId: { in: [...circuitoDe.keys()] }, ancla: { not: "ETAPA" } },
    select: {
      id: true, stageId: true, title: true, days: true, required: true, ancla: true, hecho: true, rol: true, rolUserId: true,
      rolParticipanteId: true, claveCompartida: true,
    },
    orderBy: [{ order: "asc" }, { id: "asc" }],
  });
  return filas.map((f) => ({ ...f, circuitId: circuitoDe.get(f.stageId)!, ancla: f.ancla as Ancla, rol: f.rol as Rol | null }));
}

async function sincronizarTrabajos(c: Comunes, ahora: Date): Promise<{ creadas: number; movidas: number }> {
  const modelos = await cargarModelos(c.workspaceId);
  if (modelos.length === 0) return { creadas: 0, movidas: 0 };
  const modelosDe = new Map<string, Modelo[]>();
  for (const m of modelos) modelosDe.set(m.circuitId, [...(modelosDe.get(m.circuitId) ?? []), m]);

  const seleccion = { id: true, circuitId: true, subjectId: true, ownerUserId: true, createdAt: true } as const;
  const base = { workspaceId: c.workspaceId, kind: "TRABAJO", subjectType: "PROYECTO" };
  const limiteCerrado = new Date(ahora.getTime() - DIAS_DE_CERRADO * UN_DIA_MS);
  const terminado = SALIDA_QUE_SIGUE;
  const recientes: Recorrido[] = await prisma.fotofficeJourney.findMany({
    where: {
      ...base,
      circuitId: { in: [...modelosDe.keys()] },
      OR: [{ closedAt: null }, { closedAt: { gte: limiteCerrado }, outcome: terminado }],
    },
    select: seleccion,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  // Los aniversarios van para todos los eventos con fecha, aunque el trabajo haya cerrado hace años:
  // de esos recorridos viejos se toman sólo los que cumplen años esta semana, y sólo sus tareas ANUAL.
  const circuitosAnuales = [...modelosDe.entries()].filter(([, ms]) => ms.some((m) => m.ancla === "ANUAL")).map(([id]) => id);
  let viejos: Recorrido[] = [];
  if (circuitosAnuales.length > 0) {
    const cumplen = await proyectosQueCumplenAnios(c.workspaceId, c.hoy);
    if (cumplen.length > 0) {
      viejos = await prisma.fotofficeJourney.findMany({
        where: { ...base, circuitId: { in: circuitosAnuales }, subjectId: { in: cumplen }, closedAt: { lt: limiteCerrado }, outcome: terminado },
        select: seleccion,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
    }
  }
  const recorridos = [...recientes.map((j) => ({ j, soloAnual: false })), ...viejos.map((j) => ({ j, soloAnual: true }))];
  if (recorridos.length === 0) return { creadas: 0, movidas: 0 };

  const datos = await cargarDatosDeTrabajos(c.workspaceId, recorridos.map((r) => r.j), modelos);
  const deEventos = c.saludosPorAgente ? await circuitosDeEventos(c.workspaceId, [...modelosDe.keys()]) : new Set<string>();
  /** El aniversario de este trabajo lo saluda el agente de Saludos: no hace falta la tarea a mano. */
  const loSaludaElAgente = (j: Recorrido, d: DatosDelTrabajo) => deEventos.has(j.circuitId) && clasificarEvento(d.nombre) !== null;

  const total = { creadas: 0, movidas: 0 };
  for (const { j, soloAnual } of recorridos) {
    const d = datos.get(j.id);
    if (!d) continue; // proyecto suspendido, para revisar o ajeno
    const sinAnual = loSaludaElAgente(j, d);
    const propios = (modelosDe.get(j.circuitId) ?? []).filter((m) => (m.ancla === "ANUAL" ? !sinAnual : !soloAnual));
    if (propios.length === 0) continue;
    try {
      const r = await prisma.$transaction((tx) => sincronizarRecorrido(tx, c, j, d, propios));
      total.creadas += r.creadas;
      total.movidas += r.movidas;
    } catch (e) {
      console.error("[mi-dia] no se pudo sincronizar un recorrido", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    }
  }
  return total;
}

/** Los circuitos de eventos (los que saluda el agente de Saludos) entre los dados. */
async function circuitosDeEventos(workspaceId: string, ids: string[]): Promise<Set<string>> {
  const filas = await prisma.fotofficeCircuit.findMany({
    where: { workspaceId, id: { in: ids }, name: { contains: PALABRA_CIRCUITO_DE_EVENTOS, mode: "insensitive" } },
    select: { id: true },
  });
  return new Set(filas.map((f) => f.id));
}

/** Ids de los proyectos con fecha de evento cuyo día y mes cae entre hoy y el fin del aviso. */
async function proyectosQueCumplenAnios(workspaceId: string, hoy: string): Promise<string[]> {
  const mesesDias = Array.from({ length: DIAS_DE_AVISO_ANUAL + 1 }, (_, i) => sumarDias(hoy, i).slice(5));
  // Un evento del 29/02 se saluda el 28/02 de los años comunes (ver `fechaAnclada`).
  if (mesesDias.includes("02-28") && !mesesDias.includes("02-29")) mesesDias.push("02-29");
  return proyectosConMesYDia(workspaceId, mesesDias);
}

/** Ids de los proyectos del espacio con fecha de evento cuyo "MM-DD" está en la lista (también los usa el agente de Saludos). */
export async function proyectosConMesYDia(workspaceId: string, mesesDias: string[]): Promise<string[]> {
  const filas = await prisma.$queryRaw<{ id: string }[]>`/* mi-dia-aniversarios */
    SELECT "id" FROM "FotofficeProyecto"
    WHERE "workspaceId" = ${workspaceId}
      AND "eventDate" IS NOT NULL
      AND to_char("eventDate", 'MM-DD') = ANY(${mesesDias}::text[])`;
  return filas.map((f) => f.id);
}

/** Lo que hace falta de cada trabajo para calcular fechas y responsables. Sin los suspendidos ni los para revisar. */
async function cargarDatosDeTrabajos(workspaceId: string, recorridos: Recorrido[], modelos: Modelo[]): Promise<Map<string, DatosDelTrabajo>> {
  const proyectos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, id: { in: [...new Set(recorridos.map((j) => j.subjectId))] }, ...PROYECTO_ACTIVO },
    select: { id: true, name: true, eventDate: true, pedidoId: true },
  });
  const pedidoIds = [...new Set(proyectos.flatMap((p) => (p.pedidoId ? [p.pedidoId] : [])))];
  const pedidos = pedidoIds.length
    ? await prisma.fotofficePedido.findMany({ where: { workspaceId, id: { in: pedidoIds } }, select: { id: true, vendedorUserId: true, puntoRecepcionId: true } })
    : [];
  const puntoIds = [...new Set(pedidos.flatMap((p) => (p.puntoRecepcionId ? [p.puntoRecepcionId] : [])))];
  const puntos = puntoIds.length
    ? await prisma.fotofficePuntoRecepcion.findMany({ where: { workspaceId, id: { in: puntoIds } }, select: { id: true, responsableUserId: true } })
    : [];
  const participantes = proyectos.length
    ? await prisma.fotofficeProyectoParticipante.findMany({
        where: { workspaceId, proyectoId: { in: proyectos.map((p) => p.id) } },
        select: { proyectoId: true, userId: true, roleId: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    : [];
  const tiposDeHecho = [...new Set(modelos.flatMap((m) => (m.hecho ? [m.hecho] : [])))];
  const hechos = tiposDeHecho.length
    ? await prisma.fotofficeProcessedEvent.findMany({
        where: { journeyId: { in: recorridos.map((j) => j.id) }, event: { in: tiposDeHecho } },
        select: { journeyId: true, event: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      })
    : [];

  const conCita = modelos.some((m) => m.ancla === "CITA");
  const citas = conCita && proyectos.length
    ? await prisma.fotofficeCita.findMany({
        where: { workspaceId, proyectoId: { in: proyectos.map((p) => p.id) }, status: { not: "ANULADA" } },
        select: { proyectoId: true, startAt: true },
        orderBy: [{ startAt: "asc" }, { id: "asc" }],
      })
    : [];
  const citaDe = new Map<string, string>();
  for (const ci of citas) if (ci.proyectoId && !citaDe.has(ci.proyectoId)) citaDe.set(ci.proyectoId, diaYMinuto(ci.startAt).fecha);

  const proyectoDe = new Map(proyectos.map((p) => [p.id, p]));
  const pedidoDe = new Map(pedidos.map((p) => [p.id, p]));
  const responsableDelPunto = new Map(puntos.map((p) => [p.id, p.responsableUserId]));
  const resultado = new Map<string, DatosDelTrabajo>();
  for (const j of recorridos) {
    const p = proyectoDe.get(j.subjectId);
    if (!p) continue;
    const pedido = p.pedidoId ? pedidoDe.get(p.pedidoId) : undefined;
    const primeros = new Map<string, string>();
    for (const h of hechos) if (h.journeyId === j.id && !primeros.has(h.event)) primeros.set(h.event, diaYMinuto(h.createdAt).fecha);
    resultado.set(j.id, {
      nombre: p.name,
      eventDate: p.eventDate ? diaDeColumna(p.eventDate) : null,
      pedidoId: p.pedidoId,
      vendedorUserId: pedido?.vendedorUserId ?? null,
      puntoResponsableUserId: pedido?.puntoRecepcionId ? (responsableDelPunto.get(pedido.puntoRecepcionId) ?? null) : null,
      participantes: participantes.filter((x) => x.proyectoId === p.id).map((x) => ({ userId: x.userId, roleId: x.roleId })),
      hechos: primeros,
      citaEn: citaDe.get(p.id) ?? null,
    });
  }
  return resultado;
}

/**
 * Crea las que faltan, reubica las ancladas al evento que siguen abiertas y le da su responsable a
 * las abiertas que siguen en un reemplazo (el fotógrafo o la vendedora pueden cargarse después).
 *
 * Las ancladas nacen sin etapa (`stageId = null`): son del recorrido completo, no de una etapa, así
 * que no frenan el avance ni cuentan en la tarjeta del tablero (ahí se reconocen por `templateId`).
 */
async function sincronizarRecorrido(
  tx: Tx,
  c: Comunes,
  j: Recorrido,
  d: DatosDelTrabajo,
  modelos: Modelo[],
): Promise<{ creadas: number; movidas: number }> {
  if (modelos.length === 0) return { creadas: 0, movidas: 0 };
  const creadoEn = diaYMinuto(j.createdAt).fecha;
  const responsable = new Map(
    modelos.map((m) => [
      m.id,
      responsableDe(m.rol, {
        vendedorUserId: d.vendedorUserId,
        rolesEquipo: c.rolesEquipo,
        puntoResponsableUserId: d.puntoResponsableUserId,
        rolUserId: m.rolUserId,
        rolParticipanteId: m.rolParticipanteId,
        participantes: d.participantes,
        duenoDelRecorrido: j.ownerUserId,
        respaldoUserId: c.respaldoUserId,
      }),
    ]),
  );

  // Lo que el recorrido ya tiene de estas tareas modelo, en cualquier estado: las ancladas (por
  // `templateId`) y las de etapa con el mismo título en la etapa de la tarea modelo (las creó
  // `crearTareasDeEtapa` antes de que la tarea modelo pasara a otra ancla).
  const existentes = await tx.fotofficeTask.findMany({
    where: {
      workspaceId: c.workspaceId,
      journeyId: j.id,
      OR: [
        { templateId: { in: modelos.map((m) => m.id) } },
        { templateId: null, stageId: { in: [...new Set(modelos.map((m) => m.stageId))] }, title: { in: [...new Set(modelos.map((m) => m.title))] } },
      ],
    },
    select: { id: true, templateId: true, stageId: true, title: true, assigneeUserId: true, doneAt: true, noAplicaAt: true },
  });
  // Las ANUAL crean una por año (la clave lleva el año): para ellas alcanza con `origenKey`.
  const yaLaTiene = (m: Modelo) =>
    m.ancla !== "ANUAL" &&
    existentes.some((t) => t.templateId === m.id || (t.templateId === null && t.stageId === m.stageId && t.title === m.title));

  const nuevas: Prisma.FotofficeTaskCreateManyInput[] = [];
  /** origenKey → fecha recalculada de las ancladas al evento o a la cita. */
  const delEvento = new Map<string, string>();
  for (const m of modelos) {
    const plazo = fechaAnclada(
      { ancla: m.ancla, days: m.days },
      { eventDate: d.eventDate, creadoEn, hechoEn: m.hecho ? (d.hechos.get(m.hecho) ?? null) : null, hoy: c.hoy, citaEn: d.citaEn },
    );
    if (!plazo) continue;
    const clave = origenKey({ templateId: m.id, journeyId: j.id, claveCompartida: m.claveCompartida, pedidoId: d.pedidoId, anio: plazo.anio });
    // Las del evento y las de la cita siguen a su fecha si cambia (o si se mueve la cita).
    if (m.ancla === "EVENTO" || m.ancla === "CITA") delEvento.set(clave, plazo.fecha);
    if (!debeCrearse({ fecha: plazo.fecha, hoy: c.hoy, recorridoCreadoEn: creadoEn, encendidoDesde: c.encendidoDesde })) continue;
    if (yaLaTiene(m)) continue;
    nuevas.push({
      workspaceId: c.workspaceId,
      journeyId: j.id,
      stageId: null,
      subjectType: "PROYECTO",
      subjectId: j.subjectId,
      title: m.title,
      dueAt: finDelDia(plazo.fecha),
      assigneeUserId: responsable.get(m.id) ?? null,
      required: m.required,
      createdByUserId: null,
      templateId: m.id,
      origenKey: clave,
      rol: m.rol,
    });
  }
  const creadas = nuevas.length ? (await tx.fotofficeTask.createMany({ data: nuevas, skipDuplicates: true })).count : 0;

  // Quién la hace se recalcula en cada corrida, como la fecha, pero sólo en las abiertas de este
  // recorrido que siguen en un reemplazo (el respaldo, el dueño del recorrido o nadie): así la de
  // participante llega al fotógrafo cuando se lo carga. Una que alguien pasó a otra persona a mano
  // no se mueve más.
  const enReemplazo = (quien: number | null) => quien === null || quien === c.respaldoUserId || quien === j.ownerUserId;
  for (const t of existentes) {
    if (t.templateId === null || t.doneAt !== null || t.noAplicaAt !== null) continue;
    if (!responsable.has(t.templateId) || !enReemplazo(t.assigneeUserId)) continue;
    const quien = responsable.get(t.templateId) ?? null;
    if (t.assigneeUserId === quien) continue;
    await tx.fotofficeTask.updateMany({
      where: { id: t.id, workspaceId: c.workspaceId, doneAt: null, noAplicaAt: null, assigneeUserId: t.assigneeUserId },
      data: { assigneeUserId: quien },
    });
  }

  let movidas = 0;
  if (delEvento.size > 0) {
    const abiertas = await tx.fotofficeTask.findMany({
      where: { workspaceId: c.workspaceId, origenKey: { in: [...delEvento.keys()] }, templateId: { not: null }, doneAt: null, noAplicaAt: null },
      select: { id: true, origenKey: true, dueAt: true },
    });
    for (const t of abiertas) {
      const vence = finDelDia(delEvento.get(t.origenKey!)!);
      if (t.dueAt?.getTime() === vence.getTime()) continue;
      await tx.fotofficeTask.update({ where: { id: t.id }, data: { dueAt: vence } });
      movidas++;
    }
  }
  return { creadas, movidas };
}

/** Las tareas fijas semanales: una por semana, desde su hora, aunque la anterior siga abierta. */
async function crearTareasFijas(c: Comunes, ahora: Date): Promise<number> {
  const fijas = await prisma.fotofficeTareaFija.findMany({
    where: { workspaceId: c.workspaceId, activa: true },
    select: { id: true, title: true, diaSemana: true, horaMin: true, desde: true, rol: true, rolUserId: true },
    orderBy: { id: "asc" },
  });
  let creadas = 0;
  for (const f of fijas) {
    const ocurrencia = ocurrenciaSemanal({ diaSemana: f.diaSemana, horaMin: f.horaMin, desde: diaDeColumna(f.desde) }, ahora);
    if (!ocurrencia) continue;
    const rol = f.rol as Rol | null;
    // Sin recorrido: VENDEDORA, PUNTO o PARTICIPANTE no tienen de dónde salir y caen en el respaldo.
    const assigneeUserId = responsableDe(rol, {
      vendedorUserId: null,
      rolesEquipo: c.rolesEquipo,
      puntoResponsableUserId: null,
      rolUserId: f.rolUserId,
      rolParticipanteId: null,
      participantes: [],
      duenoDelRecorrido: null,
      respaldoUserId: c.respaldoUserId,
    });
    try {
      const r = await prisma.fotofficeTask.createMany({
        data: [{
          workspaceId: c.workspaceId,
          journeyId: null,
          stageId: null,
          subjectType: "EQUIPO",
          subjectId: f.id,
          title: f.title,
          dueAt: finDelDia(ocurrencia.fecha),
          assigneeUserId,
          required: false,
          createdByUserId: null,
          templateId: null,
          origenKey: ocurrencia.origenKey(f.id),
          rol,
        }],
        skipDuplicates: true,
      });
      creadas += r.count;
    } catch (e) {
      console.error("[mi-dia] no se pudo crear una tarea fija", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    }
  }
  return creadas;
}
