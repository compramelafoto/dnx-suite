import "server-only";
import { prisma } from "@repo/db";
import { responsableVigente } from "../agentes/canal";
import { avisosDeCobranzas } from "../agentes/cobranzas/preparar";
import { avisosDeSeguimiento } from "../agentes/seguimiento/preparar";
import { enlaceDelConteo, SUJETO_CONTEO } from "../agentes/stock/conteo";
import { contarDisponibles } from "../bandeja/lecturas";
import { rangoDelMes, resumirVentas } from "../bandeja/ventas/mis-ventas";
import { pedidosVendidos } from "../bandeja/ventas/mis-ventas-servidor";
import { adaptadorDe, type NombreDeSujeto } from "../circuitos/sujetos";
import { leerAjustes as leerAjustesConsultas } from "../consultas/ajustes";
import { diaYMinuto, medianocheArgentina, sumarDias } from "../equipo/fechas";
import { resumenDePlan } from "../pedidos/estado";
import { nombreDeContacto } from "../pedidos/nombre-contacto";
import { fechaDeBase, fechaParaBase, pesosDeBase, planesDe } from "../pedidos/plan";
import { SALIDAS } from "../circuitos/constantes";
import { suspendidosEntre } from "../proyectos/proyectos";
import { aprobacionesDe, type QuienAprueba } from "./aprobaciones";
import { estaEncendido } from "./encendido";
import { fichasDeSujetos } from "./fichas";
import { nombreDe } from "./nombre";
import { responsableDeCuota } from "./roles";
import { agrupar, DIAS_DE_GRACIA_CUOTA, textoCuota, type FichaTarea, type ItemMiDia, type MiDia } from "./vista";

/**
 * Junta lo que la pantalla «Mi día» le muestra a una persona: sus tareas, las cuotas que le toca
 * cobrar y los contadores del costado. Sólo lee. Quien llama ya comprobó que la persona es del
 * espacio y le pasa si lo administra.
 */

export type CtxMiDia = { workspaceId: string; userId: number; esAdmin: boolean };

const LOTE = 1000;
/** Los pedidos que siguen teniendo algo para cobrar. */
const ESTADOS_VIVOS = ["CONFIRMADO", "EN_CURSO", "COMPLETADO"] as const;
type EstadoVivo = (typeof ESTADOS_VIVOS)[number];

export async function cargarMiDia(ctx: CtxMiDia, ahora: Date): Promise<MiDia> {
  const { workspaceId, userId, esAdmin } = ctx;
  const hoy = diaYMinuto(ahora).fecha;
  const [ajustes, nombre] = await Promise.all([
    prisma.fotofficeMiDiaAjustes.findUnique({
      where: { workspaceId },
      select: { encendido: true, encendidoDesde: true, respaldoUserId: true },
    }),
    nombreDe(workspaceId, userId),
  ]);
  if (!estaEncendido(ajustes)) {
    return {
      encendido: false, nombre, grupos: agrupar([], hoy), paraAprobar: [], avisosCobranzas: [], avisosSeguimiento: [], hechasHoy: 0, totalHoy: 0, disponibles: 0, ventasMes: null,
      cuotasParaRevisar: null, telegramConectado: false,
    };
  }
  const encendidoDesde = fechaDeBase(ajustes.encendidoDesde);

  const [tareas, hechasHoy, cuotas, disponibles, ventasMes, cuotasParaRevisar, telegram, paraAprobar, avisosCobranzas, avisosSeguimiento] = await Promise.all([
    tareasAbiertas(workspaceId, userId, hoy),
    contarHechasHoy(workspaceId, userId, hoy),
    cuotasDeLaPersona(workspaceId, userId, { hoy, desde: encendidoDesde, respaldoUserId: ajustes.respaldoUserId }),
    contarDisponibles(workspaceId),
    ventasDelMes(workspaceId, userId, ahora),
    esAdmin ? cuotasParaRevisarDe(workspaceId, hoy, encendidoDesde) : Promise.resolve(null),
    prisma.fotofficeTelegramPersona.findFirst({ where: { workspaceId, userId, chatId: { not: null } }, select: { id: true } }),
    aprobacionesSinFrenar({ workspaceId, userId, respaldoUserId: ajustes.respaldoUserId, esAdmin }, ahora),
    avisosParaQuienCobra(workspaceId, userId),
    avisosDeConsultas(workspaceId, userId, ahora),
  ]);

  return {
    encendido: true,
    nombre,
    grupos: agrupar([...tareas, ...cuotas], hoy),
    paraAprobar,
    avisosCobranzas,
    avisosSeguimiento,
    hechasHoy,
    // Las tareas hechas hoy más las que vencen hoy y siguen abiertas: ninguna se cuenta dos veces.
    totalHoy: hechasHoy + tareas.filter((t) => t.vence === hoy).length,
    disponibles,
    ventasMes,
    cuotasParaRevisar,
    telegramConectado: telegram !== null,
  };
}

