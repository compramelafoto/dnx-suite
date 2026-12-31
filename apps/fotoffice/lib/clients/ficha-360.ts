import "server-only";
import { prisma } from "@repo/db";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { puedeVerProyectos, type CtxProyectos } from "@/lib/proyectos/acceso";
import { avanceDeRecorrido, grupoDe, infoDeFase, type Grupo } from "@/lib/proyectos/grupos-puro";
import {
  esperaDe,
  fechasProximas,
  semaforoDe,
  type EstadoTestimonio,
  type FechaProxima,
  type GaleriaInvitado,
  type GaleriaResumen,
  type TrabajoAhora,
} from "./ficha-360-puro";

/**
 * Lecturas de la ficha del cliente 360 (diseño 2026-12-03). Sólo leen: nada de acá escribe ni
 * avisa. Toda consulta va con el `workspaceId` de la sesión; los permisos de cada bloque los decide
 * la página antes de llamar (y `cargarAhora` vuelve a mirar el de Proyectos).
 */

/** Tope de proyectos abiertos en la franja «Ahora». */
const TOPE_AHORA = 50;
/** La posventa mira los trabajos entregados en los últimos 18 meses, como mucho 30. */
const DIAS_POSVENTA = 548;
const TOPE_POSVENTA = 30;
const DIA = 86_400_000;

const fmtAr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
/** Un instante → "aaaa-mm-dd" en Buenos Aires. */
const ymdAr = (d: Date | null | undefined) => (d ? fmtAr.format(d) : null);
/** Una columna `@db.Date` (medianoche UTC) → "aaaa-mm-dd". */
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export type CargaAhora = { trabajos: TrabajoAhora[]; suspendidos: number; paraRevisar: number };

/** Los trabajos abiertos del cliente, con su semáforo; los suspendidos y los de «Para revisar» sólo se cuentan. */
export async function cargarAhora(ctx: CtxProyectos, clientId: string, ahora: Date, hoy: string): Promise<CargaAhora> {
  const vacio = { trabajos: [], suspendidos: 0, paraRevisar: 0 };
  if (!puedeVerProyectos(ctx)) return vacio;
  const proyectos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId: ctx.workspaceId, clientId },
    select: { id: true, name: true, eventDate: true, entregaPrometida: true, finalDueDate: true, suspendedAt: true, revisarDesde: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  if (proyectos.length === 0) return vacio;
  const journeys = await prisma.fotofficeJourney.findMany({
    where: { workspaceId: ctx.workspaceId, subjectType: "PROYECTO", subjectId: { in: proyectos.map((p) => p.id) }, closedAt: null, stageId: { not: null } },
    select: { subjectId: true, circuitId: true, stageId: true, stageDueAt: true, circuit: { select: { grupo: true } } },
  });
  const abierto = new Map(journeys.map((j) => [j.subjectId, j]));
  let suspendidos = 0;
  let paraRevisar = 0;
  const activos: typeof proyectos = [];
  for (const p of proyectos) {
    if (!abierto.has(p.id)) continue;
    if (p.revisarDesde) paraRevisar++;
    else if (p.suspendedAt) suspendidos++;
    else if (activos.length < TOPE_AHORA) activos.push(p);
  }
  const circuitIds = [...new Set(activos.map((p) => abierto.get(p.id)!.circuitId))];
  const etapas = circuitIds.length
    ? await prisma.fotofficeStage.findMany({
        where: { circuitId: { in: circuitIds }, circuit: { workspaceId: ctx.workspaceId }, archivedAt: null },
        orderBy: { order: "asc" },
        select: { id: true, circuitId: true, name: true, color: true, order: true, fase: true, retiraEnLocal: true },
      })
    : [];
  const etapasDe = new Map<string, typeof etapas>();
  for (const e of etapas) etapasDe.set(e.circuitId, [...(etapasDe.get(e.circuitId) ?? []), e]);

  const trabajos = activos.map((p): TrabajoAhora => {
    const j = abierto.get(p.id)!;
    const grupo = grupoDe(j.circuit.grupo);
    const evento = ymd(p.eventDate);
    const av = avanceDeRecorrido(grupo, etapasDe.get(j.circuitId) ?? [], j.stageId, evento, hoy);
    const espera = esperaDe(grupo, av.fase, av.etapa?.retiraEnLocal ?? false);
    const entrega = ymd(p.entregaPrometida) ?? ymd(p.finalDueDate);
    const etapaVence = ymdAr(j.stageDueAt);
    const { semaforo, diasAtraso } = semaforoDe({ espera, entrega, etapaVence, fase: av.fase, grupo }, hoy);
    const faseTitulo = espera === "RETIRAR" ? "Listo para retirar" : espera === "ENTREGAR" ? "Para entregar" : infoDeFase(grupo, av.fase).titulo;
    return {
      proyectoId: p.id,
      nombre: p.name,
      grupo,
      fase: av.fase,
      faseTitulo,
      etapaNombre: av.etapa?.nombre ?? null,
      paso: av.paso,
      pasos: av.pasos,
      entrega,
      evento,
      etapaVence,
      espera,
      semaforo,
      diasAtraso,
    };
  });
  return { trabajos, suspendidos, paraRevisar };
}

