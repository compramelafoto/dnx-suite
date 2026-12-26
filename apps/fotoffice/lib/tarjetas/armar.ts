import "server-only";
import { prisma } from "@repo/db";
import { hoyArgentina, medianocheArgentina, sumarDias } from "@/lib/equipo/fechas";
import { itemsGuardados } from "@/lib/presupuestos/versiones";
import { cantidadDelPedido, elegirFotos, huellaDeSeleccion, nombreDeGaleria, nombreSugerido, PREFIJO_TAREA, TARJETAS_POR_JUEGO, type FotoElegible } from "./reglas";

/**
 * El agente Diseñador, su primera tarea: con la selección que el cliente mandó para el fotolibro propone el
 * juego de tarjetas souvenir y le deja a cada aprobador la tarea de revisarlo. Sólo prepara: no guarda
 * archivos en la carpeta del trabajo (con proveedor cargado saldrían solos) ni manda nada.
 */

export const TITULO_TAREA = "Aprobar las tarjetas souvenir";
export const CLAVE_TAREA = (armadoId: string, userId: number) => `${PREFIJO_TAREA}${armadoId}:${userId}`;

export const SIN_SELECCION = "Todavía no hay una selección enviada por el cliente en este pedido.";
export const POCAS_FOTOS = `No se armaron las tarjetas souvenir: la selección del cliente tiene que tener al menos ${TARJETAS_POR_JUEGO} fotos.`;
const NO_ES_DE_TARJETAS = "Este trabajo no es de tarjetas souvenir o ya se mandó a imprimir.";
const YA_ARMADAS = "Las tarjetas de este trabajo ya están armadas.";

export type AjustesTarjetas = { circuitId: string; aprobadores: number[]; proveedorId: string | null };

/** Los ajustes del espacio, o null si está apagado o le falta el circuito. */
export async function ajustesEncendidos(workspaceId: string): Promise<AjustesTarjetas | null> {
  const a = await prisma.fotofficeTarjetasAjustes.findUnique({
    where: { workspaceId },
    select: { encendido: true, circuitId: true, aprobadores: true, proveedorId: true },
  });
  return a?.encendido && a.circuitId ? { circuitId: a.circuitId, aprobadores: a.aprobadores, proveedorId: a.proveedorId } : null;
}

export type Seleccion = { galeriaClienteId: string; galeriaId: string; galeria: string; fotos: (FotoElegible & { fileName: string; originalKey: string; viewKey: string | null; thumbKey: string | null })[] };

/** Las fotos elegidas por un cliente de una galería, listas y sin videos. */
export async function fotosElegidas(workspaceId: string, galeriaClienteId: string): Promise<Seleccion["fotos"]> {
  const elegidas = await prisma.fotofficeGaleriaSeleccion.findMany({ where: { workspaceId, galeriaClienteId }, select: { fotoId: true } });
  if (elegidas.length === 0) return [];
  return prisma.fotofficeGaleriaFoto.findMany({
    where: { workspaceId, id: { in: elegidas.map((e) => e.fotoId) }, status: "LISTA", mediaType: "FOTO" },
    select: { id: true, width: true, height: true, order: true, fileName: true, originalKey: true, viewKey: true, thumbKey: true },
    orderBy: [{ order: "asc" }, { id: "asc" }],
  });
}