/** Si falla (por ejemplo, falta aplicar el SQL de los agentes), «Mi día» se muestra igual sin ellas. */
async function aprobacionesSinFrenar(d: QuienAprueba, ahora: Date): Promise<MiDia["paraAprobar"]> {
  try {
    return await aprobacionesDe(d, ahora);
  } catch (e) {
    console.error("[mi-dia] no se pudo leer lo que hay para aprobar", e);
    return [];
  }
}

/** Lo que frena al agente de Cobranzas, sólo para quien hoy responde por él. Si falla, sin avisos. */
async function avisosParaQuienCobra(workspaceId: string, userId: number): Promise<string[]> {
  try {
    if ((await responsableVigente(workspaceId, "COBRANZAS")) !== userId) return [];
    return await avisosDeCobranzas(workspaceId);
  } catch (e) {
    console.error("[mi-dia] no se pudieron leer los avisos de Cobranzas", e);
    return [];
  }
}

/** Los avisos del agente de Seguimiento sobre las consultas de esta persona. Si falla, sin avisos. */
async function avisosDeConsultas(workspaceId: string, userId: number, ahora: Date): Promise<string[]> {
  try {
    return await avisosDeSeguimiento(workspaceId, userId, ahora);
  } catch (e) {
    console.error("[mi-dia] no se pudieron leer los avisos de Seguimiento", e);
    return [];
  }
}

/**
 * Las abiertas que vencen hasta hoy + 7, también las sueltas y las de recorridos cerrados con
 * éxito (la reseña, el saludo, el ofrecimiento), a diferencia de `misTareas`. Sin las de
 * recorridos cerrados sin éxito (perdidos o cancelados) ni las de proyectos suspendidos.
 */
async function tareasAbiertas(workspaceId: string, userId: number, hoy: string): Promise<ItemMiDia[]> {
  const filas = await prisma.fotofficeTask.findMany({
    where: {
      workspaceId,
      assigneeUserId: userId,
      doneAt: null,
      noAplicaAt: null,
      dueAt: { not: null, lt: medianocheArgentina(sumarDias(hoy, 8)) },
      OR: [
        { journeyId: null },
        { journey: { closedAt: null } },
        ...Object.entries(SALIDAS).map(([clase, s]) => ({ journey: { kind: clase, outcome: s.exito } })),
      ],
    },
    select: { id: true, title: true, dueAt: true, required: true, subjectType: true, subjectId: true },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
  });
  const suspendidos = await suspendidosEntre(workspaceId, filas.filter((f) => f.subjectType === "PROYECTO").map((f) => f.subjectId));
  const vivas = filas.filter((f) => f.subjectType !== "PROYECTO" || !suspendidos.has(f.subjectId));

  const nombres = new Map<string, Map<string, NombreDeSujeto>>();
  for (const tipo of new Set(vivas.map((f) => f.subjectType))) {
    const adaptador = adaptadorDe(tipo);
    if (!adaptador) continue;
    nombres.set(tipo, await adaptador.nombre(workspaceId, vivas.filter((f) => f.subjectType === tipo).map((f) => f.subjectId)));
  }
  // Si falla, las filas se muestran igual, sin cliente ni ficha lateral.
  const fichas: Map<string, FichaTarea> = await fichasDeSujetos(workspaceId, vivas).catch((e: unknown) => {
    console.error("[mi-dia] no se pudieron leer los datos de las tareas", e);
    return new Map();
  });

  return vivas.map((f) => {
    const sujeto = nombres.get(f.subjectType)?.get(f.subjectId);
    return {
      tipo: "TAREA",
      id: f.id,
      titulo: f.title,
      detalle: sujeto?.titulo ?? null,
      vence: diaYMinuto(f.dueAt!).fecha,
      // La tarea «Contar stock» del agente de Stock lleva a su pantalla (no tiene adaptador de circuito).
      enlace: sujeto?.href ?? (f.subjectType === SUJETO_CONTEO ? enlaceDelConteo(f.subjectId) : null),
      obligatoria: f.required,
      // El motor de etapas sigue esperando una obligatoria marcada «No aplica»: no se ofrece.
      puedeNoAplica: !f.required,
      ficha: fichas.get(`${f.subjectType}:${f.subjectId}`) ?? null,
    };
  });
}