/** El último ingreso de Caja del cliente ("aaaa-mm-dd" en Buenos Aires), o null. */
export async function cargarUltimoPago(workspaceId: string, clientId: string): Promise<string | null> {
  const m = await prisma.cashMovement.findFirst({
    where: { workspaceId, clientId, kind: "INGRESO" },
    orderBy: { occurredAt: "desc" },
    select: { occurredAt: true },
  });
  return ymdAr(m?.occurredAt);
}

const selectInvitado = {
  id: true,
  name: true,
  clientId: true,
  firstSeenAt: true,
  lastSeenAt: true,
  submittedAt: true,
  finalizedAt: true,
  _count: { select: { selecciones: true } },
} as const;

type FilaInvitado = {
  id: string;
  name: string;
  clientId: string | null;
  firstSeenAt: Date | null;
  lastSeenAt: Date | null;
  submittedAt: Date | null;
  finalizedAt: Date | null;
  _count: { selecciones: number };
};

/**
 * Las galerías del cliente: las de sus proyectos (con todos sus invitados) y aquellas de proyectos
 * de otra persona donde el cliente está invitado (sólo su propio acceso, marcadas con el titular).
 * Sin archivadas ni accesos anulados.
 */
export async function cargarGalerias(workspaceId: string, clientId: string): Promise<GaleriaResumen[]> {
  const select = {
    id: true,
    name: true,
    status: true,
    minSelect: true,
    maxSelect: true,
    proyectoId: true,
    proyecto: { select: { name: true, clientId: true, client: { select: { firstName: true, lastName: true, businessName: true } } } },
    _count: { select: { fotos: { where: { status: "LISTA" } } } },
  } as const;
  const [propias, invitaciones] = await Promise.all([
    prisma.fotofficeGaleria.findMany({
      where: { workspaceId, archivedAt: null, proyecto: { clientId, workspaceId } },
      select: { ...select, clientes: { where: { revokedAt: null }, select: selectInvitado, orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.fotofficeGaleriaCliente.findMany({
      where: { workspaceId, clientId, revokedAt: null, galeria: { archivedAt: null, workspaceId, proyecto: { clientId: { not: clientId } } } },
      select: { ...selectInvitado, galeria: { select } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);
  const invitado = (i: FilaInvitado, g: { minSelect: number | null; maxSelect: number | null; _count: { fotos: number } }): GaleriaInvitado => ({
    nombre: i.name,
    esTitular: i.clientId === clientId,
    primeraVisita: ymdAr(i.firstSeenAt),
    ultimaVisita: ymdAr(i.lastSeenAt),
    elegidas: i._count.selecciones,
    total: g._count.fotos,
    min: g.minSelect,
    max: g.maxSelect,
    entregada: i.submittedAt !== null,
    cerrada: i.finalizedAt !== null,
  });
  return [
    ...propias.map((g) => ({
      id: g.id,
      proyectoId: g.proyectoId,
      nombre: g.name,
      proyectoNombre: g.proyecto.name,
      publicada: g.status === "PUBLICADA",
      ajena: null,
      invitados: g.clientes.map((i) => invitado(i, g)),
    })),
    ...invitaciones.map((i) => ({
      id: i.galeria.id,
      proyectoId: i.galeria.proyectoId,
      nombre: i.galeria.name,
      proyectoNombre: i.galeria.proyecto.name,
      publicada: i.galeria.status === "PUBLICADA",
      ajena: nombreDeContacto(i.galeria.proyecto.client),
      invitados: [invitado(i, i.galeria)],
    })),
  ];
}

/**
 * Los proyectos del cliente que tienen alguna galería publicada. Sólo ids (no expone la galería), así
 * que no depende del permiso de Galerías: sirve para no pedir «publicar la galería» de más.
 */
export async function cargarProyectosConGaleria(workspaceId: string, clientId: string): Promise<string[]> {
  const filas = await prisma.fotofficeGaleria.findMany({
    where: { workspaceId, status: "PUBLICADA", archivedAt: null, proyecto: { clientId, workspaceId } },
    select: { proyectoId: true },
    take: 200,
  });
  return [...new Set(filas.map((f) => f.proyectoId))];
}

/**
 * Los enlaces que ya existen para el cliente. La dirección no se guarda (se rehace con su token):
 * se pide al copiar, con las mismas acciones de la ficha del proyecto y de la galería. Drive y
 * YouTube no tienen un lugar fijo todavía (etapa 6), así que no aparecen.
 */
export type EnlaceTrabajo = {
  proyectoId: string;
  proyectoNombre: string;
  tipo: "CARPETA" | "GALERIA";
  etiqueta: string;
  galeriaClienteId?: string;
};

export async function cargarEnlaces(workspaceId: string, clientId: string, ahora: Date): Promise<EnlaceTrabajo[]> {
  const [carpetas, invitados] = await Promise.all([
    prisma.fotofficeProyecto.findMany({
      where: { workspaceId, clientId, carpetaClienteEmitida: { not: null }, OR: [{ carpetaVence: null }, { carpetaVence: { gt: ahora } }] },
      select: { id: true, name: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.fotofficeGaleriaCliente.findMany({
      where: { workspaceId, clientId, revokedAt: null, galeria: { workspaceId, status: "PUBLICADA", archivedAt: null } },
      select: { id: true, galeria: { select: { name: true, proyecto: { select: { id: true, name: true } } } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);
  return [
    ...invitados.map((i) => ({
      proyectoId: i.galeria.proyecto.id,
      proyectoNombre: i.galeria.proyecto.name,
      tipo: "GALERIA" as const,
      etiqueta: `Galería ${i.galeria.name}`,
      galeriaClienteId: i.id,
    })),
    ...carpetas.map((p) => ({ proyectoId: p.id, proyectoNombre: p.name, tipo: "CARPETA" as const, etiqueta: `Carpeta de ${p.name}` })),
  ];
}

/** `testimonio` es null cuando quien mira no puede ver los testimonios (módulo del sitio web). */
export type EntregadoPosventa = { proyectoId: string; nombre: string; grupo: Grupo; entregado: string; testimonio: EstadoTestimonio | null };
export type CargaPosventa = { entregados: EntregadoPosventa[]; fechas: FechaProxima[]; ultimoEntregado: string | null };

/** Lo entregado en los últimos 18 meses con su testimonio, y las fechas próximas del cliente. */
export async function cargarPosventa(workspaceId: string, clientId: string, ahora: Date, hoy: string, conTestimonios: boolean): Promise<CargaPosventa> {
  const desde = new Date(ahora.getTime() - DIAS_POSVENTA * DIA);
  const [proyectos, perfil] = await Promise.all([
    prisma.fotofficeProyecto.findMany({
      where: { workspaceId, clientId },
      select: { id: true, name: true, eventDate: true, circuit: { select: { grupo: true } } },
      take: 500,
    }),
    prisma.fotofficeContactoPerfil.findFirst({ where: { workspaceId, clientId }, select: { birthday: true } }),
  ]);
  const proyectoDe = new Map(proyectos.map((p) => [p.id, p]));
  const cerrados = proyectos.length
    ? await prisma.fotofficeJourney.findMany({
        where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: proyectos.map((p) => p.id) }, outcome: "TERMINADO", closedAt: { gte: desde } },
        select: { subjectId: true, closedAt: true },
        orderBy: { closedAt: "desc" },
        take: TOPE_POSVENTA,
      })
    : [];
  const ids = cerrados.map((c) => c.subjectId);
  const [testimonios, invitaciones] = ids.length && conTestimonios
    ? await Promise.all([
        prisma.fotofficeTestimonio.findMany({ where: { workspaceId, proyectoId: { in: ids } }, select: { proyectoId: true, calificacion: true } }),
        prisma.fotofficeTestimonioInvitacion.findMany({
          where: { workspaceId, proyectoId: { in: ids } },
          select: { proyectoId: true, enviadaAt: true },
          orderBy: { enviadaAt: "desc" },
        }),
      ])
    : [[], []];
  const dejo = new Map(testimonios.map((t) => [t.proyectoId, t.calificacion]));
  const invitado = new Map<string, Date>();
  for (const i of invitaciones) if (i.proyectoId && !invitado.has(i.proyectoId)) invitado.set(i.proyectoId, i.enviadaAt);

  const vistos = new Set<string>();
  const entregados: EntregadoPosventa[] = [];
  for (const c of cerrados) {
    const p = proyectoDe.get(c.subjectId);
    if (!p || vistos.has(p.id) || !c.closedAt) continue;
    vistos.add(p.id);
    const testimonio: EstadoTestimonio | null = !conTestimonios
      ? null
      : dejo.has(p.id)
      ? { tipo: "DEJO", estrellas: dejo.get(p.id) ?? null }
      : invitado.has(p.id)
        ? { tipo: "INVITADO", enviada: ymdAr(invitado.get(p.id))! }
        : { tipo: "SIN_PEDIR" };
    entregados.push({ proyectoId: p.id, nombre: p.name, grupo: grupoDe(p.circuit.grupo), entregado: ymdAr(c.closedAt)!, testimonio });
  }

  const eventos = proyectos
    .filter((p) => p.eventDate && grupoDe(p.circuit.grupo) === "EVENTOS")
    .map((p) => ({ nombre: p.name, fecha: ymd(p.eventDate)! }));
  const fechas = fechasProximas(eventos, ymd(perfil?.birthday), hoy);
  return { entregados, fechas, ultimoEntregado: entregados[0]?.entregado ?? null };
}