/** La selección enviada del pedido. Si hay varias, primero la de la sesión y después la más nueva. */
export async function seleccionDelPedido(workspaceId: string, pedidoId: string): Promise<Seleccion | null> {
  const proyectos = await prisma.fotofficeProyecto.findMany({ where: { workspaceId, pedidoId }, select: { id: true, circuitId: true } });
  const [circuitos, galerias] = await Promise.all([
    prisma.fotofficeCircuit.findMany({ where: { workspaceId, id: { in: proyectos.map((p) => p.circuitId) } }, select: { id: true, name: true } }),
    prisma.fotofficeGaleria.findMany({
      where: { workspaceId, proyectoId: { in: proyectos.map((p) => p.id) }, kind: "SELECCION", archivedAt: null },
      select: { id: true, name: true, proyectoId: true },
    }),
  ]);
  if (galerias.length === 0) return null;
  const clientes = await prisma.fotofficeGaleriaCliente.findMany({
    where: { workspaceId, galeriaId: { in: galerias.map((g) => g.id) }, revokedAt: null, submittedAt: { not: null }, status: { not: "EN_PROGRESO" } },
    select: { id: true, galeriaId: true, submittedAt: true },
  });
  const deSesion = new Set(circuitos.filter((c) => /sesi[oó]n fotogr/i.test(c.name)).map((c) => c.id));
  const proyectosDeSesion = new Set(proyectos.filter((p) => deSesion.has(p.circuitId)).map((p) => p.id));
  const galeriaDe = new Map(galerias.map((g) => [g.id, g]));
  const esSesion = (c: { galeriaId: string }) => (proyectosDeSesion.has(galeriaDe.get(c.galeriaId)!.proyectoId) ? 1 : 0);
  const elegido = [...clientes].sort((a, b) => esSesion(b) - esSesion(a) || b.submittedAt!.getTime() - a.submittedAt!.getTime())[0];
  if (!elegido) return null;
  return {
    galeriaClienteId: elegido.id, galeriaId: elegido.galeriaId, galeria: galeriaDe.get(elegido.galeriaId)!.name,
    fotos: await fotosElegidas(workspaceId, elegido.id),
  };
}

async function proponerNombre(workspaceId: string, clientId: string, galeria: string): Promise<string | null> {
  const envios = await prisma.fotofficeCuestionarioEnvio.findMany({
    where: { workspaceId, clientId, estado: "RESPONDIDO" }, select: { respuestas: true }, orderBy: { createdAt: "desc" }, take: 5,
  });
  for (const e of envios) {
    const nombre = nombreSugerido(e.respuestas);
    if (nombre) return nombre;
  }
  return nombreDeGaleria(galeria);
}

const esDuplicado = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

export async function armarTrabajo(workspaceId: string, proyectoId: string, ahora: Date): Promise<{ ok: true; armadoId: string } | { ok: false; error: string }> {
  const ajustes = await ajustesEncendidos(workspaceId);
  if (!ajustes) return { ok: false, error: "Las tarjetas automáticas no están encendidas." };
  const p = await prisma.fotofficeProyecto.findFirst({
    where: { id: proyectoId, workspaceId, circuitId: ajustes.circuitId, proveedorEnviadoAt: null },
    select: { id: true, clientId: true, pedidoId: true, pedidoItemIndex: true },
  });
  if (!p?.pedidoId) return { ok: false, error: NO_ES_DE_TARJETAS };
  const seleccion = await seleccionDelPedido(workspaceId, p.pedidoId);
  if (!seleccion) return { ok: false, error: SIN_SELECCION };
  const piezas = elegirFotos(seleccion.fotos);
  if (!piezas) return { ok: false, error: POCAS_FOTOS };
  const nombre = await proponerNombre(workspaceId, p.clientId, seleccion.galeria);
  const pedido = p.pedidoItemIndex === null ? null : await prisma.fotofficePedido.findFirst({ where: { id: p.pedidoId, workspaceId }, select: { items: true } });
  const cantidad = cantidadDelPedido(pedido ? itemsGuardados(pedido.items)[p.pedidoItemIndex!]?.cantidad : null);
  const vence = new Date(medianocheArgentina(sumarDias(hoyArgentina(ahora), 2)).getTime() - 1);
  try {
    const armadoId = await prisma.$transaction(async (tx) => {
      const a = await tx.fotofficeTarjetasArmado.create({
        data: { workspaceId, proyectoId, galeriaClienteId: seleccion.galeriaClienteId, huella: huellaDeSeleccion(seleccion.fotos.map((f) => f.id)), piezas, nombre, cantidad },
        select: { id: true },
      });
      for (const userId of new Set(ajustes.aprobadores)) {
        await tx.fotofficeTask.create({
          data: {
            workspaceId, subjectType: "PROYECTO", subjectId: proyectoId, title: TITULO_TAREA, dueAt: vence,
            assigneeUserId: userId, required: true, origenKey: CLAVE_TAREA(a.id, userId),
          },
        });
      }
      return a.id;
    });
    return { ok: true, armadoId };
  } catch (e) {
    if (esDuplicado(e)) return { ok: false, error: YA_ARMADAS };
    throw e;
  }
}