/** Tareas que la persona tiene hechas hoy (día argentino). */
async function contarHechasHoy(workspaceId: string, userId: number, hoy: string): Promise<number> {
  return prisma.fotofficeTask.count({
    where: {
      workspaceId,
      assigneeUserId: userId,
      noAplicaAt: null,
      doneAt: { gte: medianocheArgentina(hoy), lt: medianocheArgentina(sumarDias(hoy, 1)) },
    },
  });
}

type PedidoConSaldos = {
  id: string;
  number: string;
  puntoRecepcionId: string | null;
  cliente: string;
  totalCuotas: number;
  /** Sólo las cuotas que todavía deben algo. */
  cuotas: { id: string; position: number; dueDate: string; saldo: number }[];
};

/** Los pedidos vivos entre los dados, con el saldo de cada cuota (como en los informes de Pedidos). */
async function pedidosConSaldos(workspaceId: string, pedidoIds: readonly string[], hoy: string): Promise<PedidoConSaldos[]> {
  const resultado: PedidoConSaldos[] = [];
  for (let i = 0; i < pedidoIds.length; i += LOTE) {
    const pedidos = await prisma.fotofficePedido.findMany({
      where: { workspaceId, id: { in: pedidoIds.slice(i, i + LOTE) }, status: { in: [...ESTADOS_VIVOS] } },
      select: { id: true, number: true, status: true, totalArs: true, puntoRecepcionId: true, clientId: true },
    });
    const clientes = await prisma.client.findMany({
      where: { workspaceId, id: { in: pedidos.map((p) => p.clientId) } },
      select: { id: true, firstName: true, lastName: true, businessName: true },
    });
    const clienteDe = new Map(clientes.map((c) => [c.id, c]));
    const planes = await planesDe(workspaceId, pedidos.map((p) => p.id));
    for (const p of pedidos) {
      const plan = planes.get(p.id) ?? { cuotas: [], imputaciones: [] };
      const r = resumenDePlan(plan.cuotas, plan.imputaciones, { hoy, estadoPedido: p.status as EstadoVivo, total: pesosDeBase(p.totalArs) });
      resultado.push({
        id: p.id,
        number: p.number,
        puntoRecepcionId: p.puntoRecepcionId,
        cliente: nombreDeContacto(clienteDe.get(p.clientId)),
        totalCuotas: r.cuotas.length,
        cuotas: r.cuotas.filter((c) => c.saldo > 0).map((c) => ({ id: c.id, position: c.position, dueDate: c.dueDate, saldo: c.saldo })),
      });
    }
  }
  return resultado;
}

async function pedidosConCuotasQueVencen(workspaceId: string, dueDate: { gte?: Date; lte?: Date; lt?: Date }): Promise<string[]> {
  const filas = await prisma.fotofficePedidoCuota.findMany({ where: { workspaceId, dueDate }, select: { pedidoId: true } });
  return [...new Set(filas.map((f) => f.pedidoId))];
}

/** Las cuotas con saldo, desde el encendido hasta hoy + 7, que le toca cobrar a la persona. */
async function cuotasDeLaPersona(
  workspaceId: string,
  userId: number,
  c: { hoy: string; desde: string; respaldoUserId: number | null },
): Promise<ItemMiDia[]> {
  const hasta = sumarDias(c.hoy, 7);
  const ids = await pedidosConCuotasQueVencen(workspaceId, { gte: fechaParaBase(c.desde), lte: fechaParaBase(hasta) });
  if (ids.length === 0) return [];
  const [pedidos, postventa, puntos] = await Promise.all([
    pedidosConSaldos(workspaceId, ids, c.hoy),
    prisma.fotofficeRolEquipo.findMany({ where: { workspaceId, rol: "POSTVENTA" }, select: { userId: true } }),
    prisma.fotofficePuntoRecepcion.findMany({ where: { workspaceId }, select: { id: true, responsableUserId: true } }),
  ]);
  const delPunto = new Map(puntos.map((p) => [p.id, p.responsableUserId]));

  const items: ItemMiDia[] = [];
  for (const p of pedidos) {
    const responsable = responsableDeCuota({
      puntoResponsableUserId: p.puntoRecepcionId ? (delPunto.get(p.puntoRecepcionId) ?? null) : null,
      postventaUserId: postventa[0]?.userId ?? null,
      respaldoUserId: c.respaldoUserId,
    });
    if (responsable !== userId) continue;
    for (const q of p.cuotas) {
      if (q.dueDate < c.desde || q.dueDate > hasta) continue;
      items.push(itemDeCuota(p, q, c.hoy));
    }
  }
  return items;
}

function itemDeCuota(p: PedidoConSaldos, q: PedidoConSaldos["cuotas"][number], hoy: string): ItemMiDia {
  return {
    tipo: "CUOTA",
    id: q.id,
    titulo: textoCuota({ numero: q.position, total: p.totalCuotas, cliente: p.cliente, saldo: q.saldo, vence: q.dueDate, hoy }),
    detalle: `Pedido ${p.number}`,
    vence: q.dueDate,
    enlace: `/pedidos/${encodeURIComponent(p.id)}`,
    obligatoria: true,
    puedeNoAplica: false,
  };
}

/**
 * «Cuotas para revisar» (dueño o administrador): cuántas cuotas con saldo vencieron antes de
 * encender «Mi día», y cuáles, desde el encendido, ya llevan 3 días o más sin cobrar (de quien
 * sea que le toque cobrarlas).
 */
async function cuotasParaRevisarDe(workspaceId: string, hoy: string, encendidoDesde: string): Promise<NonNullable<MiDia["cuotasParaRevisar"]>> {
  const ultimaAtrasada = sumarDias(hoy, -DIAS_DE_GRACIA_CUOTA);
  const [viejas, recientes] = await Promise.all([
    pedidosConCuotasQueVencen(workspaceId, { lt: fechaParaBase(encendidoDesde) }),
    ultimaAtrasada >= encendidoDesde
      ? pedidosConCuotasQueVencen(workspaceId, { gte: fechaParaBase(encendidoDesde), lte: fechaParaBase(ultimaAtrasada) })
      : Promise.resolve([] as string[]),
  ]);
  const pedidos = await pedidosConSaldos(workspaceId, [...new Set([...viejas, ...recientes])], hoy);
  let cantidad = 0;
  const atrasadas: ItemMiDia[] = [];
  for (const p of pedidos) {
    for (const q of p.cuotas) {
      if (q.dueDate < encendidoDesde) cantidad++;
      else if (q.dueDate <= ultimaAtrasada) atrasadas.push(itemDeCuota(p, q, hoy));
    }
  }
  atrasadas.sort((a, b) => a.vence.localeCompare(b.vence) || a.titulo.localeCompare(b.titulo, "es"));
  return { cantidad, atrasadas };
}

/**
 * Las señadas del mes y la comisión de la persona: la misma carga y la misma cuenta que «Mis ventas»
 * de la Bandeja, para que las dos pantallas digan lo mismo.
 */
async function ventasDelMes(workspaceId: string, userId: number, ahora: Date): Promise<MiDia["ventasMes"]> {
  const { desde, hasta } = rangoDelMes(undefined, ahora);
  const [pedidos, { comisionVentaEventoPct }] = await Promise.all([
    pedidosVendidos(workspaceId, userId, desde, hasta),
    leerAjustesConsultas(workspaceId),
  ]);
  const [fila] = resumirVentas({
    tomas: [], liberaciones: [], pedidos, pct: comisionVentaEventoPct, desde, hasta, nombres: new Map(), incluir: [userId],
  });
  if (!fila || fila.senadas === 0) return null;
  return { cantidad: fila.senadas, comisionArs: fila.comisionMinor / 100 };
}