/**
 * Cierra las tareas de aprobar de los trabajos que ya se mandaron por otro lado o se cerraron: como no se tildan a
 * mano, si no quedarían atrasadas para siempre en «Mi día».
 */
async function cerrarSinSentido(workspaceId: string, ahora: Date): Promise<void> {
  const abiertas = await prisma.fotofficeTask.findMany({
    where: { workspaceId, origenKey: { startsWith: PREFIJO_TAREA }, doneAt: null, noAplicaAt: null },
    select: { id: true, subjectId: true },
  });
  if (abiertas.length === 0) return;
  const ids = [...new Set(abiertas.map((t) => t.subjectId))];
  const [pendientes, cerrados] = await Promise.all([
    prisma.fotofficeProyecto.findMany({ where: { workspaceId, id: { in: ids }, proveedorEnviadoAt: null }, select: { id: true } }),
    prisma.fotofficeJourney.findMany({ where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: ids }, closedAt: { not: null } }, select: { subjectId: true } }),
  ]);
  const terminados = new Set(cerrados.map((j) => j.subjectId));
  const vigentes = new Set(pendientes.map((p) => p.id).filter((id) => !terminados.has(id)));
  const sobran = abiertas.filter((t) => !vigentes.has(t.subjectId)).map((t) => t.id);
  if (sobran.length > 0) await prisma.fotofficeTask.updateMany({ where: { workspaceId, id: { in: sobran }, doneAt: null }, data: { noAplicaAt: ahora } });
}

/** Cron: arma los trabajos de tarjetas que ya tienen la selección del cliente. Uno que falla no frena a los demás. */
export async function armarPendientes(workspaceId: string, ahora: Date): Promise<{ armados: number; avisos: number }> {
  const cuenta = { armados: 0, avisos: 0 };
  const ajustes = await ajustesEncendidos(workspaceId);
  if (!ajustes) return cuenta;
  await cerrarSinSentido(workspaceId, ahora);
  const candidatos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, circuitId: ajustes.circuitId, pedidoId: { not: null }, proveedorEnviadoAt: null, suspendedAt: null, revisarDesde: null },
    select: { id: true },
  });
  const ids = candidatos.map((c) => c.id);
  if (ids.length === 0) return cuenta;
  const [yaArmados, cerrados] = await Promise.all([
    prisma.fotofficeTarjetasArmado.findMany({ where: { workspaceId, proyectoId: { in: ids } }, select: { proyectoId: true } }),
    prisma.fotofficeJourney.findMany({ where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: ids }, closedAt: { not: null } }, select: { subjectId: true } }),
  ]);
  const saltear = new Set([...yaArmados.map((a) => a.proyectoId), ...cerrados.map((j) => j.subjectId)]);
  for (const id of ids.filter((x) => !saltear.has(x))) {
    try {
      const r = await armarTrabajo(workspaceId, id, ahora);
      if (r.ok) cuenta.armados++;
      else if (r.error === POCAS_FOTOS && (await prisma.fotofficeProyectoNota.count({ where: { workspaceId, proyectoId: id, body: POCAS_FOTOS } })) === 0) {
        await prisma.fotofficeProyectoNota.create({ data: { workspaceId, proyectoId: id, authorUserId: null, body: POCAS_FOTOS } });
        cuenta.avisos++;
      }
    } catch (e) {
      console.error("[tarjetas] no se pudo armar un trabajo", { proyectoId: id, error: e instanceof Error ? e.message : "desconocido" });
    }
  }
  return cuenta;
}
